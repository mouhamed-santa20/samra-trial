import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-blazer', B='http://127.0.0.1:3502';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await p.goto(B+'/p/linen-blazer',{waitUntil:'networkidle2'}); await wait(900);
await p.screenshot({path:`${OUT}/01-pdp-top.png`});
console.log('PDP:',JSON.stringify(await p.evaluate(()=>({
  title:document.querySelector('h1')?.innerText.trim(),
  price:document.body.innerText.match(/\d[\d,]*\s*ج\.م/)?.[0],
  colours:[...document.querySelectorAll('[name=color], .swatch-row, .opt')].length,
  body:document.body.innerText.slice(0,700)
}))));
await p.evaluate(()=>window.scrollBy(0,700)); await wait(500);
await p.screenshot({path:`${OUT}/02-pdp-options.png`});
const r=await p.goto(B+'/p/light-cotton-blazer',{waitUntil:'networkidle2'});
console.log('old slug status:',r.status(), (await p.evaluate(()=>document.body.innerText.slice(0,80))).replace(/\n/g,' '));
await p.goto(B+'/c/jackets',{waitUntil:'networkidle2'}); await wait(700);
await p.screenshot({path:`${OUT}/03-jackets.png`});
console.log('jackets:',await p.evaluate(()=>[...document.querySelectorAll('.pcard')].map(c=>c.innerText.replace(/\n/g,' | ')).join(' // ')));
await b.close();
