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
