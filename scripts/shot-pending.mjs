import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:3504/order/SM-26-0068?t=',{waitUntil:'domcontentloaded'}).catch(()=>{});
// order 68 has no token; use 69 reset to pending via direct nav after we flip it in the DB? simpler: fresh order 69 is change_requested now.
await p.goto('http://127.0.0.1:3504/order/SM-26-0100?t=7b3d276edc7c46c2d7e6a120c5e973a1',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'/downloads/samra-confirm/01-order-pending.png'});
console.log(await p.evaluate(()=>document.getElementById('confirmBox')?.innerText.slice(0,120).replace(/\n/g,' | ')));
await b.close();
