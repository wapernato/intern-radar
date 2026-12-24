import applications
"""Личный каталог Telegram. Только привязанный пользователь, только личный чат."""
import html
import json
import time
from pathlib import Path
from radar import telegram,save

def button(text,action):
    return {'text':text,'callback_data':action}

def view(data,action):
    companies=data['companies']
    names=sorted(companies,key=str.casefold)
    mode,_,tail=action.partition(':')
    index=page=0
    keyboard=[]
    if mode in ('apply','undo'):
        item=applications.change(tail,mode=='apply')
        text='Карточка устарела. Открой каталог заново.'
        rows=[]
        if item:
            title,url,stamp=item
            text=('✅ Отклик сохранён' if stamp else 'Отметка снята')+'\n'+html.escape(title)
            rows=applications.controls([(title,url)])
        rows.append([button('Мои отклики','a:0:0'),button('Стажировки','m:0:0')])
        return dict(text=text,parse_mode='HTML',reply_markup={'inline_keyboard':rows})
    if mode=='q':
        number,_,query=tail.partition(':')
        page=int(number)
    else:
        raw,_,number=tail.partition(':')
        index,page=int(raw or 0),int(number or 0)
    if mode=='s':
        sites=[site for entry in companies.values() for site in entry['sites']]
        count=sum(len(entry['jobs']) for entry in companies.values())
        stale=sum(len(entry['jobs']) for entry in companies.values() if entry.get('last_success'))
        body=(f"<b>Радар стажировок</b>\nПоследняя сборка каталога · {data['stamp']}\n"
              f"Прочитано страниц · {sum(bool(x[2]) for x in sites)} из {len(sites)}\n"
              f"Карточек · {count}, из них из кэша · {stale}\n"
              f"По твоим направлениям · {len(data['matches'])}\n\n"
              "Сбор раз в сутки в 10:00 по времени Mac. Новые совпадения приходят автоматически.")
        total,size=0,1
    elif mode=='h':
        body=("<b>Радар стажировок</b>\n\n/matches — ML, Data Science и AQA\n"
              "/applied — мои отклики\n/companies — вакансии по компаниям\n/status — последняя проверка\n"
              "/search — поиск по каталогу\n\nНапиши название компании или должность, например «Яндекс» или «Python».")
        total,size=0,1
    elif mode=='c':
        body='Выбери компанию · '+data['stamp']
        start=page*12
        buttons=[button(name[:21]+' · '+str(len(companies[name]['jobs'])),f'j:{i}:0')
                 for i,name in enumerate(names[start:start+12],start)]
        keyboard=[buttons[i:i+2] for i in range(0,len(buttons),2)]
        size,total=12,len(names)
    else:
        if mode=='a':
            jobs=[(date[:10]+' · '+title,url) for title,url,date in applications.history()]
            body=f'<b>Мои отклики</b> · {len(jobs)}'
            if not jobs:
                body+='\nПосле отправки заявки на сайте нажми «Я откликнулся» возле вакансии.'
        elif mode=='q':
            terms=query.casefold().replace('ё','е').split()
            jobs=[(name+' · '+title,url) for name,entry in companies.items()
                  for title,url in entry['jobs'].values()
                  if all(t in (name+' '+title).casefold().replace('ё','е') for t in terms)]
            body=f'<b>{html.escape(query)}</b> · найдено {len(jobs)}'
            if not jobs:
                body+='\nПопробуй другое название компании или должности.'
        elif mode=='m':
            body='ML, DS и AQA · '+data['stamp']
            jobs=[(j['company']+' · '+j['title'],j['url']) for j in data['matches']]
        else:
            name=names[index]
            entry=companies[name]
            jobs=[(name+' · '+title,url) for title,url in entry['jobs'].values()]
            body=f"<b>{html.escape(name)}</b> · {len(jobs)} карточек · {data['stamp']}"
            if entry.get('note'):
                body+='\n'+html.escape(entry['note'])
            elif not jobs:
                body+='\nКарточки не найдены. Проверь сайт компании.'
            for title,url,ok,_ in entry['sites']:
                keyboard.append([dict(text=('↗ ' if ok else '⚠ ')+title[:45],url=url)])
        size,total=5,len(jobs)
        visible=jobs[page*size:(page+1)*size]
        keyboard=applications.controls(visible)+keyboard
        for num,(title,url) in enumerate(visible,1):
            body+=f'\n\n{num}. <a href="{html.escape(url)}">{html.escape(title[:165])}</a>'
    def destination(n):
        return f'q:{n}:{query}' if mode=='q' else f'{mode}:{index}:{n}'
    nav=[]
    if page>0:
        nav.append(button('← Назад',destination(page-1)))
    if (page+1)*size<total:
        nav.append(button('Дальше →',destination(page+1)))
    if nav:
        keyboard.insert(0,nav)
    keyboard.append([button('Компании','c:0:0'),button('Мои стажировки','m:0:0')])
    keyboard.append([button('Мои отклики','a:0:0')])
    keyboard.append([button('Поиск и помощь','h:0:0'),button('Статус','s:0:0')])
    return dict(text=body,parse_mode='HTML',link_preview_options={'is_disabled':True},
                reply_markup={'inline_keyboard':keyboard})

