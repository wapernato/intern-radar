const {chromium} = require('playwright-core');
const fs = require('node:fs');
const sources = require('./sources.json');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function visit(browser, i) {
  const page = await browser.newPage({locale:'ru-RU',acceptDownloads:false});
  try {
    await page.route('**/*',route=>{
      const req=route.request();
      return ['font','media','image'].includes(req.resourceType()) || !req.url().startsWith('https:') ? route.abort() : route.continue();
    });
    let response=await page.goto(sources[i].url,{waitUntil:'domcontentloaded',timeout:13000});
    let last='', stable=0;
    for(let n=0;n<9;n++){
      await sleep(900);
      const text=await page.locator('body').innerText({timeout:4000});
      stable=text===last?stable+1:0;
      last=text;
      if(n===1) await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight*.7));
      if(n>=3 && stable>=2 && text.length>350) break;
    }
    const result=await page.evaluate(()=>{
      const body=document.body;
      const links=[...body.querySelectorAll('a[href]')].filter(a=>a.getClientRects().length && a.protocol==='https:').map(a=>[a.innerText.trim(),a.href]);
      return {url:location.href,title:document.title,text:body.innerText,links};
    });
    result.status=response?.status();
    if(result.status>=400 && result.url===response.url()) throw Error('HTTP '+result.status+' '+result.title);
    return result;
  } finally {await page.close().catch(()=>{});}
}
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
 const ids=process.argv.slice(2).map(Number);
 try {
   async function worker(){
     while(ids.length){
       const i=ids.shift();
       const read=()=>visit(browser,i).catch(e=>({error:e.message.split('\n')[0]}));
       let data=await read();
       if(/ERR_CONNECTION_CLOSED|Timeout/.test(data.error||'')){
         await sleep(1800);
         data=await read();
       }
       const name='.cache/browser-'+i+'.json';
       fs.writeFileSync(name+'.tmp',JSON.stringify(data));
       fs.renameSync(name+'.tmp',name);
       console.log(i,data.error||[data.text.length,data.links.length,data.title.slice(0,55)].join(' '));
     }
   }
   await Promise.all(Array.from({length:6},worker));
 } finally {await browser.close();}
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
