import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:430,height:300,deviceScaleFactor:2});
await p.goto('file:///tmp/price-table.html',{waitUntil:'networkidle2'});
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:'/downloads/samra-prices/05-price-table.png',fullPage:true});
const h=await p.evaluate(()=>document.body.scrollHeight);
console.log('height',h);
await b.close();
