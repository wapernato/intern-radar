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
    if(sources[i].aggregator==='linkedin'){
      const urls=[...new Set(result.links.map(([,u])=>u.split('?')[0]).filter(u=>/^https:\/\/[a-z]+\.linkedin\.com\/jobs\/view\/[^/]+-\d+\/?$/.test(u)))];
      result.listings=[];
      const end=Date.now()+65000;
      for(const url of urls.slice(0,14)){
        if(Date.now()>end)break;
        try{
          const r=await page.goto(url,{waitUntil:'domcontentloaded',timeout:8500});
          if([403,429,999].includes(r.status()))break;
          if(!r.ok()||!page.url().includes('/jobs/view/'))continue;
          await page.locator('script[type="application/ld+json"]').first().waitFor({state:"attached",timeout:3500});
          const item=await page.evaluate(()=>{
            const job=[...document.querySelectorAll('script[type="application/ld+json"]')].map(e=>{try{return JSON.parse(e.textContent)}catch{return null}}).find(x=>x?.['@type']==='JobPosting');
            if(!job)return null;
            const text=document.body.innerText;
            const actions=[...document.querySelectorAll('button,a')].filter(e=>e.getClientRects().length).map(e=>e.innerText.trim());
            return {title:job.title,company:job.hiringOrganization?.name,datePosted:job.datePosted,validThrough:job.validThrough,actions:actions.filter(a=>/apply|отклик|заявку/i.test(a)).slice(0,5),text:text.slice(0,9000)};
          });
          if(item)result.listings.push({...item,url});
          await sleep(900);
        }catch{}
      }
    }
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
