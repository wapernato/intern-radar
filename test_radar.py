import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import radar

class Tests(unittest.TestCase):
    def test_links(self):
        src = 'текст '*55 + '<a href="/job">Стажёр <b>ML</b></a><a href="/2">Senior ML</a>'
        items,_ = radar.parse(12,src,'https://example.org')
        self.assertEqual([x['url'] for x in items.values()],['https://example.org/job'])

    @patch.object(radar,'SOURCES',[dict(company='Яндекс',url='https://yandex.ru/yaintern/')])
    def test_yandex(self):
        src = 'текст '*55+'<p>Набор открыт</p><p>ML</p><a href="https://forms.yandex.ru/1">Подать заявку</a>'
        self.assertEqual(len(radar.parse(0,src,'https://yandex.ru')[0]),1)
        self.assertFalse(radar.parse(0,src.replace('открыт','закрыт'),'https://yandex.ru')[0])

    def test_queue(self):
        data = {'key':dict(company='X',title='ML',note='Москва',url='https://example.org')}
        with tempfile.TemporaryDirectory() as tmp, patch.object(radar,'SOURCES',radar.SOURCES[:1]), patch.object(radar,'collect') as check, patch.object(radar,'telegram') as send:
            os.chdir(tmp)
            try:
                radar.save('telegram.json',dict(token='x',chat=1))
                check.return_value = [(data,'ok')],{}
                send.side_effect=ValueError
                with self.assertRaises(ValueError):
                    radar.scan()
                self.assertIn('key',json.loads(Path('state.json').read_text())['pending'])
                send.side_effect=None
                radar.scan()
                radar.scan()
                self.assertEqual(send.call_count,2)
                check.return_value=[(None,'error')],{}
                radar.scan()
                check.return_value=[(data,'ok')],{}
                radar.scan()
                self.assertEqual(send.call_count,3)
                check.return_value=[({},'closed')],{}
                radar.scan()
                check.return_value=[(data,'ok')],{}
                radar.scan()
                self.assertEqual(send.call_count,4)
            finally:
                os.chdir(radar.ROOT)

class CatalogTests(unittest.TestCase):
    def test_details(self):
        import catalog
        links=[('ML-специалисты','/jobs/interview/ml'),('Стажёр ML','/jobs/vacancies/ml-892'),
               ('Инженер','http://example.org/vacancy/23'),('Стажёр ML','/jobs/vacancies/ml-892?ref=x')]
        self.assertEqual(len(catalog.extract(links,'https://yandex.ru')),1)

    def test_menu(self):
        from bot import view,respond
        entry={'jobs':{str(i):['Работа <тест>',f'https://example.org/{i}'] for i in range(7)},'sites':[]}
        data={'companies':{'А':entry},'stamp':'сегодня','matches':[]}
        self.assertEqual(view(data,'j:0:1')['text'].count('&lt;тест&gt;'),2)
        with patch('bot.telegram') as call:
            respond({'chat':42},{'message':{'chat':{'type':'private','id':43}}})
            call.assert_not_called()

    def test_block_page(self):
        import catalog
        with tempfile.TemporaryDirectory() as tmp, patch.object(catalog,'CACHE',Path(tmp)):
            f=Path(tmp)/'browser-1.json'
            f.write_text(json.dumps(dict(url='https://example.org',title='Access denied',text='вакансии '*100)))
            self.assertFalse(catalog.snapshot(1)[0])

class BackupTests(unittest.TestCase):
    def test_similar_vacancies(self):
        page=radar.Page('<p>Москва</p><p>По запросу ничего не найдено</p><a href="https://hh.ru/vacancy/1">Стажёр ML</a>')
        self.assertEqual(radar.hh_cards(page,'intern'),{})

    def test_employer_results(self):
        page=radar.Page('<p>Москва</p><p>Найдена 1 вакансия</p><a href="https://hh.ru/vacancy/1?a=b">Стажёр ML</a><p>Вакансии по похожим запросам</p><a href="https://hh.ru/vacancy/2">Стажёр QA</a>')
        self.assertEqual(list(radar.hh_cards(page,'intern')),['hh.ru/vacancy/1'])

