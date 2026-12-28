import {grades,levels,prefs,savePrefs} from './grades.mjs';
const enc=new TextEncoder();
const key='e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d';
// The original private account retains key 1. Negative keys cannot collide with it.
export function account(id,env){
 return Number.isSafeInteger(id)&&id>0?(String(id)===String(env.CHAT_ID)?1:-id):null;
}
export async function allowed(raw,env){
 try{
  if(!raw||raw.length>8192)return false;
  const p=new URLSearchParams(raw),sig=p.get('signature');
  const age=Date.now()/1000-Number(p.get('auth_date'));
  if(!sig||!Number.isFinite(age)||age< -60||age>21600||p.getAll('user').length!==1||p.getAll('auth_date').length!==1||[...p].some(([k,v])=>/[\r\n=]/.test(k)||/[\r\n]/.test(v)))return false;
  p.delete('signature');p.delete('hash');p.sort();
  const msg=env.BOT_TOKEN.split(':')[0]+':WebAppData\n'+[...p].map(([k,v])=>k+'='+v).join('\n');
  const pub=await crypto.subtle.importKey('raw',Uint8Array.from(key.match(/../g),v=>parseInt(v,16)),{name:'Ed25519'},false,['verify']);
  const bytes=Uint8Array.from(atob(sig.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(sig.length/4)*4,'=')),x=>x.charCodeAt(0));
  if(!await crypto.subtle.verify('Ed25519',pub,bytes,enc.encode(msg)))return false;
  return account(JSON.parse(p.get('user')).id,env);
 }catch{return false}
}
const json=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':'private, no-store'}});
export async function feedSettings(db,value,uid=1){
 if(value!==undefined){
  if(value!==null&&(typeof value?.intern!=='boolean'||!['roles','languages','grades'].every(k=>
   Array.isArray(value[k])&&value[k].length<=50&&value[k].every(v=>typeof v==='string'&&v.length>0&&v.length<=60))
   ||!value.grades.every(g=>levels.includes(g))))return false;
  const settings=value===null?null:{roles:value.roles,languages:value.languages,grades:value.grades,intern:value.intern};
  await db.prepare('INSERT OR REPLACE INTO personal_feed(id,settings) VALUES(?,?)').bind(uid,JSON.stringify(settings)).run();
  return settings
 }
 const row=await db.prepare('SELECT settings FROM personal_feed WHERE id=?').bind(uid).first();
 return row?JSON.parse(row.settings):null
}
export async function mini(req,env,read){
 const uid=req.method==='POST'&&await allowed(req.headers.get('x-telegram-init'),env);
 if(!uid||(uid!==1&&req.headers.get('x-radar-version')!=='2'))return json({error:'auth'},401);
 const db=env.DB;
 const {action,url,value}=await req.json();
 if(action==='feed'){
  const profile=await feedSettings(db,value,uid);
  return profile===false?json({},400):json({profile})
 }
 if(action==='grades'){
  const alerts=await savePrefs(db,value,uid);
  return alerts?json({alerts}):json({},400)
 }
 const catalog=await read(db);
 if(!catalog)return json({},503);
 if(action==='apply'||action==='save'){
  if(typeof value!=='boolean'||typeof url!=='string'||!url.startsWith('https://'))return json({},400);
  let title;
  for(const [name,c] of Object.entries(catalog.companies)){
   const job=Object.values(c.jobs).find(j=>j[1]===url);
   if(job){title=name+' · '+job[0];break}
  }
  if(value&&!title)return json({},409);
  const field=action==='apply'?'applied':'saved';
  if(value)await db.prepare("INSERT INTO user_cards(uid,title,url,"+field+") VALUES(?,?,?,datetime('now','+3 hours')) ON CONFLICT(uid,url) DO UPDATE SET "+field+'=coalesce(user_cards.'+field+',excluded.'+field+')').bind(uid,title,url).run();
  else await db.prepare('UPDATE user_cards SET '+field+'=NULL WHERE uid=? AND url=?').bind(uid,url).run();
 }else if(action!=='load')return json({},400);
 const rows=(await db.prepare('SELECT title,url,applied,saved FROM user_cards WHERE uid=? AND (applied IS NOT NULL OR saved IS NOT NULL)').bind(uid).all()).results;
 if(action!=='load')return json({rows});
 const jobs=catalogJobs(catalog);
 const stats=summary(catalog,jobs);
 return json({jobs,rows,stats,stamp:catalog.stamp,levels,scope:uid===1?"owner":String(-uid),alerts:await prefs(db,uid),profile:await feedSettings(db,undefined,uid)});
}
export function catalogJobs(catalog){
 const jobs=[],seen=new Set(),matches=new Map(catalog.matches.map(j=>[j.url,j.title]));
 for(const [company,c] of Object.entries(catalog.companies)){
  if(c.last_success)continue;
  for(const [title,url] of Object.values(c.jobs)){
   if(seen.has(url)||!url.startsWith('https://'))continue;
   seen.add(url);
   jobs.push({company,title:matches.get(url)||title,url,focus:matches.has(url),...catalog.details?.[url],grades:grades(matches.get(url)||title)});
  }
 }
 return jobs;
}
export function summary(data,jobs=catalogJobs(data),now=Date.now()){
 const sites=Object.values(data.companies).flatMap(c=>c.sites||[]);
 return {
  total:jobs.length,companies:new Set(jobs.map(j=>j.company)).size,
  fresh:jobs.filter(j=>{const age=now-Date.parse(j.firstSeen);return age>=0&&age<86400000}).length,
  interns:jobs.filter(j=>j.focus||/стаж[её]р|стажиров|\bintern(ship)?\b|residency/i.test(j.title)).length,
  hh:jobs.filter(j=>/^https:\/\/(?:[\w-]+\.)*hh\.ru\//i.test(j.url)).length,
  hirehi:jobs.filter(j=>j.url.startsWith('https://hirehi.ru/')).length,
  linkedin:jobs.filter(j=>/^https:\/\/[a-z]+\.linkedin\.com\//.test(j.url)).length,
  checked:sites.filter(s=>s[2]).length,sources:sites.length,
  stale:!!data.verified&&!!data.syncedAt&&now-data.syncedAt>=6*3600000,
  lastCount:Object.keys(data.details||{}).length
 }
}
