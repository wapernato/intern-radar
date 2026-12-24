import html
from datetime import datetime, timedelta
import json
import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urljoin, urlsplit

CACHE = Path('.cache')

def run_browser(ids):
    if not ids:
        return
    node = shutil.which('node') or str(Path.home()/'.local/bin/node')
    try:
        subprocess.run([node,'browser.cjs',*map(str,ids)], check=True, timeout=900)
    except (OSError,subprocess.SubprocessError) as e:
        print('Ошибка запуска Chrome',e)

def snapshot(i):
    path = CACHE/f'browser-{i}.json'
    if not path.exists():
        return {},'Нет снимка Chrome'
    data = json.loads(path.read_text())
    if data.get('error'):
        return {},data['error'].replace('page.goto: net::','').split(' at https:')[0][:130]
    text = data['text']
    if (len(text)<240 or not data['url'].startswith('https://') or
        re.search(r'captcha|access denied|проверка браузера|не робот|ошибка 404|страница не найдена|доступ ограничен|проверяем ваш браузер|just a moment|подтвердите, что вы|похоже, нет соединения',data['title']+' '+text[:400],re.I)):
        return {},'Нет содержимого или страница проверки'
    if not re.search(r'ваканси|стаж[её]р|стажиров|internship|jobs|резюме|отклик|карьер|набор|обучени|специалист|developer|инженер',text,re.I):
        return {},'Нет признаков карьерной страницы'
    if urlsplit(data['url']).hostname=='job.lamoda.ru':
        names = iter(re.findall(r'([^\n]+)\nПодробнее(?:\n|$)',text))
        for link in data['links']:
            if link[0]=='Подробнее' and '/vacancies/' in link[1]:
                link[0]=next(names,'Подробнее')
    return data,''

def as_html(data):
    lines = ''.join('<p>'+html.escape(line)+'</p>' for line in data['text'].splitlines())
    return lines+''.join(f'<a href="{html.escape(url)}">{html.escape(title)}</a>'
                          for title,url in data['links'] if url.startswith('https://'))

DETAIL = re.compile(r'/(?:vacanc(?:y|ies)|jobs?|publications|positions?|openings?|search|vacansy|careers?|vacancy-list|offers?)/(?:[^/?]+/)*[^/?]*\d[\w-]*/?$',re.I)
ROLE = re.compile(r'стаж[её]р|разработчик|аналитик|менеджер|специалист|инженер|архитектор|тестировщик|программист|интерн\b|дизайнер|разработчица|администратор|руководитель|директор|консультант|маркетолог|эксперт|редактор|девопс|ученик|оператор|координатор|разработк[аи] на|developer|analyst|designer|manager|scientist|engineer|intern\b|lead\b|devops|backend|frontend|\bqa\b|\bml\b|product owner',re.I)

def extract(links,base):
    out = {}
    for text, href in links:
        url = urljoin(base,href)
        dest = urlsplit(url)
        if dest.scheme!='https' or not dest.hostname or href.startswith('#'):
            continue
        path = dest.path
        title = ' '.join(text.split())
        if dest.hostname=='job.2gis.ru' and 'Откликнуться' in text:
            prefix,_,rest=text.partition('Откликнуться')
            if prefix.strip() and rest.strip():
                title=rest.strip().splitlines()[0]+' · '+prefix.strip().splitlines()[-1]
        if len(title)<4 or len(title)>550 or title.lower() in ('подробнее','откликнуться','смотреть вакансию','все вакансии','отправить резюме'):
            continue
        if dest.hostname=='generationx5.tech' and 'стажёр' in title.lower() and dest.fragment:
            out[url]=(title,url)
            continue
        if dest.hostname=='yandex.ru' and not re.search(r'/jobs/vacancies/[^/]+-\d+/?$',path):
            continue
        if not DETAIL.search(path) and not (ROLE.search(title) and re.search('/(vacancies|vacancy|jobs|positions|openings)/[^/]+',path) and not re.search('city_|/direction|/category|/profession',path)):
            continue
        if not re.search('[a-zа-я]',title,re.I):
            continue
        key = ('hh.ru' if dest.hostname.endswith('.hh.ru') else dest.hostname)+path.rstrip('/')
        out[key] = (title[:210],url)
    return out

def retain(previous, data, stamp):
    now = datetime.strptime(stamp,'%d.%m.%Y %H:%M')
    for name,c in data.items():
        old = previous.get('companies',{}).get(name,{})
        if c['jobs'] or not old.get('jobs') or all(row[2] for row in c['sites']):
            continue
        last = old.get('last_success',previous['stamp'])
        if now-datetime.strptime(last,'%d.%m.%Y %H:%M') >= timedelta(days=1):
            continue
        c['last_success']=last
        c['jobs']={k:[t if old.get('last_success') else f'[{last} · из кэша] {t}',url]
                   for k,(t,url) in old['jobs'].items()}

def write_report(rows,jobs,stamp,sources,listings):
    data = {}
    for i,(src,(ok,status)) in enumerate(zip(sources,rows)):
        c = data.setdefault(src['company'],dict(sites=[],jobs={}))
        if src.get('note') and not ok:
            c['note']=src['note']
        c['sites'].append([src['label'],src['url'],ok,status])
        c['jobs'].update(listings.get(i,{}))
    for j in jobs.values():
        c = data.get(j['company'])
        if c and not any(u==j['url'] for _,u in c['jobs'].values()):
            c['jobs']['program:'+j['title']]=[j['title']+' · программа / стажировка',j['url']]
    if Path('catalog.json').exists():
        retain(json.loads(Path('catalog.json').read_text()),data,stamp)
    tmp_data=Path('catalog.json.tmp')
    tmp_data.write_text(json.dumps(dict(stamp=stamp,companies=data,matches=list(jobs.values())),ensure_ascii=False))
    tmp_data.replace('catalog.json')
    payload=json.dumps(dict(stamp=stamp,companies=data,matches=list(jobs.values())),ensure_ascii=False).replace('<',r'\u003c')
    template=Path(__file__).with_name('report.template.html').read_text()
    tmp=Path('report.html.tmp')
    tmp.write_text(template.replace('/*DATA*/',payload))
    tmp.replace('report.html')

def save_failure(i,error):
    (CACHE/f'browser-{i}.json').write_text(json.dumps({'error':error}))
