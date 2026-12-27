import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-live-check', B='https://samra-trial.onrender.com';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const nav=async(u)=>{const r=await p.goto(u,{waitUntil:'networkidle2',timeout:90000}); return r.status();};

console.log('home status', await nav(B+'/'));
await wait(800); await p.screenshot({path:`${OUT}/01-home.png`});
console.log('home text:', (await p.evaluate(()=>document.body.innerText.slice(0,160))).replace(/\n/g,' | '));

console.log('cat status', await nav(B+'/c/jackets'));
await wait(700); await p.screenshot({path:`${OUT}/02-jackets.png`});
console.log('cards:', await p.evaluate(()=>[...document.querySelectorAll('.pcard')].map(c=>c.innerText.replace(/\n/g,' | ')).join(' // ')));

console.log('pdp status', await nav(B+'/p/bomber'));
await wait(800); await p.screenshot({path:`${OUT}/03-pdp-bomber.png`});
console.log('pdp:', await p.evaluate(()=>document.body.innerText.match(/بومبر[\s\S]{0,120}/)?.[0].replace(/\n/g,' | ')));

// add to cart: pick first available size then submit
await p.evaluate(()=>{const s=[...document.querySelectorAll('#sizeList button')].find(b=>!b.disabled); if(s) s.click();});
await wait(400);
const canAdd=await p.evaluate(()=>!document.getElementById('addBtn')?.disabled);
console.log('add enabled:', canAdd);
if(canAdd){
  await Promise.all([p.waitForNavigation({waitUntil:'networkidle2',timeout:60000}), p.click('#addBtn')]);
  await wait(600);
  console.log('after add url:', p.url());
  console.log('cart count:', await p.evaluate(()=>document.body.innerText.match(/السلة\s*\(?(\d+)\)?/)?.[0]||''));
  await p.screenshot({path:`${OUT}/04-cart.png`});
}
await b.close();
