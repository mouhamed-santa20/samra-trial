import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:1});
await p.goto('http://127.0.0.1:3300/',{waitUntil:'networkidle2'});
console.log(JSON.stringify(await p.evaluate(()=>{
  const img=document.querySelector('.hero__media img');
  const cs=getComputedStyle(img); const r=img.getBoundingClientRect();
  return {src:img.currentSrc, w:r.width,h:r.height, natural:[img.naturalWidth,img.naturalHeight], fit:cs.objectFit, pad:cs.padding, bg:cs.backgroundColor,
    sheets:[...document.styleSheets].map(s=>s.href)};
}),null,1));
await b.close();
