import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-bomber'; const B='http://127.0.0.1:3000';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await p.goto(B+'/p/bomber',{waitUntil:'networkidle2'}); await wait(800);
await p.evaluate(()=>{document.querySelectorAll('details.acc').forEach(d=>d.open=true);const el=document.getElementById('sizeList');if(el)el.scrollIntoView({block:'center'});});
await wait(600);
await p.screenshot({path:`${OUT}/07-pdp-buybox.png`});
// details area (material should be absent or dash)
const det=await p.evaluate(()=>[...document.querySelectorAll('details.acc')].map(d=>d.innerText.replace(/\s+/g,' ').slice(0,160)));
console.log('DETAILS:',JSON.stringify(det,null,1));
await p.evaluate(()=>{const d=[...document.querySelectorAll('details.acc')][0]; if(d) d.scrollIntoView({block:'start'});});
await wait(500); await p.screenshot({path:`${OUT}/08-pdp-details.png`});
// 404
const r=await p.goto(B+'/p/does-not-exist',{waitUntil:'networkidle2'}); await wait(600);
await p.screenshot({path:`${OUT}/09-404.png`});
console.log('404 status', r.status(), 'len', (await p.content()).length);
console.log('404 text:', (await p.evaluate(()=>document.body.innerText)).replace(/\n+/g,' | ').slice(0,220));
await b.close();
