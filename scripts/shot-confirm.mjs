import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-confirm', B='http://127.0.0.1:3504';
const NUM='SM-26-0069', T='7cafd6676dc734507b4bf9e6b1ef7a60';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));

await p.goto(`${B}/order/${NUM}?t=${T}`,{waitUntil:'networkidle2',timeout:60000}); await wait(600);
await p.screenshot({path:`${OUT}/01-order-pending.png`});
console.log('pending:', await p.evaluate(()=>document.getElementById('confirmBox')?.innerText.replace(/\n/g,' | ').slice(0,180)));

// open the change form, type, submit
await p.evaluate(()=>{document.querySelector('#confirmBox details summary').click();});
await wait(300);
await p.type('#confirmBox textarea','عايز المقاس L بدل M، والعنوان اتغيّر');
await Promise.all([p.waitForNavigation({waitUntil:'networkidle2',timeout:60000}), p.evaluate(()=>document.querySelector('#confirmBox details form button').click())]);
await wait(600);
await p.screenshot({path:`${OUT}/02-order-change.png`});
console.log('change:', await p.evaluate(()=>document.getElementById('confirmBox')?.innerText.replace(/\n/g,' | ').slice(0,220)));
console.log('wa href:', await p.evaluate(()=>document.querySelector('#confirmBox a')?.href.slice(0,120)));

// confirm flow on another order
await p.goto(`${B}/order/SM-26-0100?t=7b3d276edc7c46c2d7e6a120c5e973a1`,{waitUntil:'networkidle2'}); await wait(500);
await Promise.all([p.waitForNavigation({waitUntil:'networkidle2',timeout:60000}), p.evaluate(()=>document.querySelector('#confirmBox form button').click())]);
await wait(500);
await p.screenshot({path:`${OUT}/03-order-confirmed.png`});
console.log('confirmed:', await p.evaluate(()=>document.getElementById('confirmBox')?.innerText.replace(/\n/g,' | ').slice(0,160)));

// admin
await p.goto(B+'/admin/login',{waitUntil:'networkidle2'}); await wait(300);
await p.type('#email','demo@samra.local'); await p.type('#password',process.env.ADMINPW||'');
await Promise.all([p.waitForNavigation({waitUntil:'networkidle2'}), p.click('button[type=submit]')]);
await p.setViewport({width:1280,height:900,deviceScaleFactor:1});
await p.goto(B+'/admin/orders',{waitUntil:'networkidle2'}); await wait(600);
await p.screenshot({path:`${OUT}/04-admin-list.png`});
console.log('rows:', await p.evaluate(()=>[...document.querySelectorAll('table tbody tr')].slice(0,4).map(r=>r.innerText.replace(/\n/g,' | ')).join(' // ')));
await p.goto(B+'/admin/orders/70',{waitUntil:'networkidle2'}); await wait(500);
await p.screenshot({path:`${OUT}/05-admin-detail.png`});
console.log('detail:', await p.evaluate(()=>document.body.innerText.match(/تأكيد العميل[\s\S]{0,160}/)?.[0].replace(/\n/g,' | ')));
await b.close();