class Retention(unittest.TestCase):
    def test_expiry(self):
        import catalog
        previous={'stamp':'23.12.2026 10:00','companies':{'X':{'jobs':{'1':['A','https://example.org']}}}}
        def empty(ok):
            return {'X':{'jobs':{},'sites':[['X','url',ok,'']]}}
        d=empty(False)
        catalog.retain(previous,d,'23.12.2026 11:00')
        self.assertIn('из кэша',d['X']['jobs']['1'][0])
        for ok,stamp in [(True,'23.12.2026 11:00'),(False,'24.12.2026 10:01')]:
            new=empty(ok)
            catalog.retain({'stamp':'23.12.2026 11:00','companies':d},new,stamp)
            self.assertFalse(new['X']['jobs'])

class T1Tests(unittest.TestCase):
    def test_t1(self):
        from radar import t1_habr,Page
        head='<h1>Вакансии компании «Т1 Интеграция»</h1>'
        link='<a href="/vacancies/123">Стажёр ML</a>'
        self.assertFalse(t1_habr(Page(head+'<p>Нет вакансий</p>'+link)))
        self.assertEqual(len(t1_habr(Page(head+link))),1)
        with self.assertRaises(ValueError):
            t1_habr(Page(link))

class BotTests(unittest.TestCase):
    def setUp(self):
        self.data={'companies':{'Яндекс':{'sites':[['Сайт','https://ya.ru',True,'ok']],
            'jobs':{str(i):['Стажёр Python','https://ya.ru/'+str(i)] for i in range(8)}}},
            'matches':[], 'stamp':'сегодня'}

    def test_search_pages(self):
        from bot import view
        msg=view(self.data,'q:0:яндекс стажер')
        self.assertIn('найдено 8',msg['text'])
        nav=msg['reply_markup']['inline_keyboard'][0][0]['callback_data']
        self.assertEqual(view(self.data,nav)['text'].count('<a href='),3)
        self.assertIn('&lt;',view(self.data,'q:0:<')['text'])

    def test_status(self):
        from bot import view
        self.assertIn('1 из 1',view(self.data,'s:0:0')['text'])

    def test_commands(self):
        from bot import respond
        with patch('bot.telegram') as api, patch('bot.Path.exists',return_value=True), patch('bot.Path.read_text',return_value=json.dumps(self.data)):
            for cmd in ['/search Python','python','/status','/help','/matches','/companies']:
                respond(dict(chat=42,token='x'),dict(message=dict(chat=dict(type='private',id=42),text=cmd)))
                self.assertEqual(api.call_args.args[1],'sendMessage')
                self.assertEqual(api.call_args.kwargs['chat_id'],42)
            self.assertEqual(api.call_count,6)

class PairTests(unittest.TestCase):
    def test_pairing(self):
        from bot import pairing_action
        cfg=dict(code='abc123',pin='12345678',pin_until=50,expires=100)
        def check(text,t=1,kind='private'):
            return pairing_action(dict(text=text,chat=dict(type=kind)),cfg,t)
        self.assertEqual(check('/start'),'hint')
        self.assertEqual(check('/start   abc123'),'accept')
        self.assertEqual(check('12345678'),'accept')
        self.assertEqual(check('/start abc123',1,'group'),'ignore')
        self.assertEqual(check('12345678',55),'hint')
        self.assertEqual(check('wrong'),'hint')
        self.assertEqual(check('/start abc123',110),'ignore')

class ApplicationsTests(unittest.TestCase):
    def test_apply_and_undo(self):
        import applications,bot
        with tempfile.TemporaryDirectory() as tmp:
            os.chdir(tmp)
            try:
                data={'companies':{},'stamp':'now','matches':[{'title':'ML','company':'Т1','url':'https://hh.ru/vacancy/1'}]}
                mark=bot.view(data,'m:0:0')['reply_markup']['inline_keyboard'][0][1]['callback_data']
                data['matches']=[]
                bot.view(data,mark)
                bot.view(data,mark)
                self.assertEqual(len(applications.history()),1)
                page=bot.view(data,'a:0:0')
                self.assertIn('Т1',page['text'])
                bot.view(data,page['reply_markup']['inline_keyboard'][0][1]['callback_data'])
                self.assertFalse(applications.history())
            finally:
                os.chdir(radar.ROOT)
