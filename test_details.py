import unittest
from details import is_it, status

class Availability(unittest.TestCase):
    def test_role(self):
        self.assertTrue(is_it('Стажёр QA'))
        self.assertFalse(is_it('Рекрутер Python'))
        self.assertFalse(is_it('Менеджер по продажам'))

    def test_closed(self):
        for text in ['Вакансия в архиве', 'Приём заявок завершён', 'Вакансия закрыта']:
            self.assertFalse(status('', [text, 'Откликнуться']))
        self.assertFalse(status('', ['Требования']))

    def test_dates(self):
        button=['Откликнуться']
        self.assertFalse(status('"validThrough":"2020-12-01"',button))
        self.assertFalse(status('"datePosted":"2099-12-01"',button))
        self.assertIn('published',status('"datePosted":"2020-12-01T10:00:00.23Z"',button))
        self.assertFalse(status('',button+['Приём заявок до 1 марта 2022']))
        self.assertFalse(status('',button+['Дедлайн: 01.03.2022']))

class Aggregators(unittest.TestCase):
    def test_hirehi_needs_local_apply_button(self):
        from details import parse_detail
        url='https://hirehi.ru/qa/test-1'
        doc='<title>QA | HireHi</title><p>Отклик</p><p>грейд</p><p>intern</p>'
        self.assertFalse(parse_detail(doc,url))
        self.assertFalse(parse_detail(doc+'<p>В архиве</p><p>Отклик</p>',url))
        self.assertIn('checked',parse_detail(doc+'<p>Отклик</p>',url))

    def test_linkedin_active_only(self):
        import details, json, tempfile
        from pathlib import Path
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/'snapshot.json'
            jobs={}
            rows=[]
            for n,text in enumerate(['Open','No longer accepting applications','Closed']):
                url='https://www.linkedin.com/jobs/view/demo-'+str(n)
                jobs[url]=['Demo · Software Engineer Intern',url]
                rows.append(dict(text=text,url=url,actions=['Apply'] if n!=2 else []))
            f.write_text(json.dumps(dict(listings=rows)))
            with patch.object(details,'Path',return_value=f):
                d=details.enrich(dict(companies={'LinkedIn':dict(jobs=jobs,sites=[])},matches=[]))
            self.assertEqual(list(d['details']),[rows[0]['url']])
            self.assertIn('Demo',d['companies'])
