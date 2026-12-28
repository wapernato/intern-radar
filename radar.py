import catalog
import concurrent.futures, datetime, fcntl, getpass, html, json, os, re, secrets, subprocess, sys
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
os.umask(0o077)
SOURCES = json.loads(Path('sources.json').read_text())
CACHE = Path('.cache')
CACHE.mkdir(exist_ok=True)

def save(file, obj):
    tmp = Path(file + '.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2))
    tmp.replace(file)

def fetch(i):
    url = SOURCES[i]['url']
    r = subprocess.run(['/usr/bin/curl','-fsSL','--compressed','--proto','=https',
        '--max-redirs','5','--max-time','20','--max-filesize','25000000','-w','%{url_effective}',
        '-o',str(CACHE/f'{i}.tmp'),url],capture_output=True)
    if r.returncode:
        raise ValueError(r.stderr.decode(errors='replace')[:140])
    (CACHE/f'{i}.tmp').replace(CACHE/str(i))
    (CACHE/f'{i}.url').write_bytes(r.stdout)

class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.lines, self.links = [], []
        self.skip = self.link = None
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        if self.skip:
            return
        if tag in ('style','script','svg','template','noscript'):
            self.skip = tag
        if tag == 'a':
            self.link = dict(attrs).get('href')
            self.start = len(self.lines)

    def handle_data(self, data):
        line = ' '.join(data.split())
        if not self.skip and line and len(line)<2000:
            self.lines.append(line)

    def handle_endtag(self, tag):
        if tag == self.skip:
            self.skip = None
        if tag == 'a' and self.link:
            self.links.append((self.start, ' '.join(self.lines[self.start:]), self.link))
            self.link = None

def cards(obj):
    if isinstance(obj, dict):
        if 'cardsMap' in obj:
            yield obj['cardsMap']
        for v in obj.values():
            yield from cards(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from cards(v)

focus = re.compile(r'\b(?:aqa|sdet|ml|ds|nlp|llm|rl|cv|dl)\b|data scien|machine learning|машинн\w* обуч|автоматиз\w* тест|тест\w* автомат|qa automation|computer vision|компьютерно\w+ зрени',re.I)
intern = re.compile(r'\b(?:стаж[её]р\w*|стажировк\w*|interns?(?:hip)?s?)\b',re.I)
def parse(i, source, base):
    origin = SOURCES[i]['url']
    found = {}
    def add(title, link, note):
        link = urljoin(base,link)
        if urlsplit(link).scheme != 'https' or not urlsplit(link).hostname:
            return
        key = origin+'|'+title.casefold()+'|'+link.split('?')[0]
        found[key] = dict(company=SOURCES[i]['company'],title=title,url=link,note=note)
    if origin == 'https://student.sber.ru/internship':
        data = re.search(r'id="__NEXT_DATA__"[^>]*>(.*?)</script>',source,re.S)
        if not data:
            raise ValueError('Нет данных Сбера')
        groups = next(cards(json.loads(data[1])),{}).get('moscow',{})
        if not groups.get('ds'):
            raise ValueError('Нет карточек Москвы')
        for group, items in groups.items():
            for item in items:
                title = item['popupTitle'].strip()
                body = item['popupMdxSource']['renderedOutput']
                if focus.search(title) or group=='ds':
                    for _,txt,url in Page(body).links:
                        if 'заявк' in txt.lower():
                            add(title,url,'Москва · ссылка на заявку в карточке')
        return found,'Карточки Москвы'
    page = Page(source)
    lines = page.lines
    if len(' '.join(lines))<300 or re.search('captcha|проверка браузера|вы не робот|access denied',' '.join(lines[:6]),re.I):
        raise ValueError('Нет доступного текста или защита сайта')
    if origin == 'https://yandex.ru/yaintern/':
        count = 0
        for n,line in enumerate(lines[:-1]):
            if line not in ('Набор открыт','Набор закрыт'):
                continue
            count += 1
            title = lines[n+1]
            if line=='Набор открыт' and focus.search(title):
                for pos,txt,url in page.links:
                    if n<pos<=n+6 and txt=='Подать заявку' and url.startswith(('https://forms.yandex.ru/','https://yandex.ru/jobs/')):
                        add(title,url,'Набор открыт · уточни город в форме')
                        break
                else:
                    raise ValueError('Не найдена форма Яндекса')
        if not count:
            raise ValueError('Не найдены статусы набора')
        return found,'Статусы программ'
    for _,title,url in page.links:
        if len(title)>190 or not focus.search(title) or not intern.search(title):
            continue
        if re.search(r'\b(senior|middle|ведущий|старший)\b',title,re.I):
            continue
        if not url.startswith(('#','javascript:')):
            add(title,url,'Ссылка на сайте · уточни город и сроки')
    for n,line in enumerate(lines):
        if len(line)>110 or not focus.search(line):
            continue
        if intern.match(line) and not any(line in t for _,t,_ in page.links):
            add(line,origin,'Упоминание на странице · проверь набор и город')
        elif any(re.fullmatch('набор открыт|открыт набор|при[её]м заявок открыт',x,re.I)
                 for x in lines[max(0,n-1):n]+lines[n+1:n+2]):
            add(line,origin,'Рядом есть пометка об открытом наборе · проверь условия')
    return found,'Поиск по тексту и ссылкам'

def inspect(i, offline):
    try:
        if not offline:
            fetch(i)
        raw = (CACHE/str(i)).read_bytes()
        base = (CACHE/f'{i}.url').read_text()
        return parse(i,raw.decode('utf-8','replace'),base)
    except FileNotFoundError:
        return None,'Нет сохранённой страницы'
    except Exception as e:
        return None,str(e).splitlines()[0][:130] if str(e) else type(e).__name__

def telegram(token,method,**payload):
    if not re.fullmatch(r'\d+:[a-zA-Z0-9_-]+',token):
        raise ValueError('Неверный формат токена')
    config = f'url = "https://api.telegram.org/bot{token}/{method}"'
    result = subprocess.run(['/usr/bin/curl','-s','--max-time','25','-K','-',
        '-H','Content-Type: application/json','--data',json.dumps(payload)],
        input=config,text=True,capture_output=True)
    if result.returncode:
        raise ValueError('Telegram недоступен, проверь соединение')
    reply = json.loads(result.stdout)
    if not reply['ok']:
        raise ValueError(reply.get('description','Ошибка Telegram'))
    return reply['result']

def setup():
    token = getpass.getpass('Токен нового бота от @BotFather (ввод скрыт) → ').strip()
    username = telegram(token,'getMe')['username']
    code = secrets.token_hex(8)
    link = f'https://t.me/{username}?start={code}'
    print('Открой',link,'и нажми Start в личном чате.')
    subprocess.run(['/usr/bin/open',link])
    input('После этого нажми Enter здесь ')
    for update in reversed(telegram(token,'getUpdates',offset=-10)):
        msg = update.get('message',{})
        if msg.get('text')=='/start '+code and msg['chat']['type']=='private':
            chat = msg['chat']['id']
            telegram(token,'sendMessage',chat_id=chat,text='Радар стажировок подключён ✓')
            save('telegram.json',dict(token=token,chat=chat))
            save('offset.json',update['update_id']+1)
            Path('pair.json').unlink(missing_ok=True)
            return
    raise ValueError('Нет команды Start с кодом. Повтори настройку с новым ботом.')

def hh_cards(page, kind):
    header = ' '.join(page.lines[:42])
    if not page.lines or 'captcha' in header.lower() or 'вы не робот' in header.lower():
        raise ValueError('Не удалось проверить hh.ru')
    if kind is True:
        if 'Работа в компании' not in page.lines[0]:
            raise ValueError('Нет страницы работодателя')
    else:
        if ('Россия' if kind=='ru' else 'Москва') not in page.lines[:25]:
            raise ValueError('Фильтр города не применился')
        if 'ничего не найдено' in header.lower():
            return {}
        if not re.search(r'Найден[аоы]? [0-9 ]+ ваканс',header):
            raise ValueError('Не удалось подтвердить результаты поиска')
    links={}
    for pos,title,link in page.links:
        if 'Вакансии по похожим запросам' in page.lines[:pos]:
            break
        match=re.fullmatch(r'https://(?:[a-z0-9-]+[.])*hh[.]ru/vacancy/(\d+)(?:[?#].*)?',link)
        if not match or not title or (kind=='intern' and not intern.search(title)):
            continue
        key='hh.ru/vacancy/'+match[1]
        links.setdefault(key,(title[:200],'https://'+key))
    return links

def t1_habr(page):
    if not any('Вакансии компании «Т1 Интеграция»' in t for t in page.lines):
        raise ValueError('Не найдена страница Т1 Интеграции')
    if 'Нет вакансий' in page.lines:
        return {}
    cards={}
    for _,title,href in page.links:
        url=urljoin('https://career.habr.com',href).split('?')[0]
        if title and re.fullmatch(r'https://career[.]habr[.]com/vacancies/[0-9]+',url):
            cards.setdefault(url,(title,url))
    if not cards:
        raise ValueError('Не удалось прочитать список Т1 Интеграции')
    return cards

def backup_result(i,offline):
    try:
        if not offline:
            fetch(i)
        page=Page((CACHE/str(i)).read_text())
        if SOURCES[i]['backup']=='hirehi':
            links={}
            for pos,_,path in page.links:
                if not re.fullmatch(r'/(development|qa|analytics|devops|security|data-science|design)/[\w-]+-\d+',path):continue
                fields=page.lines[pos:pos+6]
                if len(fields)<5 or fields[0].lower() in ('яндекс','yandex'):continue
                company,title=fields[0],fields[2]
                if len(company)>100 or len(title)>220:continue
                if fields[4].lower()=='intern':title='Стажёр · '+title
                url='https://hirehi.ru'+path
                links[url]=(company+' · '+title,url)
            return ({ } if links else None,'HireHi · '+str(len(links))),links
        if SOURCES[i]['backup']=='habr-t1':
            links=t1_habr(page)
            items={u:dict(company='T1',title=t,url=u,note='Т1 Интеграция · Хабр Карьера')
                   for t,u in links.values() if intern.search(t) and focus.search(t)}
            return (items,'Т1 Интеграция · открытых вакансий '+str(len(links))),links
        links=hh_cards(page,SOURCES[i]['backup'])
        items={}
        for title,url in links.values():
            if SOURCES[i]['backup']=='intern' and intern.search(title) and focus.search(title):
                items[url]=dict(company=SOURCES[i]['company'],title=title,url=url,note='Стажировка · hh.ru')
        return (items,'hh.ru · карточек '+str(len(links))),links
    except (OSError,ValueError) as e:
        return (None,str(e)[:100]),{}

def collect(offline):
    ids = [i for i,s in enumerate(SOURCES) if not s.get("backup")]
    browser_ids = [i for i in ids if SOURCES[i]['url'] not in (
        'https://yandex.ru/yaintern/', 'https://student.sber.ru/internship')]
    if not offline:
        for i in browser_ids:
            catalog.save_failure(i,'Chrome не завершил проверку')
        catalog.run_browser(browser_ids)
    listings, results = {}, {}
    fallback = []
    errors = {}
    for i in ids:
        if i not in browser_ids:
            fallback.append(i)
            continue
        data,error = catalog.snapshot(i)
        if SOURCES[i].get('aggregator')=='linkedin':
            cards=data.get('listings',[])
            listings[i]={j['url']:(j['company']+' · '+j['title'],j['url']) for j in cards if j.get('company') and j.get('title') and j['company'].lower() not in ('яндекс','yandex')}
            results[i]=({} if listings[i] else None,'LinkedIn · '+str(len(listings[i])))
            continue
        if data:
            try:
                items,_ = parse(i,catalog.as_html(data),data['url'])
                listings[i] = catalog.extract(data['links'],data['url'])
                status='Chrome · ссылок на вакансии '+str(len(listings[i]))
                if SOURCES[i]['url']=='https://career.raiffeisen.ru/start' and 'Оплачиваем стажировку' in data['text']:
                    listings[i]['raif-program']=('Оплачиваемая стажировка для студентов и выпускников · проверь набор',SOURCES[i]['url'])
                    status='Программа стажировки · сроки набора уточняй у банка'
                if 'access current admissions' in data['text']:
                    status='Для просмотра наборов требуется вход в JetBrains'
                results[i] = items,status
                continue
            except ValueError as exc:
                error = str(exc)
        errors[i] = error
        fallback.append(i)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for i,(items,status) in zip(fallback,pool.map(lambda i:inspect(i,offline),fallback)):
            if items is not None and (CACHE/str(i)).exists():
                page = Page((CACHE/str(i)).read_text(errors='replace'))
                base = (CACHE/f'{i}.url').read_text()
                listings[i] = catalog.extract([(t,u) for _,t,u in page.links],base)
                status = 'HTML · '+status
            if items is None and i in errors:
                status = 'Chrome · '+errors[i]+' / HTML · '+status
            results[i] = items,status
    for i,source in enumerate(SOURCES):
        if source.get('backup'):
            if not offline:
                import time
                time.sleep(1.2)
            results[i],listings[i]=backup_result(i,offline)
    return [results[i] for i in range(len(SOURCES))],listings

def scan(offline=False):
    state = json.loads(Path('state.json').read_text()) if Path('state.json').exists() else {}
    active = state.setdefault('active',{})
    pending = state.setdefault('pending',{})
    jobs,rows = {},[]
    results,listings = collect(offline)
    for s,(items,status) in zip(SOURCES,results):
        rows.append((items is not None,status))
        if items is None:
            continue
        url = s['url']
        for key in active.get(url,[]):
            if key not in items:
                pending.pop(key,None)
        for key,item in items.items():
            if key not in active.get(url,[]):
                pending[key] = item
        active[url] = list(items)
        jobs.update(items)
    # Одно объявление может встретиться и в программе, и в поиске.
    seen = set()
    for key,item in list(jobs.items()):
        identity = (item['company'],item['url']) if '/search/stazher-' in item['url'] else key
        if identity in seen:
            jobs.pop(key)
            pending.pop(key,None)
        seen.add(identity)
    stamp = datetime.datetime.now().strftime('%d.%m.%Y %H:%M')
    catalog.write_report(rows,jobs,stamp,SOURCES,listings)
    save('state.json',state)
    ok = sum(x for x,_ in rows)
    print(stamp, 'Разобрано',ok,'из',len(rows),'Совпадений',len(jobs),'В очереди',len(pending))
    if offline or not Path('telegram.json').exists():
        return
    cfg = json.loads(Path('telegram.json').read_text())
    def send(text,**extra):
        telegram(cfg['token'],'sendMessage',chat_id=cfg['chat'],text=text,
                 parse_mode='HTML',link_preview_options={'is_disabled':True},**extra)
    if not ok and not state.get('down'):
        send('Не удалось проверить ни один сайт. Посмотри report.html.')
    state['down'] = not ok
    save('state.json',state)
    batch,keys = '',[]
    def flush():
        if keys:
            import applications
            rows=applications.controls([(pending[k]['company']+' · '+pending[k]['title'],pending[k]['url']) for k in keys])
            send('🔎 <b>Стажировки · новые совпадения</b>'+batch+f'\n\nРазобрано страниц {ok}/{len(results)}',reply_markup={'inline_keyboard':rows})
            for k in keys:
                del pending[k]
            save('state.json',state)
    for k,j in list(pending.items()):
        if k not in jobs:
            continue
        name,title,note,link = [html.escape(j[field]) for field in ('company','title','note','url')]
        if len(link)>1500:
            link = html.escape(k.split('|')[0])
        entry = f'\n\n<b>{name}</b> · <a href="{link}">{title}</a>\n{note}'
        if len(batch+entry)>3350 or len(keys)>=5:
            flush()
            batch,keys = '',[]
        batch+=entry.replace(chr(10)*2,chr(10)*2+str(len(keys)+1)+". ",1)
        keys.append(k)
    flush()

if __name__=='__main__':
    with open('.lock','w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if '--setup' in sys.argv:
            setup()
        else:
            scan('--offline' in sys.argv)
