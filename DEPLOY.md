# Свой экземпляр Радара

Понадобятся бот от [BotFather](https://t.me/BotFather), аккаунты GitHub и Cloudflare. Команды запускаются из корня проекта. Для работы с облаком нужен Node.js 22.13+.

## 1. База и адрес приложения

```sh
npx wrangler@4 login
npx wrangler@4 d1 create intern-radar
cp cloud/wrangler.example.json cloud/wrangler.json
```

В локальном конфиге укажи полученный `database_id`. В `vars.APP_URL` впиши HTTPS-адрес Worker с завершающим слешем. Для примера с именем intern-radar он выглядит как `https://intern-radar.<твой-поддомен>.workers.dev/`. В `cloud/public/app.js` замени `YOUR_BOT_USERNAME` на имя бота без @. Это ссылка для тех, кто открыл приложение вне Telegram.

```sh
npx wrangler@4 d1 execute intern-radar --remote -c cloud/wrangler.json --file cloud/schema.sql
npx wrangler@4 deploy -c cloud/wrangler.json
```

Для новой базы достаточно schema.sql. Файл users.sql нужен для переноса отметок из прежней однопользовательской версии. Убедись, что адрес после deploy совпал с APP_URL. Если адрес поменялся, исправь конфиг и повтори deploy.

## 2. Секреты Worker

Введи значения по одному, когда Wrangler их запросит. Для HOOK_SECRET и SYNC_KEY создай два разных случайных значения, например командой `openssl rand -hex 32` для каждого.

```sh
npx wrangler@4 secret put BOT_TOKEN -c cloud/wrangler.json
npx wrangler@4 secret put CHAT_ID -c cloud/wrangler.json
npx wrangler@4 secret put HOOK_SECRET -c cloud/wrangler.json
npx wrangler@4 secret put SYNC_KEY -c cloud/wrangler.json
```

BOT_TOKEN выдаёт BotFather. CHAT_ID — числовой Telegram ID владельца. Он определяет, кому принадлежат записи исходного профиля. Не меняй его после запуска и не публикуй секреты в репозитории.

## 3. Сбор по расписанию

В настройках своего репозитория открой **Secrets and variables → Actions**.

| Тип | Имя | Значение |
| --- | --- | --- |
| Secret | RADAR_URL | Адрес Worker без завершающего слеша |
| Secret | SYNC_KEY | То же значение, что в Worker |
| Variable | ENABLE_SCAN | true |

Включи Actions и запусти **IT vacancies every three hours → Run workflow** на основной ветке. Дождись завершения шага Send public catalog. Расписание задано в UTC. Очередь уведомлений проверяется отдельно каждые пять минут.

## 4. Подключение Telegram

Выполни локально, подставив адрес своего Worker. Скрипт запросит токен и HOOK_SECRET без отображения ввода. Он переключит вебхук указанного бота на этот Worker.

```sh
python3 - <<'PY'
from getpass import getpass
import json, urllib.request
host = 'https://intern-radar.EXAMPLE.workers.dev'
token = getpass('BOT_TOKEN ')
secret = getpass('HOOK_SECRET ')
assert 'EXAMPLE' not in host and host.startswith('https://')
payload = json.dumps(dict(url=host+'/telegram', secret_token=secret,
                          allowed_updates=['message','callback_query'])).encode()
req = urllib.request.Request('https://api.telegram.org/bot'+token+'/setWebhook',
                             data=payload, headers={'Content-Type':'application/json'})
with urllib.request.urlopen(req) as response:
    print(json.load(response)['ok'])
PY
```

Отправь боту `/start` в личном чате и открой Радар. Команда `/status` покажет время последнего сбора. Для постоянной кнопки меню укажи адрес приложения в BotFather. Локальный bot.py с тем же токеном запускать не нужно.
