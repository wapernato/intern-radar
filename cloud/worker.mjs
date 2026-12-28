import {grades,prefs,savePrefs} from './grades.mjs';
import {mini,account,summary} from './mini.mjs';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn=(text,callback_data)=>({text,callback_data});
const link=(text,url)=>({text,url});
const lower=s=>s.toLowerCase().replaceAll('ё','е');
const nav=env=>[[{text:'Открыть Радар',web_app:{url:env.APP_URL}}],[btn('Компании','c:0'),btn('Стажировки','m:0')],[btn('Мои отклики','a:0'),btn('Статистика','s:0')],[btn('Поиск и помощь','h:0')]];
const valid=u=>typeof u==='string' && /^https:\/\/[^/\s]+\//i.test(u) && u.length<1400;
async function api(env,method,args){
 const r=await fetch('https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{
  method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(args)});
 const data=await r.json();
 if(!data.ok && !data.description?.includes('message is not modified')) throw Error('Telegram '+r.status);
}
async function send(env,text,rows=[],mid){
 return api(env,mid?'editMessageText':'sendMessage',{chat_id:env.CHAT_ID,message_id:mid,text,
  parse_mode:'HTML',link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[...rows,...nav(env)]}});
}
async function cards(db,items,uid=1){
 if(!items.length)return [];
 const results=await db.batch(items.map(([title,url])=>db.prepare(
  'INSERT INTO user_cards(uid,title,url) VALUES(?,?,?) ON CONFLICT(uid,url) DO UPDATE SET title=user_cards.title RETURNING id,applied').bind(uid,title,url)));
 return results.map(({results:[r]},i)=>[link((i+1)+' · Откликнуться ↗',items[i][1]),
  btn(r.applied?'✓ Снять отметку':'Я откликнулся',(r.applied?'undo:':'apply:')+r.id)]);
}
export function search(data,query){
 const words=lower(query).split(/\s+/);
 return Object.entries(data.companies).flatMap(([name,c])=>Object.values(c.jobs)
  .filter(([title])=>words.every(w=>lower(name+' '+title).includes(w))).map(([t,u])=>[name+' · '+t,u]));
}
function listText(items){
 return items.map(([t,u],i)=>'\n\n'+(i+1)+'. <a href="'+esc(u)+'">'+esc(t.slice(0,175))+'</a>').join('');
}
function current(data){
 if(data?.companies){
  delete data.companies['Яндекс'];
  data.matches=data.matches.filter(j=>j.company!=='Яндекс');
 }
 if(!data?.verified)return data;
 const ok=url=>{
  const d=data.details?.[url];
  return d && Date.parse(d.checked)>Date.now()-6*3600000 && (!d.deadline||Date.parse(d.deadline)>Date.now());
 };
 for(const c of Object.values(data.companies))for(const [k,[,url]] of Object.entries(c.jobs))if(!ok(url))delete c.jobs[k];
 data.matches=data.matches.filter(j=>ok(j.url));
 return data;
}
function vacancies(data){
 const all=new Map(data.matches.map(j=>[j.url,j]));
 for(const [company,c] of Object.entries(data.companies))for(const [title,url] of Object.values(c.jobs))
  if(!all.has(url))all.set(url,{company,title,url});
 return [...all.values()];
}
async function read(db){
 const row=await db.prepare('SELECT catalog FROM snapshot WHERE id=1').first();
 return row?current(JSON.parse(row.catalog)):null;
}
export async function receive(env,u){
 const db=env.DB,cb=u.callback_query,m=cb?.message||u.message;
 const uid=account(m?.chat?.id,env);
 if(!uid||m.chat.type!=='private'||(cb||m).from?.id!==m.chat.id)return;
 env={...env,CHAT_ID:String(m.chat.id)};
 if(cb)await api(env,'answerCallbackQuery',{callback_query_id:cb.id}).catch(()=>{});
 if(await db.prepare('SELECT id FROM seen WHERE id=?').bind(u.update_id).first())return;
 const text=(m.text||'').trim();
 const cmd=lower(text.split(/\s+/)[0].split('@')[0]);
 const q=text.startsWith('/')?(cmd==='/search'?text.slice(7).trim():''):text;
 if(!cb && new TextEncoder().encode(q).length>52)return send(env,'Сократи запрос до 26 русских букв.');
 const action=cb?.data||(/^(?:📊\s*)?(?:статистика|статус|stats)$/iu.test(text)||['/stats','/statistics','/status'].includes(cmd)?'s:0':q?'q:0:'+q:({'/companies':'c:0','/matches':'m:0','/applied':'a:0','/status':'s:0'}[cmd]||'h:0'));
 const [mode,p,...rest]=action.split(':'),n=Number(p),arg=rest.join(':');
 if(!Number.isSafeInteger(n)||n<0)return;
 const data=await read(db);
 if(!data)return send(env,'Каталог пока загружается.');
 const names=Object.keys(data.companies).sort((a,b)=>a.localeCompare(b,'ru'));

 let body='',rows=[],jobs=[],size=5,total=0,mid=cb?m.message_id:undefined;
 if(!cb&&cmd==='/stop'){
  await savePrefs(db,[],uid);
  body='Уведомления отключены. Включить их можно в Радаре через значок колокольчика.';
 }else if(mode==='apply'||mode==='undo'){
  const row=await db.prepare(mode==='apply'?
   "UPDATE user_cards SET applied=coalesce(applied,datetime('now','+3 hours')) WHERE uid=? AND id=? RETURNING title,url,applied":
   'UPDATE user_cards SET applied=NULL WHERE uid=? AND id=? RETURNING title,url,applied').bind(uid,n).first();
  if(!row)return send(env,'Карточка устарела. Открой каталог заново.');
  body=(row.applied?'✅ Отклик сохранён. Резюме и письмо можно добавить в разделе «Профиль» в Радаре.':'Отметка снята')+'\n'+esc(row.title);
  rows=await cards(db,[[row.title,row.url]],uid);mid=undefined;
 }else if(mode==='s'){
  mid=undefined;
  const stats=summary(data);
  const mine=await db.prepare('SELECT url,applied,saved FROM user_cards WHERE uid=? AND (applied IS NOT NULL OR saved IS NOT NULL)').bind(uid).all();
  const live=new Set(vacancies(data).map(j=>j.url));
  body='<b>Статистика Радара</b>\n'+esc(data.stamp)+' МСК\n\n'+
   (stats.stale?'Проверка устарела. В последнем сборе было вакансий · '+stats.lastCount+'\nКарточки скрыты до повторной проверки.':
    'Вакансии · '+stats.total+'\nНовые за 24 часа · '+stats.fresh+'\nСтажировки · '+stats.interns+'\nНа hh.ru · '+stats.hh+'\nНа HireHi · '+stats.hirehi+'\nНа LinkedIn · '+stats.linkedin+'\nКомпании с вакансиями · '+stats.companies)+
   '\nПрочитано страниц · '+stats.checked+' из '+stats.sources+
   '\n\n<b>Мой профиль</b>\nОтклики · '+mine.results.filter(r=>r.applied).length+
   '\nВ избранном сейчас · '+mine.results.filter(r=>r.saved&&live.has(r.url)).length+
   '\nУведомления · '+((await prefs(db,uid)).join(', ')||'выключены');
 }else if(mode==='h'){
  body='Открой Радар, чтобы посмотреть IT-вакансии и настроить вкладку «Для тебя». Колокольчик открывает настройки уведомлений. /stop отключает их.\n\nНапиши должность или компанию, например «Python».\n/matches — стажировки\n/companies — компании\n/applied — мои отклики\n/stats — статистика каталога и откликов\n\nОтправь заявку на сайте и нажми «Я откликнулся».';
 }else if(mode==='c'){
  body='Выбери компанию';size=12;total=names.length;
  const buttons=names.slice(n*size,(n+1)*size).map((name,i)=>btn(name.slice(0,22)+' · '+Object.keys(data.companies[name].jobs).length,'j:0:'+(n*size+i)));
  while(buttons.length)rows.push(buttons.splice(0,2));
 }else{
  if(mode==='a'){
   body='Мои отклики';
   jobs=(await db.prepare('SELECT title,url,applied FROM user_cards WHERE uid=? AND applied IS NOT NULL ORDER BY applied DESC').bind(uid).all()).results.map(r=>[r.applied.slice(0,10)+' · '+r.title,r.url]);
  }else if(mode==='q'){body=esc(arg);jobs=search(data,arg)}
  else if(mode==='m'){body='ML, DS и AQA';jobs=data.matches.map(j=>[j.company+' · '+j.title,j.url])}
  else if(mode==='j'){
   const name=names[Number(arg)],c=data.companies[name];
   if(!c)return;
   body=esc(name)+(c.note?'\n'+esc(c.note):'');
   jobs=Object.values(c.jobs).map(([t,url])=>[name+' · '+t,url]);
   rows=c.sites.filter(s=>valid(s[1])).map(s=>[link((s[2]?'↗ ':'⚠ ')+s[0].slice(0,45),s[1])]);
  }else return;
  jobs=jobs.filter(j=>valid(j[1]));total=jobs.length;
  const selected=jobs.slice(n*size,(n+1)*size);
  body+=' · '+total+listText(selected);
  rows=[...await cards(db,selected,uid),...rows];
 }
 const go=i=>mode+':'+i+(arg?':'+arg:'');
 const pager=[];
 if(n>0&&total)pager.push(btn('← Назад',go(n-1)));
 if((n+1)*size<total)pager.push(btn('Дальше →',go(n+1)));
 if(pager.length)rows.push(pager);
 await send(env,body,rows,mid);
 await db.prepare('INSERT OR IGNORE INTO seen(id) VALUES(?)').bind(u.update_id).run();
}
export function scanDue(data,now=Date.now()){
 const latest=data?.syncedAt||Math.max(0,...Object.values(data?.details||{}).map(v=>Date.parse(v.checked)||0));
 // Allow for a few minutes of runner startup and collection time.
 return now-latest>=170*60000
}
async function sync(env,request){
 const db=env.DB;
 const {data,initial,history=[]}=await request.json();
 if(!data?.companies||!Array.isArray(data.matches))return new Response('bad catalog',{status:400});
 const previous=await read(db);
 current(data);
 const active=vacancies(data);
 const allowedGrades=await prefs(db);
 const eligible=new Map(active.map(j=>[j.url,grades(j.title)]).filter(([,gs])=>gs.some(g=>allowedGrades.includes(g))));
 const seen=new Set([...(previous?.known||[]),...(previous?vacancies(previous).map(j=>j.url):[]),...(initial?data.known||[]:[])]);
 const first=new Map(Object.entries(previous?.firstByUrl||{}));
 for(const [url,d] of Object.entries(previous?.details||{}))if(!first.has(url)&&d.firstSeen)first.set(url,d.firstSeen);
 for(const {url} of active){
  const d=data.details?.[url];
  if(!d)continue;
  if(!seen.has(url)&&!first.has(url))first.set(url,d.checked);
  d.firstSeen=first.get(url)||null;
 }
 data.syncedAt=Date.now();
 const writes=[];
 if(previous&&!initial){
  const before=Object.values(previous.companies).flatMap(c=>c.sites).filter(s=>s[2]).length;
  const now=Object.values(data.companies).flatMap(c=>c.sites).filter(s=>s[2]).length;
  if(now<Math.max(1,before*.35))return new Response('Too few sites; previous snapshot retained',{status:422});
  const fresh=active.filter(j=>!seen.has(j.url)&&valid(j.url));
  for(let i=0;i<fresh.length;i+=20){
   const chunk=fresh.slice(i,i+20).map(j=>[j.url,j.company+' · '+j.title,grades(j.title)]);
   writes.push(db.prepare(`INSERT OR IGNORE INTO deliveries(uid,url,title)
    SELECT p.id,json_extract(j.value,'$[0]'),json_extract(j.value,'$[1]')
    FROM preferences p,json_each(?) j WHERE p.id<0 AND EXISTS(
     SELECT 1 FROM json_each(p.grades) g JOIN json_each(j.value,'$[2]') v ON v.value=g.value)`).bind(JSON.stringify(chunk)));
  }
  for(const j of active)if(eligible.has(j.url)&&!seen.has(j.url)&&valid(j.url)){
   writes.push(db.prepare('INSERT OR IGNORE INTO alerts(url,title) VALUES(?,?)').bind(j.url,j.company+' · '+j.title));
  }
 }
 if(initial)for(const [title,url,date] of history)writes.push(db.prepare(
  'INSERT INTO user_cards(uid,title,url,applied) VALUES(1,?,?,?) ON CONFLICT(uid,url) DO UPDATE SET applied=excluded.applied').bind(title,url,date));
 data.known=[...new Set([...seen,...active.map(j=>j.url)])].slice(-5000);
 data.firstByUrl=Object.fromEntries(data.known.filter(u=>first.has(u)).map(u=>[u,first.get(u)]));
 writes.push(db.prepare('INSERT OR REPLACE INTO snapshot(id,catalog) VALUES(1,?)').bind(JSON.stringify(data)));
 writes.push(db.prepare('DELETE FROM seen WHERE created<unixepoch()-604800'));
 await db.batch(writes);
 if(!initial){
  const alerts=(await db.prepare('SELECT url,title FROM alerts LIMIT 30').all()).results;
  while(alerts.length){
   const batch=alerts.splice(0,5);
   const jobs=batch.filter(j=>eligible.has(j.url)).map(j=>[eligible.get(j.url).join('/')+' · '+j.title,j.url]);
   if(jobs.length)await send(env,'<b>Новые IT-вакансии</b>'+listText(jobs),await cards(db,jobs));
   await db.batch(batch.map(({url:u})=>db.prepare('DELETE FROM alerts WHERE url=?').bind(u)));
  }
 }
 return Response.json({companies:Object.keys(data.companies).length,matches:data.matches.length,stamp:data.stamp});
}
export async function deliver(env){
 const db=env.DB;
 const queue=(await db.prepare('SELECT uid,min(id) AS first_id FROM deliveries GROUP BY uid ORDER BY first_id LIMIT 6').all()).results;
 if(!queue.length)return;
 const data=await read(db);
 if(!data)return;
 const active=new Map(vacancies(data).map(j=>[j.url,grades(j.title)]));
 for(const {uid} of queue){
  if(uid>=0)continue;
  const allowed=await prefs(db,uid);
  const batch=(await db.prepare('SELECT id,url,title FROM deliveries WHERE uid=? ORDER BY id LIMIT 5').bind(uid).all()).results;
  const jobs=batch.filter(j=>active.get(j.url)?.some(g=>allowed.includes(g))).map(j=>[active.get(j.url).join('/')+' · '+j.title,j.url]);
  if(!batch.length)continue;
  const last=batch.at(-1).id;
  try{
   if(jobs.length)await send({...env,CHAT_ID:String(-uid)},'<b>Новые IT-вакансии</b>'+listText(jobs),await cards(db,jobs,uid));
  }catch(e){
   if(e.message==='Telegram 403'){
    await savePrefs(db,[],uid);
    await db.prepare('DELETE FROM deliveries WHERE uid=?').bind(uid).run();
   }else{
    await db.prepare('UPDATE deliveries SET attempts=attempts+1 WHERE uid=? AND id<=?').bind(uid,last).run();
    await db.prepare('DELETE FROM deliveries WHERE uid=? AND attempts>=3').bind(uid).run();
   }
   continue
  }
  await db.prepare('DELETE FROM deliveries WHERE uid=? AND id<=?').bind(uid,last).run();
 }
}
export default {scheduled(event,env,ctx){ctx.waitUntil(deliver(env))},async fetch(req,env){
 const path=new URL(req.url).pathname;
 if(path==='/api')return mini(req,env,read);
 if(req.method==='POST'&&path==='/telegram'&&env.HOOK_SECRET&&req.headers.get('x-telegram-bot-api-secret-token')===env.HOOK_SECRET){
  await receive(env,await req.json());return new Response('ok');
 }
 if(req.method==='GET'&&path==='/sync'&&env.SYNC_KEY&&req.headers.get('authorization')==='Bearer '+env.SYNC_KEY){
  return new Response(scanDue(await read(env.DB))?'run':'skip',{headers:{'cache-control':'no-store'}})
 }
 if(req.method==='POST'&&path==='/sync'&&env.SYNC_KEY&&req.headers.get('authorization')==='Bearer '+env.SYNC_KEY){
  const initial=req.headers.get('x-initial')==='yes';
  if(initial&&req.headers.get('x-admin')!==env.HOOK_SECRET)return new Response('denied',{status:403});
  if(!initial)return sync(env,{json:async()=>({data:await req.json()})});
  return sync(env,req);
 }
 return new Response('Not found',{status:404});
}};
