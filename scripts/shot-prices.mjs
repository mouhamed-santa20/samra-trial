import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-prices', B='http://127.0.0.1:3503';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));

await p.goto(B+'/p/linen-blazer',{waitUntil:'networkidle2'}); await wait(700);
await p.evaluate(()=>window.scrollBy(0,620)); await wait(500);
await p.screenshot({path:`${OUT}/01-blazer-chips.png`});
console.log('chips:',JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('.color-btn')].map(x=>({t:x.innerText.trim(),dot:!!x.querySelector('.swatch'),on:x.classList.contains('on')})))));

await p.goto(B+'/p/bomber',{waitUntil:'networkidle2'}); await wait(700);
await p.evaluate(()=>window.scrollBy(0,620)); await wait(500);
await p.screenshot({path:`${OUT}/02-bomber-chips.png`});
console.log('bomber chips:',JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('.color-btn')].map(x=>({t:x.innerText.trim(),dot:!!x.querySelector('.swatch')})))));

await p.goto(B+'/c/jackets',{waitUntil:'networkidle2'}); await wait(700);
console.log('jackets:',await p.evaluate(()=>[...document.querySelectorAll('.pcard')].map(c=>c.innerText.replace(/\n/g,' | ')).join(' // ')));

await p.goto(B+'/admin/login',{waitUntil:'networkidle2'}); await wait(400);
await p.type('#email','demo@samra.local'); await p.type('#password', process.env.ADMINPW||'');
await Promise.all([p.waitForNavigation({waitUntil:'networkidle2'}), p.click('button[type=submit]')]);
console.log('after login url:',p.url());
await p.setViewport({width:1280,height:900,deviceScaleFactor:1});
await p.goto(B+'/admin/products',{waitUntil:'networkidle2'}); await wait(600);
await p.screenshot({path:`${OUT}/03-admin-products.png`});
console.log('rows:',await p.evaluate(()=>[...document.querySelectorAll('table tr')].slice(0,6).map(r=>r.innerText.replace(/\n/g,' | '))));
await p.goto(B+'/admin/reports',{waitUntil:'networkidle2'}); await wait(700);
await p.screenshot({path:`${OUT}/04-admin-reports.png`});
console.log('warn:',await p.evaluate(()=>[...document.querySelectorAll('.help')].map(e=>e.innerText).filter(t=>t.includes('تكلفة')).join(' || ')));
await b.close();
