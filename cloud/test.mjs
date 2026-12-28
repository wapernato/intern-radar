import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import worker,{receive} from './worker.mjs';
const store=new DatabaseSync(':memory:');
store.exec(readFileSync('cloud/schema.sql','utf8'));
const env={BOT_TOKEN:'test',CHAT_ID:'42',HOOK_SECRET:'hook',SYNC_KEY:'key',DB:{
 prepare(sql){
  const stmt=store.prepare(sql);let params=[];
  return {bind(...args){params=args;return this},first(){return stmt.get(...params)},all(){return {results:stmt.all(...params)}},run(){return stmt.run(...params)}};
 },batch:async queries=>queries.map(q=>q.all())
}};
const sent=[];
globalThis.fetch=async (url,args)=>{sent.push(JSON.parse(args.body));return Response.json({ok:true})};
const urlFixture='https://example.org/python';
const data={stamp:'test',matches:[{company:'Demo',title:'Python',url:urlFixture}],
 companies:{Demo:{jobs:{python:['Python',urlFixture]},sites:[['Jobs','https://example.org/',true]]}}};
const sync=async()=>worker.fetch(new Request('https://test/sync',{method:'POST',headers:{authorization:'Bearer key'},body:JSON.stringify(data)}),env);
assert.equal((await sync()).status,200);
assert.equal(sent.length,0);
let id=0;
const msg={from:{id:42},chat:{id:42,type:'private'},message_id:501};
async function call(action){
 const update_id=++id;
 await receive(env,action.startsWith('/')?{update_id,message:{...msg,text:action}}:{update_id,callback_query:{id:'xyz',from:msg.from,message:msg,data:action}});
 const reply=sent.at(-1);
 assert.ok(reply.text.length<4096);
 for(const row of reply.reply_markup.inline_keyboard)for(const b of row)assert.ok(Buffer.byteLength(b.callback_data||'')<=64);
 return reply;
}
await receive(env,{message:{...msg,chat:{id:10,type:'private'},text:'/status'}});
assert.equal(sent.length,0);
let r=await call('/matches');
const key=r.reply_markup.inline_keyboard[0][1].callback_data;
await call(key);await call(key);
data.matches=[];
await sync();
r=await call('/applied');
assert.match(r.text,/· 1/);
await call(r.reply_markup.inline_keyboard[0][1].callback_data);
assert.match((await call('/applied')).text,/· 0/);
await call('/search Python');
await call('/status');
const snapshot=JSON.parse(store.prepare('SELECT catalog FROM snapshot WHERE id=1').get().catalog);
assert.ok(!snapshot.companies['Яндекс']);
assert.ok(!snapshot.matches.some(j=>j.company==='Яндекс'));
for(let i=0;i<Object.keys(snapshot.companies).length;i++)await call('j:0:'+i);
data.matches=[{title:'ML',url:'https://test.org/new',company:'Test'}];
await sync();
assert.match(sent.at(-1).text,/Новые IT-вакансии/);
const count=sent.length;await sync();assert.equal(sent.length,count);
assert.equal((await worker.fetch(new Request('https://test/telegram',{method:'POST'}),env)).status,404);
console.log('Cloud tests passed');
assert.equal((await worker.fetch(new Request('https://test/api',{method:'POST'}),env)).status,401);
assert.equal((await worker.fetch(new Request('https://test/api',{method:'POST',headers:{'x-telegram-init':'user=foo&signature=bad'}}),env)).status,401);
const company=data.companies[Object.keys(snapshot.companies)[0]];
data.verified=true;
const checked=new Date().toISOString();
data.details={};
for(const [id,meta] of Object.entries({open:{checked},expired:{checked,deadline:'2001-01-01'},stale:{checked:'2001-01-01'}})){
 const url='https://test.org/'+id;
 company.jobs[id]=['Developer '+id,url];
 data.details[url]=meta;
}
await sync();
assert.match(sent.at(-1).text,/Developer open/);
assert.doesNotMatch(sent.at(-1).text,/expired|stale/);
const after=sent.length;await sync();assert.equal(sent.length,after);
const {grades,savePrefs,prefs}=await import('./grades.mjs');
assert.deepEqual(grades('Middle/Senior Java'),['Middle','Senior']);
assert.deepEqual(grades('Стажёр Python'),['Стажёр']);
assert.deepEqual(await savePrefs(env.DB,['Junior']),['Junior']);
assert.deepEqual(await prefs(env.DB),['Junior']);
for(const g of ['Senior','Junior','Middle/Junior']){
 const url='https://test.org/grade/'+g;
 company.jobs[g]=[g+' Developer',url];data.details[url]={checked};
}
await sync();
assert.match(sent.at(-1).text,/Junior Developer/);
assert.doesNotMatch(sent.at(-1).text,/Senior/);
assert.equal(sent.length,after+1);
await savePrefs(env.DB,[]);
company.jobs.new=['Junior Python','https://test.org/muted'];
data.details['https://test.org/muted']={checked};
await sync();assert.equal(sent.length,after+1);
const {feedSettings}=await import('./mini.mjs');
const personal={roles:['Разработка'],languages:['Python'],grades:['Junior'],intern:false};
assert.equal(await feedSettings(env.DB),null);
await feedSettings(env.DB,personal);
assert.deepEqual(await feedSettings(env.DB),personal);
assert.deepEqual(await prefs(env.DB),[]);
assert.equal(await feedSettings(env.DB,{...personal,grades:['invalid']}),false);
assert.equal(await feedSettings(env.DB,null),null);
const {account}=await import('./mini.mjs');
const {deliver}=await import('./worker.mjs');
const guest=account(90,env);
assert.equal(guest,-90);assert.equal(account(42,env),1);
assert.deepEqual(await prefs(env.DB,guest),[]);
const other=async action=>{
 const message={...msg,from:{id:90},chat:{id:90,type:'private'}};
 const update_id=++id;
 await receive(env,action.startsWith('/')?{message:{...message,text:action},update_id}:{callback_query:{id:'g',message,from:message.from,data:action},update_id});
 assert.equal(String(sent.at(-1).chat_id),'90');
 return sent.at(-1)
};
await other('/start');
await call(key);
assert.match((await other(key)).text,/устарела/);
assert.match((await other('/applied')).text,/· 0/);
const own=(await call('/applied')).text;
await savePrefs(env.DB,['Junior'],guest);
await feedSettings(env.DB,personal,guest);
assert.equal(await feedSettings(env.DB),null);
for(const g of ['Junior','Senior']){
 const url='https://test.org/new-guest/'+g;
 company.jobs['new'+g]=[g+' Developer',url];data.details[url]={checked:new Date().toISOString()};
}
await sync();await deliver(env);
assert.equal(String(sent.at(-1).chat_id),'90');
assert.match(sent.at(-1).text,/Junior/);assert.doesNotMatch(sent.at(-1).text,/Senior/);
await other(sent.at(-1).reply_markup.inline_keyboard[0][1].callback_data);
assert.match((await other('/applied')).text,/· 1/);
assert.equal((await call('/applied')).text,own);
await other('/stop');assert.deepEqual(await prefs(env.DB,guest),[]);
console.log('Two private chats passed');
const {scanDue}=await import('./worker.mjs');
const now=Date.now();
assert.equal(scanDue({syncedAt:now-120*60000},now),false);
assert.equal(scanDue({syncedAt:now-180*60000},now),true);
assert.equal(scanDue(null,now),true);
const readTest=()=>JSON.parse(store.prepare('SELECT catalog FROM snapshot').get().catalog);
const orig=readTest().details['https://test.org/open'].firstSeen;
const removed=company.jobs.open;
delete company.jobs.open;delete data.details['https://test.org/open'];await sync();
company.jobs.open=removed;data.details[removed[1]]={checked:new Date(now+10000).toISOString()};
await sync();
assert.ok(orig);
assert.equal(readTest().details[removed[1]].firstSeen,orig);
const {summary}=await import('./mini.mjs');
for(const c of ['/stats','/status','/statistics','s:0']){
 const stats=await call(c);
 assert.match(stats.text,/Статистика Радара/);
 assert.match(stats.text,/Отклики · 1/);
 assert.equal(stats.message_id,undefined);
}
await receive(env,{update_id:++id,message:{...msg,text:'Статистика'}});
assert.match(sent.at(-1).text,/Статистика Радара/);
const expired={...readTest(),syncedAt:Date.now()-7*3600000};
assert.equal(summary(expired).stale,true);
