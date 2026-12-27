import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-fix2', B='http://127.0.0.1:3100';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await p.goto(B+'/p/bomber',{waitUntil:'networkidle2'}); await wait(900);
await p.screenshot({path:`${OUT}/01-pdp.png`});
await p.goto(B+'/pages/contact',{waitUntil:'networkidle2'}); await wait(800);
await p.screenshot({path:`${OUT}/02-contact.png`});
const info=await p.evaluate(()=>({
  text:document.body.innerText,
  mapHref:[...document.querySelectorAll('a')].filter(a=>/الخريطة|maps/.test(a.innerText+a.href)).map(a=>a.innerText.trim()+' -> '+a.href),
  tels:[...document.querySelectorAll('a[href^="tel:"],a[href*="wa.me"]')].map(a=>a.getAttribute('href')),
}));
console.log('MAP:',JSON.stringify(info.mapHref));
console.log('LINKS:',JSON.stringify(info.tels));
console.log('has placeholder 201000000000:',/201000000000|0100 000 0000/.test(info.text));
console.log('has الخانكة:',/الخانكة/.test(info.text));
console.log('address lines:',info.text.split('\n').filter(l=>/أبو زعبل|الظهر|واتساب واتصال/.test(l)));
await p.goto(B+'/c/jackets',{waitUntil:'networkidle2'}); await wait(700);
await p.screenshot({path:`${OUT}/03-grid.png`});
await p.goto(B+'/',{waitUntil:'networkidle2'}); await wait(900);
const home=await p.evaluate(()=>({hasBomber:/بومبر/.test(document.body.innerText), imgs:[...document.querySelectorAll('img')].map(i=>i.currentSrc||i.src).filter(s=>/bomber/.test(s))}));
console.log('HOME:',JSON.stringify(home));
await b.close();
