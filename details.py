"""Read only public detail pages belonging to catalog sites."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,re,time,subprocess
from urllib.parse import urlsplit
from radar import Page,SOURCES

HOSTS=set('hirehi.ru career.avito.com career.ostrovok.ru careers.croc.ru careers.kaspersky.ru cloud.ru generationx5.tech hh.ru ibs.ru internship.vk.company job.2gis.ru job.beeline.ru job.goldapple.ru job.lamoda.ru job.megafon.ru job.mts.ru join.lesta.team magnit.tech rabota.sber.ru www.aviasales.ru www.dns-tech.ru x5.tech yandex.ru'.split())
heading=re.compile(r'^(?:требования(?: к (?:кандидат[ау]|соискателю|опыту|специалисту))?|(?:мы |кого мы |кого )?(?:жд[её]м|ожидаем|ищем)(?: от (?:вас|тебя))?.{0,55}|(?:что |нам |для нас |что для нас |какие навыки )?(?:важно|нужно|необходимо|потребуется|понадобится|пригодится).{0,45}|у (?:вас|тебя) есть|ты нам подходишь.{0,30}|мы рассчитываем.{0,35}|наш кандидат|ваш опыт|requirements|qualifications)[:：? .]*$',re.I)
stop=re.compile(r'^(?:будет (?:плюсом|преимуществом)|преимуществом|условия|плюсом|задачи|откликнуться|мы предлагаем|что мы предлагаем|что предлагаем|что (?:тебя|вас) жд[её]т|почему |мы да[её]м|предлагаем|что предстоит|узнать больше|мы гарантируем|ключевые навыки|чем предстоит|о команде|контакты|дополнительно|как проходит|бонусы|твои задачи|мы жд[её]м тебя в|похожие вакансии|оставить заявку|политика |что вы получите|взамен|со своей стороны)',re.I)
closed=re.compile('вакансия (?:в архиве|закрыта|неактуальна|больше не доступна|снята с публикации)|вакансия уже закрыта|объявление в архиве|набор закрыт|при[её]м заявок заверш[её]н',re.I)

from datetime import datetime,timezone,timedelta
MSK=timezone(timedelta(hours=3))
tech=re.compile(r'разработчик|разработки (?:по\b|приложений|сервисов)|мобильной разработки|сетев\w+ администратор|администратор инфраструктуры|технической поддержки|инженер (?:по безопасности приложений|эксплуатации|[^•]{0,60}инфраструктур)|security (?:researcher|analyst|architect)|systems? engineer|\b(?:sysops|appsec|devsecops|pentester|rust|ruby|scala|swift|react|typescript|golang|go developer|embedded)\b|[cс](?:\+\+|#)\s*(?:engineer|developer)|программист|тестиров|автотест|автоматизаци[ияи] тест|машинн\w* обуч|информационн\w* безопасност|кибербезопас|системн\w+ администратор|(?:системн|продуктов|бизнес|веб|дата)\w*[- ]аналитик|аналитик данных|инженер (?:данных|по данным|по автоматизации|по информационной|по тестированию|технич|инфраструктур)|сетевой инженер|архитектор (?:по|решений|систем)|баз данных|нейросет|дата-сай|компьютерно\w+ зрени|фронтенд|бэкенд|бекенд|\b(?:devops|sre|dba|ml|nlp|llm|rl|ds|qa|aqa|sdet|backend|frontend|fullstack|python|golang|java|kotlin|javascript|php|sql|ios|android|linux|kubernetes|developer|programmer|ux|ui|1с|1c)\b|(?:software|platform|network|security|support|data|test) engineer|data scien|data analy|machine learning|computer vision|product analyst|системный архитектор|инженер сопровождения',re.I)
def is_it(title):
    return bool(tech.search(title) and not re.search(r'продаж|маркетолог|рекрутер|по подбору|менеджер по работе|тестированию запчастей|sales manager|account manager|копирайтер|юрист|бухгалтер',title,re.I))

def status(raw,lines):
    text=' '.join(lines).lower().replace('ё','е')
    if closed.search(text) or re.search(r'вакансия (?:находится в архиве|больше недоступна|не найдена)|откликнуться (?:уже )?нельзя|прием (?:заявок|откликов) (?:закрыт|окончен|завершен)|job (?:is )?(?:closed|expired|no longer available)|position has been filled|страница не найдена|введите код с картинки|проверка браузера',text):return {}
    if not re.search(r'откликнуться|отправить (?:свое )?резюме|подать заявку|оставить (?:заявку|отклик)|отправить отклик|apply (?:now|for|to)|заполнить анкету',text):return {}
    now=datetime.now(MSK)
    result={'checked':now.isoformat(timespec='minutes')}
    for field,key in [('datePosted|publicationDate','published'),('validThrough','deadline')]:
        match=re.search(r'"(?:'+field+r')"\s*:\s*"([0-9T:Z.+-]+)"',raw)
        if not match:continue
        try:
            val=re.sub(r'\.\d+(?=[+-]|Z|$)','',match[1])
            dt=datetime.fromisoformat(val.replace('Z','+00:00'))
            if not dt.tzinfo:dt=dt.replace(tzinfo=MSK)
            if key=='deadline' and len(val)==10:dt+=timedelta(days=1)
            if key=='deadline' and dt<=now or key=='published' and dt.date()>now.date():return {}
            result[key]=dt.isoformat(timespec='seconds')
        except ValueError:continue
    months='января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split()
    for key,label in [('published',r'опубликован[ао]?|дата публикации'),('deadline',r'откликнуться до|при[её]м заявок до|заявки принимаются до|дедлайн|вакансия актуальна до')]:
        m=re.search(r'(?:'+label+r')[: ]+(\d{1,2})[. ](\w+)[. ](20\d\d)\b',text)
        if not m:continue
        try:
            month=int(m[2]) if m[2].isdigit() else months.index(m[2])+1
            date=datetime(int(m[3]),month,int(m[1]),tzinfo=MSK)
        except ValueError:continue
        if key=='deadline':
            date+=timedelta(days=1)
            if date<=now:return {}
        elif date>now:return {}
        if key not in result or (key=='deadline' and date<datetime.fromisoformat(result[key])):
            result[key]=date.isoformat()
    return result

def parse_detail(raw,url):
    p=urlsplit(url)
    if p.hostname=='generationx5.tech':
        marker='data-tooltip-hook="#'+p.fragment+'"'
        if not p.fragment or marker not in raw:return {}
        raw=raw.split(marker,1)[1].split('data-tooltip-hook=',1)[0].split('<!-- /allrecords -->')[0]
    lines=Page(raw).lines
    if p.hostname=='hirehi.ru':
        if not lines or 'HireHi' not in lines[0] or 'грейд' not in lines or 'Отклик' not in lines:return {}
        start=lines.index('грейд')
        lines=lines[start:start+65]
        if 'Отклик' not in lines[:35] or any('архив' in t.lower() for t in lines[:20]):return {}
        lines.append('Откликнуться')
    out=status(raw,lines)
    if not out or p.hostname=='www.aviasales.ru':return out
    for i,line in enumerate(lines):
        if not heading.fullmatch(line.strip(' •–-')):continue
        req=[]
        for x in lines[i+1:i+14]:
            if stop.search(x) or re.match('^.{2,48}:$',x) and req:break
            x=x.strip(' •–-;')
            if len(x)<3:continue
            if len(x)>550 or 'cookie' in x.lower():break
            req.append(x)
            if len(req)>=7 or sum(map(len,req))>650:break
        if req:
            out['requirements']=req
            break
    if p.hostname in ('hh.ru','job.megafon.ru') and 'Ключевые навыки' in lines:
        skills=[]
        for item in lines[lines.index('Ключевые навыки')+1:][:10]:
            if len(item)>45 or re.search('какие задачи|контакт|задайте|где предстоит|отклик|ваканс|спросите|показать|языками|адрес|условия',item,re.I):break
            skills.append(item)
        if skills:out['skills']=skills
    return out

def enrich(data):
    linked={}
    for i,source in enumerate(SOURCES):
        if source.get('aggregator')!='linkedin':continue
        f=Path('.cache/browser-'+str(i)+'.json')
        if not f.exists() or time.time()-f.stat().st_mtime>900:continue
        for j in json.loads(f.read_text()).get('listings',[]):
            if not any(re.match(r'^(apply|подать заявку|откликнуться)\b',a,re.I) for a in j['actions']):continue
            if re.search('no longer accepting|приём заявок прекращён|больше не принима',j['text'],re.I):continue
            d=status(json.dumps({k:j.get(k) for k in ('datePosted','validThrough')}),[j['text'],'Apply now'])
            if d:linked[j['url']]=d
    employers={}
    for key in ('HireHi','LinkedIn'):
        if key not in data['companies']:continue
        for url,(full,_) in data['companies'][key]['jobs'].items():
            company,_,title=full.partition(' · ')
            if not title or not is_it(title):continue
            if key=='LinkedIn' and url not in linked:continue
            employers[url]=(company,title)
        data['companies'][key]['jobs']={}
    for url,(company,title) in employers.items():
        data['companies'].setdefault(company,dict(sites=[],jobs={}))['jobs'][url]=[title,url]
    groups=defaultdict(lambda:defaultdict(list))
    titles={j["url"]:j["title"] for j in data["matches"]}
    for c in data['companies'].values():
        if c.get('last_success'):continue
        for title,url in c['jobs'].values():
            if not is_it(titles.get(url,title)):continue
            p=urlsplit(url)
            if p.netloc not in HOSTS or p.scheme!='https':continue
            groups[p.hostname][url.split('#')[0]].append(url)
    deadline=time.monotonic()+175
    def visit(group):
        result={}
        for base,urls in group.items():
            if time.monotonic()>deadline:break
            r=subprocess.run(['/usr/bin/curl','-fsSL','--max-redirs','3','--compressed','--proto','=https','--max-time','9','--max-filesize','5000000',base],capture_output=True)
            if r.returncode==0:
                raw=r.stdout.decode(errors='replace')
                for url in urls:
                    d=parse_detail(raw,url)
                    if d:result[url]=d
            time.sleep(.45)
        return result
    meta={u:d for u,d in linked.items() if u in employers}
    with ThreadPoolExecutor(7) as pool:
        for part in pool.map(visit,sorted(groups.values(),key=len,reverse=True)):meta.update(part)
    for c in data['companies'].values():
        c['jobs']={k:j for k,j in c['jobs'].items() if j[1] in meta}
    data['companies']={name:c for name,c in data['companies'].items() if c['sites'] or c['jobs']}
    data['matches']=[j for j in data['matches'] if j['url'] in meta]
    data['details']=meta
    data['verified']=True
    data['stamp']=datetime.now(MSK).strftime('%d.%m.%Y %H:%M')
    print('Verified IT',len(meta))
    return data

if __name__=='__main__':
    import sys
    f=Path(sys.argv[1] if len(sys.argv)>1 else 'catalog.json')
    f.write_text(json.dumps(enrich(json.loads(f.read_text())),ensure_ascii=False))