def respond(cfg,u):
    cb=u.get('callback_query',{})
    msg=cb.get('message') or u.get('message',{})
    chat=msg.get('chat',{})
    if chat.get('type')!='private' or chat.get('id')!=cfg['chat']:
        return
    token=cfg['token']
    text=msg.get('text','').strip()
    cmd,_,args=text.partition(' ')
    cmd=cmd.split('@')[0].lower()
    actions={'/applied':'a','/companies':'c','/matches':'m','/status':'s','/start':'h','/help':'h','/search':'h'}
    action=cb.get('data') or actions.get(cmd,'h')+':0:0'
    if not cb and text and (not text.startswith('/') or (cmd=='/search' and args.strip())):
        query=' '.join((args if cmd=='/search' else text).split())
        if len(query.encode())>52:
            telegram(token,'sendMessage',chat_id=cfg['chat'],text='Сократи запрос до 26 русских букв или 52 латинских.')
            return
        action='q:0:'+query
    if cb:
        try:
            telegram(token,'answerCallbackQuery',callback_query_id=cb['id'])
        except ValueError:
            pass
    if not Path('catalog.json').exists():
        telegram(token,'sendMessage',chat_id=cfg['chat'],text='Идёт первая проверка. Попробуй /companies через несколько минут.')
        return
    data=json.loads(Path('catalog.json').read_text())
    payload=view(data,action)
    if cb and not action.startswith(('apply:','undo:')):
        try:
            telegram(token,'editMessageText',chat_id=cfg['chat'],message_id=msg['message_id'],**payload)
        except ValueError as exc:
            if 'message is not modified' not in str(exc):
                raise
    else:
        telegram(token,'sendMessage',chat_id=cfg['chat'],**payload)

def pairing_action(msg,pair,now):
    if msg.get('chat',{}).get('type')!='private' or now>=pair['expires']:
        return 'ignore'
    text=' '.join(msg.get('text','').strip().split())
    if not text:
        return 'ignore'
    parts=text.split(' ',1)
    if parts[0].split('@')[0].lower() in ('/start','/pair'):
        text=parts[1] if len(parts)>1 else ''
    if text==pair['code'] or (text and text==pair.get('pin') and now<pair.get('pin_until',0)):
        return 'accept'
    return 'hint'

def pair():
    path=Path('pair.json')
    if not path.exists():
        return
    pair=json.loads(path.read_text())
    cursor=0
    hints={}
    while time.time()<pair['expires']:
        try:
            updates=telegram(pair['token'],'getUpdates',offset=cursor,timeout=15,allowed_updates=['message','callback_query'])
            save('heartbeat.json',{'time':int(time.time()),'connected':False,'waiting':True})
            for update in updates:
                cursor=update['update_id']+1
                msg=update.get('message',{})
                action=pairing_action(msg,pair,time.time())
                if action=='hint':
                    chat=msg['chat']['id']
                    if time.time()-hints.get(chat,0)>10:
                        hints[chat]=time.time()
                        telegram(pair['token'],'sendMessage',chat_id=chat,
                                 text='Бот на связи. Чат ещё не подключён. Отправь код привязки из чата с помощником или открой на Mac «Привязать чат.command». Не отправляй код входа в Telegram или токен бота.')
                if action!='accept':
                    continue
                cfg=dict(token=pair['token'],chat=msg['chat']['id'])
                save('telegram.json',cfg)
                save('heartbeat.json',{'time':int(time.time()),'connected':True})
                save('offset.json',update['update_id']+1)
                path.unlink()
                telegram(cfg['token'],'sendMessage',chat_id=cfg['chat'],
                         text='Радар подключён ✓\n/companies — компании и вакансии\n/matches — мои стажировки')
                respond(cfg,{'message':{'chat':msg['chat'],'text':'/matches'}})
                return
            time.sleep(1)
        except (OSError,ValueError):
            if not path.exists():
                return
            time.sleep(15)
    print('Срок ссылки истёк. Запусти Привязать чат.command',flush=True)

def listen():
    pair()
    while not Path('telegram.json').exists():
        time.sleep(60)
    cfg=json.loads(Path('telegram.json').read_text())
    commands=[dict(command=k,description=v) for k,v in [
        ('matches','Мои стажировки'),('applied','Мои отклики'),('companies','Вакансии по компаниям'),
        ('search','Поиск по каталогу'),('status','Последняя проверка'),('help','Помощь')]]
    try:
        telegram(cfg['token'],'setMyCommands',commands=commands,scope=dict(type='chat',chat_id=cfg['chat']))
    except ValueError:
        print('Не удалось зарегистрировать команды',flush=True)
    offset=int(Path('offset.json').read_text()) if Path('offset.json').exists() else 0
    while True:
        try:
            updates=telegram(cfg['token'],'getUpdates',offset=offset,timeout=15,allowed_updates=['message','callback_query'])
            save('heartbeat.json',{'time':int(time.time()),'connected':True})
            for u in updates:
                try:
                    respond(cfg,u)
                except (ValueError,KeyError,IndexError) as exc:
                    print('Ошибка команды',type(exc).__name__,flush=True)
                offset=u['update_id']+1
                save('offset.json',offset)
        except (OSError,ValueError):
            time.sleep(15)

if __name__=='__main__':
    listen()
