import puppeteer from 'puppeteer-core';
const OUT='/downloads/samra-live-check', B='https://samra-trial.onrender.com';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await b.newPage(); await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const nav=async u=>{const r=await p.goto(u,{waitUntil:'networkidle2',timeout:90000}); return r.status();};

console.log('home', await nav(B+'/')); await wait(700);
await p.screenshot({path:`${OUT}/10-home-render.png`});
console.log('hero:', await p.evaluate(()=>document.querySelector('.hero__media img')?.currentSrc.split('/').pop()));

console.log('pdp', await nav(B+'/p/bomber')); await wait(700);
await p.screenshot({path:`${OUT}/11-pdp-render.png`});
console.log('pdp main:', await p.evaluate(()=>document.getElementById('mainImg')?.currentSrc.split('/').pop()));

console.log('order', await nav(B+'/order/SM-26-0100?t=7b3d276edc7c46c2d7e6a120c5e973a1')); await wait(700);
await p.screenshot({path:`${OUT}/12-order-confirm.png`});
console.log('confirm box:', await p.evaluate(()=>document.getElementById('confirmBox')?.innerText.replace(/\n/g,' | ').slice(0,120)));
await b.close();
