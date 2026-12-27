import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-blazer', B='http://127.0.0.1:3502';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await p.goto(B+'/p/linen-blazer',{waitUntil:'networkidle2'}); await wait(700);
// click أزرق فاتح
const clicked=await p.evaluate(()=>{
  const els=[...document.querySelectorAll('button,label,a,span,div')];
  const t=els.find(e=>e.children.length===0 && e.textContent.trim()==='أزرق فاتح');
  if(t){ (t.closest('button,label')||t).click(); return true } return false;
});
await wait(700);
await p.evaluate(()=>document.querySelector('.opt-row, .pdp, main')?.scrollIntoView({block:'start'}));
await p.screenshot({path:`${OUT}/04-pdp-lightblue.png`});
console.log('clicked:',clicked);
console.log('state:',JSON.stringify(await p.evaluate(()=>document.body.innerText.match(/(غير متاح|نفد|أضف للسلة|المقاسات المتاحة)[^\n]*/g))));
await b.close();
