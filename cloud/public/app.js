'use strict';
const tg=window.Telegram?.WebApp;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const lower=s=>s.toLowerCase().replaceAll('ё','е');
const paths={
 bell:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3z M10 20q2 2 4 0',
 reload:'M20 5v6h-6 M20 11a8 8 0 1 0-2 7',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
 filter:'M3 7h3m4 0h11M3 17h11m4 0h3 M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 feed:'M21 12a9 9 0 1 1-9-9 M16 12a4 4 0 1 1-4-4 M12 12l8-8',
 save:'M6 3h12v18l-6-4-6 4Z',applied:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0',
 companies:'M3 21h18M5 21V4h9v17M14 9h5v12M8 8h3m-3 4h3m-3 4h3',
 arrow:'M6 18L18 6M7 6h11v11',x:'M6 6l12 12M6 18L18 6',check:'M4 13l5 5L20 6'};
const icon=(k,w=21)=>'<svg width="'+w+'" height="'+w+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const sections={feed:'Вакансии',companies:'Компании',save:'Избранное',applied:'Профиль'};
let language='',levels=[],alerts=[],profile=null;
const namesByToken=new Map('Python Java JavaScript TypeScript Kotlin Swift Go Rust Scala PHP Ruby Dart SQL Perl Lua Elixir Haskell Objective-C C++ C# C 1С'.split(' ').map(n=>[n.toLowerCase(),n]));
for(const [token,name] of Object.entries({golang:'Go',js:'JavaScript',ts:'TypeScript','1c':'1С','си':'C','питон':'Python','пайтон':'Python','джава':'Java'}))namesByToken.set(token,name);
function languages(j){
 const text=[j.title,...j.skills,...j.requirements].join(' ').toLowerCase().replace(/с(?=[+#])/g,'c').replace(/с\+\+/g,'c++').replace(/с#(?!\w)/g,'c#');
 const tokens=text.match(/objective-c|c\+\+|c#|[\p{L}\d]+/gu)||[];
 return [...new Set(tokens.map(t=>namesByToken.get(t)).filter(Boolean))]
}
function fillLanguages(el,jobs,active,value){
 const counts=new Map();
 if(active)for(const j of jobs)for(const lang of j.langs)counts.set(lang,(counts.get(lang)||0)+1);
 el.replaceChildren(new Option('Все языки программирования',''));
 for(const [lang,n] of [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])))el.add(new Option(lang+' · '+n,lang,false,value===lang));
 el.hidden=!counts.size;
 el.classList.toggle('chosen',!!el.value);
 return el.value
}
const groups=[
 ['QA и тестирование',/тестиров|автотест|\b(qa|aqa|sdet)\b/],
 ['ML и Data Science',/машинного обуч|нейросет|data scien|\b(ml|ds|llm|nlp|rl|ai|cv)\b|machine learning|computer vision/],
 ['Аналитика',/аналит|analyst|business intelligence/],['Дизайн',/дизайн|designer|ux\/ui/],
 ['Инфраструктура',/devops|sre\b|администратор|инфраструктур/],['Безопасность',/безопасност|security/],
 ['Разработка',/разработ|developer|программист|backend|frontend|java|python|software engineer|golang|fullstack|бэкенд|фронтенд|бекенд|программного обеспечения|(?:ios|android|kotlin|swift|php|rust|go) engineer/],
 ['Продукт и проекты',/продукт|продакт|проект|project|product/],['Поддержка',/поддержк|support/],
 ['Маркетинг',/маркет|реклам|marketing|smm/],['Продажи',/продаж|sales|клиент/],['Инженерия',/инженер|engineer/],
 ['Управление',/менеджер|руководитель|директор|manager/]];
const tag=(t,c='')=>'<span class="tag '+c+'">'+esc(t)+'</span>';
const badge=name=>{
 const colors=['#ddf5eb','#ffe4d6','#e3e7ff','#fce0ef','#dcf2ff'];
 const [bg,ink,text]=({'Яндекс':['#ffdd52','#151221','Я'],'Сбербанк':['#daf8dd','#058148','С'],'Авито':['#d9f3ff','#137eb6','А'],'OZON':['#165aff','#fff','O'],'X5 Tech':['#dff6cf','#29621c','X5'],'ВКонтакте':['#1677ff','#fff','VK']})[name]||[colors[name.length%5],'#332958',name.slice(0,2)];
 return '<span class="mark" style="background:'+bg+';color:'+ink+'">'+esc(text)+'</span>'
};
let items=[],tab='feed',mode='all',company='',role='',reqOnly=false,limit=20,stamp='',busy=false,timer,selected;
function theme(){
 const dark=tg?.colorScheme==='dark';
 document.documentElement.classList.toggle('dark',dark);
 if(tg?.isVersionAtLeast('6.9')){tg.setHeaderColor(dark?'#12121c':'#f4f4fb');tg.setBackgroundColor(dark?'#12121c':'#f4f4fb')}
}
theme();tg?.onEvent('themeChanged',theme);tg?.ready();tg?.expand();
$('notify').innerHTML=icon('bell',20);$('reload').innerHTML=icon('reload');$('filters').innerHTML=icon('filter');$('glass').innerHTML=icon('search',19);
function toast(t){clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=t;timer=setTimeout(()=>$('toast').hidden=true,2400)}
async function call(body){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Radar-Version':'2','X-Telegram-Init':tg?.initData||''},body:JSON.stringify(body)});
 if(!r.ok)throw Error(r.status===401?'Закрой приложение и снова открой его через меню Telegram.':r.status===409?'Вакансии больше нет в каталоге. Обнови список.':'Не удалось связаться с сервером. Попробуй ещё раз.');
 return r.json()
}
const listingDate=j=>Date.parse(j.published)||Date.parse(j.firstSeen)||0;
const recent=j=>{const age=Date.now()-Date.parse(j.firstSeen);return age>=0&&age<86400000};
const boards={hh:'hh.ru',hirehi:'HireHi',linkedin:'LinkedIn'};
const boardLinks={hh:'https://hh.ru/',hirehi:'https://hirehi.ru/',linkedin:'https://www.linkedin.com/jobs/search/?keywords=Software%20Engineer%20Intern&location=Worldwide&f_E=1'};
function sourceLabel(j){return j.board?tag(boards[j.board],j.board+'Tag'):''}
function ingest(jobs,rows){
 const map=new Map(rows.map(r=>[r.url,r]));
 items=jobs.map(j=>{
  map.delete(j.url);
  const title=j.title.replace(/^#[^#]*?(?=Стаж[её]р)/i,'').replace(/ · программа \/ стажировка$/,'').replace(/^#[\s\S]*?(?=Стаж[её]р)/i,'');
  const role=groups.find(g=>g[1].test(lower(title)))?.[0]||'Другие роли';
  const intern=j.focus||/стаж[её]р|стажиров|\bintern(ship)?\b|residency/i.test(j.title);
  const host=new URL(j.url).hostname;
  const board=Object.keys(boards).find(k=>{const domain={hh:'hh.ru',hirehi:'hirehi.ru',linkedin:'linkedin.com'}[k];return host===domain||host.endsWith('.'+domain)});
  return {...j,title,role,intern,board,hh:/^https:\/\/(?:[\w-]+\.)*hh\.ru\//i.test(j.url)}
 });
 for(const r of map.values()){
  const [company,...parts]=r.title.split(' · ');
  items.push({company,title:parts.join(' · ')||r.title,url:r.url,old:true,role:'Вне каталога'})
 }
 const states=new Map(rows.map(r=>[r.url,r]));
 items.forEach((j,i)=>{const s=states.get(j.url);j.i=i;j.saved=s?.saved;j.applied=s?.applied;j.skills=j.skills||[];j.requirements=j.requirements||[];j.grades=j.grades||['Не указан'];j.langs=j.role==="Разработка"?languages(j):[]});
 items.sort((a,b)=>listingDate(b)-listingDate(a)||Number(!!b.requirements.length)-Number(!!a.requirements.length));
 items.forEach((j,i)=>j.i=i)
}
let metrics={},dbName,original=[],docs=new Map(),localReady=false;
async function load(){
 if(busy||$('sheet').open)return;
 busy=true;$('reload').disabled=true;
 try{
  if(!tg?.initData)throw Error('Для доступа к личному каталогу открой Радар в Telegram.');
  const d=await call({action:'load'});profile=d.profile??null;levels=d.levels||[];alerts=d.alerts||[];
  $('notify').hidden=!levels.length;
  dbName=d.scope==='owner'?'radar-materials-v1':'radar-materials-v2-'+d.scope;
  await readMaterials(d.rows);
  metrics=d.stats||{};original=d.jobs;stamp=d.stamp;ingest(d.jobs,d.rows);
  $('app').hidden=$('nav').hidden=false;$('wait').hidden=true;draw();
 }catch(e){
  if(!$('app').hidden)toast(e.message);
  else $('wait').innerHTML='<h2>Радар стажировок</h2><p>'+esc(e.message)+'</p><a class="primary" href="https://t.me/YOUR_BOT_USERNAME">Открыть бота в Telegram</a>';
 }finally{busy=false;$('reload').disabled=false}
}
function base(){
 if(tab==='applied'||tab==='save'){
  const key=tab==='applied'?'applied':'saved';
  return items.filter(j=>j[key]&&(tab==="applied"||!j.old)).sort((a,b)=>b[key].localeCompare(a[key]));
 }
 return items.filter(j=>!j.old&&(mode==='all'||(mode==='new'?recent(j):mode==='focus'?matchesFeed(j):boards[mode]?j.board===mode:j.intern)))
}
function pool(){
 const words=lower($('query').value).split(/\s+/);
 return base().filter(j=>words.every(w=>lower([j.title,j.company,j.role,...j.skills,...j.requirements,tab==='applied'?docs.get(j.url)?.resume:''].join(' ')).includes(w)))
}
const reqText=j=>j.requirements.length?j.requirements.join(' · '):j.skills.join(', ');
function dates(j,compact=false){
 if(j.old)return '';
 const fmt=(v,time=false)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',...(time?{hour:'2-digit',minute:'2-digit'}:{year:'numeric'})});
 return '<div class="dates">'+[compact?'':j.published?'Опубликовано '+fmt(j.published):'Дата публикации не указана',!compact&&j.firstSeen?'В Радаре с '+fmt(j.firstSeen,true)+' МСК':'',!compact&&j.checked?'Проверено '+fmt(j.checked,true)+' МСК':'',j.deadline?'Приём до '+fmt(j.deadline,true)+' МСК':''].filter(Boolean).map(t=>'<span>'+t+'</span>').join('')+'</div>'
}
function byline(j){
 const d=(mode==='new'?j.firstSeen:j.published)||j.firstSeen||j.checked;
 if(j.old||!d)return '';
 const date=new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'Europe/Moscow'});
 return '<small>'+(mode!=='new'&&j.published?'Опубликовано ':j.firstSeen?'В Радаре с ':'Проверено ')+date+'</small>'
}
function card(j){
 if(tab==="applied")return profileCard(j);
 const r=reqText(j);
 return '<article data-index="'+j.i+'"><div class="top"><div class="company">'+badge(j.company)+'<div>'+esc(j.company)+byline(j)+'</div></div><button class="save '+(j.saved?'active':'')+'" data-save="'+j.i+'" aria-label="'+(j.saved?'Убрать из избранного':'В избранное')+'">'+icon('save')+'</button></div><h3>'+esc(j.title)+'</h3>'+(j.deadline?dates(j,true):'')+'<div class="tags">'+tag(j.role)+sourceLabel(j)+(j.old||j.grades[0]==='Не указан'?'':tag(j.grades.join(' / '),'gradeTag'))+j.langs.map(l=>tag(l)).join('')+(j.old?tag('Вне каталога'):j.intern&&!j.grades.includes('Стажёр')?tag('Стажировка','done'):'')+(j.applied?tag('Отклик · '+j.applied.slice(0,10).split('-').reverse().join('.'),'done'):'')+'</div><div class="req">'+(r?'<b>'+(j.requirements.length?'Требования':'Навыки')+' · </b>'+esc(r):'Требования смотри на сайте работодателя')+'</div><div class="actions"><button class="secondary" data-open="'+j.i+'">Подробнее</button>'+out(j)+'</div></article>'
}
function out(j){return '<a class="primary" target="_blank" rel="noopener noreferrer" href="'+esc(j.url)+'" data-out="'+j.i+'">'+(j.old||j.applied?'На сайт':'Откликнуться')+icon('arrow',16)+'</a>'}
function draw(){
 $('profileInfo').hidden=tab!=='applied';
 if(tab==='applied'){
  const history=base();
  $('profileInfo').innerHTML='<b>Мои отклики · '+history.length+'</b><span>'+history.filter(j=>docs.get(j.url)?.resume||docs.get(j.url)?.file).length+' с резюме · '+history.filter(j=>docs.get(j.url)?.letter).length+' с письмом</span><small>'+esc(storageNotice())+'</small>';
 }
 $('heading').textContent=tab==='feed'?({new:'За 24 часа',focus:'Для тебя',...boards,all:'Вакансии',intern:'Стажировки'})[mode]:sections[tab];
 $('stamp').textContent='Статистика · '+stamp.slice(-5)+' ↗';
 $('nav').innerHTML=Object.entries(sections).map(([k,t])=>'<button data-tab="'+k+'" class="'+(tab===k?'on':'')+'">'+icon(k,22)+t+'</button>').join('');
 $('tabs').hidden=tab==='save'||tab==='applied';
 $('tabs').innerHTML=Object.entries({all:'Все',new:'Новые',focus:'Для тебя',intern:'Стажировки'}).map(([k,t])=>'<button data-mode="'+k+'" class="'+(mode===k?'on':'')+'">'+t+'</button>').join('');
 $('personal').hidden=mode!=='focus'||$('tabs').hidden;
 const summary=profile?[...profile.roles,...profile.languages,...profile.grades,...(profile.intern?['Стажировки']:[])].join(' · ')||'Все вакансии':'Стандартная подборка';
 $('personal').innerHTML=icon('filter',18)+'<span>'+esc(summary)+'</span><b>Настроить</b>';
 const available=items.filter(j=>!j.old);
 const countsByMode={all:available.length,new:available.filter(recent).length,focus:available.filter(j=>matchesFeed(j)).length,intern:available.filter(j=>j.intern).length,hh:available.filter(j=>j.hh).length};
 $('boards').hidden=$('tabs').hidden;
 $('boards').innerHTML=Object.entries(boards).map(([k,t])=>'<button class="'+k+'Tag" data-mode="'+k+'" aria-pressed="'+(mode===k)+'">'+t+' <small>'+available.filter(j=>j.board===k).length+'</small></button>').join('');
 $('sourceLink').hidden=!boards[mode]||$('tabs').hidden;
 if(boards[mode]){$('sourceLink').href=boardLinks[mode];$('sourceLink').textContent='Открыть '+boards[mode]+' ↗'}
 for(const btn of $('tabs').children){
  btn.setAttribute('aria-pressed',btn.dataset.mode===mode);
  btn.innerHTML+='<small>'+countsByMode[btn.dataset.mode]+'</small>'
 }
 const options=new Map();
 for(const item of base().filter(j=>(!company||j.company===company)&&(!reqOnly||reqText(j))))options.set(item.role,(options.get(item.role)||0)+1);
 $('quick').replaceChildren(new Option('Все направления',''));
 for(const [k,n] of [...options].sort((a,b)=>b[1]-a[1]))$('quick').add(new Option(k+' · '+n,k,false,role===k));
 $('quick').hidden=!options.size;
 $('quick').classList.toggle('chosen',!!role);
 $('chips').innerHTML=[['company',company],['req',reqOnly?'С требованиями':'']].filter(([,v])=>v).map(([k,v])=>'<button data-clear="'+k+'">'+esc(v)+icon('x',14)+'</button>').join('');
 $('filters').classList.toggle('on',!!(company||role||reqOnly));
 $('reset').hidden=!(company||role||reqOnly||$('query').value);
 let jobs=pool().filter(j=>(!role||j.role===role)&&(!company||j.company===company)&&(!reqOnly||reqText(j)));
 language=fillLanguages($('language'),jobs,role==='Разработка',language);
 if(language)jobs=jobs.filter(j=>j.langs.includes(language));
 const grade=$('grade').value,order=$('order').value;
 $('grade').replaceChildren(new Option('Все грейды',''));
 for(const g of levels){
  const n=jobs.filter(j=>j.grades.includes(g)).length;
  if(n||g===grade)$('grade').add(new Option(g+' · '+n,g,false,g===grade));
 }
 if(grade)jobs=jobs.filter(j=>j.grades.includes(grade));
 $('order').hidden=tab==='companies';
 $('order').options[0].textContent=['save','applied'].includes(tab)?'По отметке':'По дате';
 if(mode==='new')jobs.sort((a,b)=>Date.parse(b.firstSeen)-Date.parse(a.firstSeen));
 if(order){
  const rank=j=>Math.min(...j.grades.map(g=>g==='Не указан'?99:levels.indexOf(g)*(order==='up'?1:-1)));
  jobs.sort((a,b)=>rank(a)-rank(b));
 }
 if(grade||order)$('reset').hidden=false;
 $('more').hidden=true;
 if(tab==='companies'){
  const counts=new Map();
  for(const j of jobs)counts.set(j.company,(counts.get(j.company)||0)+1);
  $('total').textContent=counts.size;
  $('cards').innerHTML=[...counts].sort((a,b)=>b[1]-a[1]).map(([k,n])=>'<article><button class="row" data-company="'+esc(k)+'"><span class="company">'+badge(k)+esc(k)+'</span>'+tag(n+' →')+'</button></article>').join('')
 }else{
  $('total').textContent=jobs.length;
  $('cards').innerHTML=jobs.slice(0,limit).map(card).join('');$('more').hidden=limit>=jobs.length
 }
 if(!jobs.length&&boards[mode]&&!available.some(j=>j.board===mode))$('cards').innerHTML='<div class="empty">Сейчас нет проверенных вакансий с '+boards[mode]+'. Можно посмотреть выдачу на сайте.</div>';
 else if(!jobs.length)$('cards').innerHTML='<div class="empty">'+(tab==='save'&& !base().length?'Нажми на закладку в карточке, чтобы сохранить вакансию.':tab==='applied'&&!base().length?'После отправки заявки открой «Подробнее» и нажми «Я откликнулся».':'Совпадений нет. Измени запрос или фильтры.')+'</div>';
}
const closeBtn='<button class="icon" aria-label="Закрыть" data-close>'+icon('x')+'</button>';
function show(html){$('inside').innerHTML=html;if(!$('sheet').open)$('sheet').showModal();$('sheet').scrollTop=0;tg?.BackButton?.show()}
function detail(j){
 selected=j;
 show('<div class="row"><div class="company">'+badge(j.company)+esc(j.company)+'</div>'+closeBtn+'</div><h2>'+esc(j.title)+'</h2>'+dates(j)+'<div class="tags">'+tag(j.role)+sourceLabel(j)+(j.old?'':tag(j.grades.join(' / '),'gradeTag'))+j.langs.map(l=>tag(l)).join('')+(j.applied?tag('Отклик отправлен','done'):'')+'</div><strong>Требования</strong>'+(j.requirements.length?'<ul>'+j.requirements.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>':'<div class="muted">Условия не удалось извлечь. Уточни их у работодателя.</div>')+(j.skills.length?'<div class="tags">'+j.skills.map(t=>tag(t)).join('')+'</div>':'')+out(j)+(j.applied?materialButton(j):'')+'<button class="secondary" data-apply="'+j.i+'">'+(j.applied?'Снять отметку об отклике':icon('check')+'Я откликнулся')+'</button><small class="muted">Заявка отправляется на сайте. Отметка сохраняется только в Радаре.</small>')
}
function filter(){
 let rank=$('grade').value;
 const field=(id,label,symbol)=>'<label class="picker" '+(id==='langChoice'?'id="langLabel"':'')+'>'+icon(symbol,19)+'<span>'+label+'</span><select id="'+id+'"></select></label>';
 show('<div class="row"><h2>Фильтры</h2>'+closeBtn+'</div>'+
  '<div id="pickers">'+field('employer','Компания','companies')+field('role','Направление','feed')+field('langChoice','Язык программирования','filter')+field('exact','Вакансия','search')+'</div>'+
  '<div class="gradePanel"><strong>Грейд</strong><div id="rankButtons"></div></div>'+
  '<label class="requireSwitch"><span>Только с требованиями<small>Или списком навыков</small></span><input id="required" type="checkbox" role="switch" '+(reqOnly?'checked':'')+'></label>'+
  '<div id="filterFooter"><button class="secondary" id="clearAll">Сбросить</button><button class="primary" id="accept">Показать</button></div>');
 const opts=(el,label,values,current)=>{el.replaceChildren(new Option(label,''));for(const v of [...new Set(values)].sort((a,b)=>a.localeCompare(b,'ru')))el.add(new Option(v,v,false,v===current))};
 function update(stage){
  let jobs=pool().filter(j=>!$('required').checked||reqText(j));
  const select=(id,label,key,initial)=>{
   const el=$(id);
   opts(el,label,jobs.map(j=>j[key]),stage===0?initial:el.value);
   if(el.value)jobs=jobs.filter(j=>j[key]===el.value)
  };
  select('employer','Все компании','company',company);
  select('role','Все направления','role',role);
  const lang=fillLanguages($('langChoice'),jobs,$('role').value==='Разработка',stage===0?language:$('langChoice').value);
  $('langLabel').hidden=$('langChoice').hidden;
  if(lang)jobs=jobs.filter(j=>j.langs.includes(lang));
  select('exact','Все вакансии','title','');
  $('rankButtons').innerHTML=['',...levels].map(g=>{
   const n=jobs.filter(j=>!g||j.grades.includes(g)).length;
   return '<button data-rank="'+esc(g)+'" aria-pressed="'+(rank===g)+'" '+(!n&&g&&rank!==g?'disabled':'')+'>'+esc(g||'Все')+' <small>'+n+'</small></button>'
  }).join('');
  if(rank)jobs=jobs.filter(j=>j.grades.includes(rank));
  $('accept').textContent='Показать · '+jobs.length;$('accept').disabled=!jobs.length
 }
 $('rankButtons').onclick=e=>{const btn=e.target.closest('button');if(btn){rank=btn.dataset.rank===rank?'':btn.dataset.rank;update(3)}};
 $('langChoice').onchange=()=>update(2);update(0);$('employer').onchange=()=>update(1);$('role').onchange=()=>update(2);$('exact').onchange=()=>update(3);$('required').onchange=()=>update(3);
 $('accept').onclick=()=>{if(rank&&!Array.from($('grade').options).some(o=>o.value===rank))$('grade').add(new Option(rank,rank));$('grade').value=rank;language=$('langChoice').value;role=$('role').value;company=$('employer').value;reqOnly=$('required').checked;if($('exact').value){$('query').value=$('exact').value;tab='feed'===tab||tab==='companies'?'feed':tab} $('sheet').close();limit=20;draw()};
 $('clearAll').onclick=()=>{$('sheet').close();reset()}
}
function reset(){$('order').value=$('grade').value='';language=role=company=$('query').value='';reqOnly=false;limit=20;draw()}
async function toggle(j,action){
 if(busy)return;
 busy=true;
 const value=!(action==='save'?j.saved:j.applied);
 try{
  const {rows}=await call({action,url:j.url,value});
  if(action==='apply'&&value)await readMaterials(rows);
  ingest(original,rows);draw();
  if(action==='apply'&&value){editMaterials(items.find(v=>v.url===j.url));return}
  $('sheet').close();
  tg?.HapticFeedback?.notificationOccurred('success');
  toast(action==='save'?(value?'Сохранено':'Убрано из избранного'):(value?'Отклик сохранён':'Отметка снята'))
 }catch(e){$('sheet').close();toast(e.message)}finally{busy=false}
}
$('sheet').onclose=()=>{tg?.BackButton?.hide();selected=null};tg?.BackButton?.onClick(()=>$('sheet').close());
$('language').onchange=()=>{language=$('language').value;limit=20;draw()};
$('quick').onchange=()=>{role=$('quick').value;limit=20;draw()};
$('reload').onclick=load;$('query').oninput=()=>{limit=20;draw()};$('filters').onclick=filter;
$('reset').onclick=reset;$('more').onclick=()=>{limit+=20;draw()};
document.addEventListener('click',e=>{
 const target=e.target.closest('button,a,article');if(!target)return;
 const d=target.dataset;
 if(d.tab){tab=d.tab;mode='all';reset();scrollTo(0,0)}
 else if(d.mode){mode=d.mode;reset()}
 else if(d.company){tab='feed';company=d.company;draw();scrollTo(0,0)}
 else if(d.clear){if(d.clear==='company')company='';else if(d.clear==='role')role='';else reqOnly=false;draw()}
 else if(d.save!=null)toggle(items[d.save],'save');
 else if(d.material!=null)editMaterials(items[d.material]);
 else if(d.apply!=null)toggle(items[d.apply],'apply');
 else if(d.close!=null)$('sheet').close();
 else if(d.out!=null){const j=items[d.out];if(tg?.openLink){e.preventDefault();tg.openLink(j.url)}if(!selected)detail(j)}
 else if(d.index!=null||d.open!=null)detail(items[d.index??d.open])
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!selected)load()});
load()

setInterval(()=>{if(!document.hidden&&!selected)load()},300000);

$('grade').onchange=$('order').onchange=()=>{limit=20;draw()};
$('notify').onclick=()=>{
 show('<div class="row"><h2>Уведомления</h2>'+closeBtn+'</div><p class="muted">Выбери грейды для новых вакансий. Уровень определяем по названию. Для вакансий с несколькими грейдами достаточно одного совпадения.</p><div id="gradeList">'+levels.map((g,i)=>'<label><input type="checkbox" value="'+i+'" '+(alerts.includes(g)?'checked':'')+'>'+esc(g)+'</label>').join('')+'</div><button id="allGrades" class="secondary"></button><button id="saveGrades" class="primary"></button>');
 const boxes=[...$('gradeList').querySelectorAll('input')];
 const chosen=()=>boxes.filter(b=>b.checked).map(b=>levels[b.value]);
 function update(){
  $('allGrades').textContent=chosen().length===levels.length?'Снять все':'Выбрать все';
  $('saveGrades').textContent=chosen().length?'Сохранить · '+chosen().length:'Отключить уведомления'
 }
 $('gradeList').onchange=update;update();
 $('allGrades').onclick=()=>{const all=chosen().length===levels.length;boxes.forEach(b=>b.checked=!all);update()};
 $('saveGrades').onclick=async e=>{
  const button=e.currentTarget;button.disabled=true;
  try{
   const d=await call({action:'grades',value:chosen()});
   alerts=d.alerts;if(button.isConnected)$('sheet').close();
   toast(alerts.length?'Уведомления сохранены':'Уведомления отключены')
  }catch(err){button.textContent=err.message;button.disabled=false}
 }
};

function matchesFeed(job,p=profile){
 if(!p)return job.focus;
 return (!p.intern||job.intern)&&(!p.roles.length||p.roles.includes(job.role))
  &&(!p.grades.length||p.grades.some(g=>job.grades.includes(g)))
  &&(!p.languages.length||languages(job).some(l=>p.languages.includes(l)))
}
$('personal').onclick=()=>{
 const jobs=items.filter(j=>!j.old);
 const draft=profile||{roles:[],languages:[],grades:[],intern:false};
 function choices(key,title,options){
  const values=[...new Set([...options,...draft[key]])];
  return '<fieldset><legend>'+title+'</legend>'+values.map(v=>'<label><input type="checkbox" name="'+key+'" value="'+esc(v)+'" '+(draft[key].includes(v)?'checked':'')+'><span>'+esc(v)+'</span></label>').join('')+'</fieldset>'
 }
 show('<div class="row"><h2>Для тебя</h2>'+closeBtn+'</div><p class="muted">Можно выбрать несколько вариантов в каждом разделе. Пустой раздел подходит для всех вакансий. Уведомления настраиваются отдельно.</p><div id="feedOptions">'+
 choices('roles','Направления',jobs.map(j=>j.role))+
 choices('grades','Грейды',levels)+
 choices('languages','Языки программирования',jobs.flatMap(languages).sort())+
 '<label class="internOnly"><input id="internOnly" type="checkbox" '+(draft.intern?'checked':'')+'> Только стажировки</label></div>'+
 '<div id="feedFooter"><button class="primary" id="saveFeed"></button><button id="defaultFeed">Вернуть стандартную подборку</button><small id="feedError" role="alert"></small></div>');
 const values=k=>Array.from($('feedOptions').querySelectorAll('input[name="'+k+'"]:checked'),el=>el.value);
 const selection=()=>({roles:values('roles'),languages:values('languages'),grades:values('grades'),intern:$('internOnly').checked});
 const save=$('saveFeed'),restore=$('defaultFeed'),error=$('feedError');
 function preview(){
  const p=selection(),n=jobs.filter(j=>matchesFeed(j,p)).length;
  save.textContent='Сохранить · '+n;
  error.textContent=n?'':'Совпадений пока нет. Можно сохранить выбор на будущее.'
 }
 $('feedOptions').onchange=preview;preview();
 async function persist(value){
  save.disabled=restore.disabled=true;
  try{
   const d=await call({action:'feed',value});
   profile=d.profile;
   if(save.isConnected){$('sheet').close();reset()}else draw();
   toast(profile?'Подборка сохранена':'Стандартная подборка восстановлена')
  }catch(e){error.textContent=e.message;save.disabled=restore.disabled=false}
 }
 save.onclick=()=>persist(selection());
 restore.onclick=()=>persist(null)
};

// Documents stay in this WebView. Only the application flag goes to the API.
function localStore(mode,fn){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(dbName,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('applications');
  req.onerror=req.onblocked=()=>reject(new Error('Хранилище недоступно'));
  req.onsuccess=()=>{
   const db=req.result;
   try{
    const tx=db.transaction('applications',mode);
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    fn(tx.objectStore('applications'));
   }catch(e){reject(e)}finally{db.close()}
  }
 })
}
async function readMaterials(rows){
 const next=new Map();
 try{
  await localStore('readonly',store=>{
   for(const r of rows.filter(r=>r.applied)){
    const req=store.get(r.url);
    req.onsuccess=()=>{if(req.result)next.set(r.url,req.result)}
   }
  });
  docs=next;localReady=true
 }catch{localReady=false}
}
function storageNotice(){
 return localReady?'Резюме и письма доступны только на этом устройстве. При очистке данных приложения они могут удалиться.':'Локальное хранилище недоступно. Материалы сейчас нельзя прочитать или сохранить.'
}
function materialButton(j){
 return '<button class="secondary" data-material="'+j.i+'">'+(docs.has(j.url)?'Мои материалы':'Добавить резюме и письмо')+'</button>'
}
function profileCard(j){
 const m=docs.get(j.url);
 return '<article data-index="'+j.i+'"><div class="company">'+badge(j.company)+'<div>'+esc(j.company)+'<small>Отклик · '+esc(j.applied.slice(0,10).split('-').reverse().join('.'))+(j.old?' · Вне каталога':'')+'</small></div></div><h3>'+esc(j.title)+'</h3><div class="docSummary"><b>Резюме</b><span>'+esc(m?.resume||m?.file?.name||'Не указано')+'</span><b>Письмо</b><span>'+esc(m?.letter||'Не добавлено')+'</span></div>'+materialButton(j)+'<button class="jobLink" data-open="'+j.i+'">О вакансии '+icon('arrow',15)+'</button></article>'
}
function editMaterials(j){
 selected=j;
 const m=docs.get(j.url)||{};
 let file=m.file;
 show('<div class="row"><h2>Мой отклик</h2>'+closeBtn+'</div><div class="company">'+badge(j.company)+'<div>'+esc(j.company)+'<small>'+esc(j.title)+'</small></div></div><div class="docNote">'+icon('check',18)+'<span>Отклик отмечен. Материалы необязательны и не отправляются работодателю.</span></div><small class="muted">'+esc(storageNotice())+'</small>'+(localReady?
 '<label>Версия резюме<input id="cvName" maxlength="160" placeholder="Например, Python Junior · декабрь" value="'+esc(m.resume||'')+'"></label><div id="fileLine"></div><label class="filePick"><input type="file" id="cvFile" accept=".pdf,.docx,.doc,.txt"><span id="pickText"></span><small>PDF, DOCX, DOC или TXT · до 10 МБ</small></label><label>Сопроводительное письмо<textarea id="cover" rows="6" maxlength="30000" placeholder="Вставь текст отправленного письма">'+esc(m.letter||'')+'</textarea></label><div id="docError" role="alert"></div><div class="docActions"><button class="primary" id="saveDoc">Сохранить</button><button class="secondary" data-close>Закрыть</button></div>':''));
 if(!localReady)return;
 const error=$('docError'),save=$('saveDoc'),picker=$('cvFile');
 let objectUrl;
 function release(){if(objectUrl)URL.revokeObjectURL(objectUrl)}
 $('sheet').addEventListener('close',release,{once:true});
 function renderFile(){
  release();
  $('pickText').textContent=file?'Заменить файл':'Прикрепить резюме';
  $('fileLine').hidden=!file;
  if(!file)return;
  objectUrl=URL.createObjectURL(file);
  $('fileLine').innerHTML='<a download="'+esc(file.name)+'" href="'+objectUrl+'">'+esc(file.name)+' ↓</a><button aria-label="Убрать файл" id="removeFile">'+icon('x')+'</button>';
  $('removeFile').onclick=()=>{file=null;picker.value='';renderFile()}
 }
 renderFile();
 picker.onchange=()=>{
  const next=picker.files[0];if(!next)return;
  error.textContent='';
  if(!/\.(pdf|docx?|txt)$/i.test(next.name)||next.size>10*1024*1024||!next.size){
   error.textContent='Выбери непустой PDF, DOCX, DOC или TXT до 10 МБ.';picker.value='';return
  }
  file=next;renderFile()
 };
 save.onclick=async()=>{
  save.disabled=true;
  const data={resume:$('cvName').value.trim(),letter:$('cover').value.trim(),file};
  const keep=data.resume||data.letter||file;
  try{
   await localStore('readwrite',s=>keep?s.put(data,j.url):s.delete(j.url));
   if(keep)docs.set(j.url,data);else docs.delete(j.url);
   if(save.isConnected)$('sheet').close();draw();toast(keep?'Материалы сохранены в профиле':'Отклик сохранён без материалов')
  }catch{error.textContent='Не удалось сохранить. Проверь свободное место на устройстве.';save.disabled=false}
 }
}

$('stamp').onclick=()=>{
 const live=items.filter(j=>!j.old);
 const section=(name,rows)=>'<h3>'+name+'</h3><div class="statList">'+rows.map(([k,v])=>'<div><span>'+k+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>';
 const stale=metrics.stale||(live.length>0&&live.every(j=>Date.parse(j.checked)<=Date.now()-21600000));
 const catalog=stale?'<div class="muted">Последняя проверка устарела. В последнем сборе было вакансий · '+esc(metrics.lastCount??live.length)+'</div>':
 section('Каталог',[['Вакансии',live.length],['Новые за 24 часа',live.filter(recent).length],['Стажировки',live.filter(j=>j.intern).length],...Object.entries(boards).map(([k,t])=>[t,live.filter(j=>j.board===k).length]),['Компании с вакансиями',new Set(live.map(j=>j.company)).size]]);
 show('<div class="row"><h2>Статистика</h2>'+closeBtn+'</div><div class="muted">Последний сбор · '+esc(stamp)+' МСК</div>'+catalog+
 section('Мой профиль',[['Отклики',items.filter(j=>j.applied).length],['В избранном сейчас',live.filter(j=>j.saved).length],['Для тебя',live.filter(j=>matchesFeed(j)).length]])+
 (metrics.sources?'<small class="muted">Прочитано страниц · '+esc(metrics.checked)+' из '+esc(metrics.sources)+'</small>':''))
};
