# Keitaro -> Meta CAPI Bridge (Production Ready)

Готовый сервер для приёма S2S postback/webhook из Keitaro и отправки событий в Meta Conversions API.

Поддерживаются только события:
- `Lead`
- `Purchase`

## 1) Что делает сервис

Поток данных:
1. Keitaro отправляет `Lead` на `POST /capi/track`.
2. Сервис валидирует запрос, проверяет `x-api-key`, проверяет IP в whitelist, делает дедупликацию по `event_id`.
3. Сервис быстро ставит событие в Redis/BullMQ очередь.
4. Отдельный worker отправляет событие в Meta CAPI.
5. Статусы и ответы Meta сохраняются в SQLite для админки.

Покупка:
1. Партнёрка отправляет postback в Keitaro.
2. Keitaro отправляет `Purchase` на этот сервис.
3. Сервис отправляет `Purchase` в Meta CAPI.

## 2) Почему SQLite

SQLite выбран намеренно:
- не нужен отдельный сервер БД;
- простая установка на чистый Ubuntu VPS;
- достаточно для whitelist IP, сессий админки и журнала событий.

Redis используется отдельно только для очередей и дедупликации.

## 3) Архитектура

- `Express` API + admin UI
- `BullMQ` очередь
- `Redis` брокер очереди + dedup keys
- `Worker` отдельным процессом
- `SQLite` хранение IP whitelist, событий, статусов и сессий
- `pino` логирование в файл `logs/app.log`
- `nginx` reverse proxy + HTTPS
- `systemd` автозапуск server/worker

## 4) Структура проекта

```text
.
├── .env.example
├── docker-compose.yml
├── keitaro
│   ├── headers.txt
│   ├── lead-request.json
│   └── purchase-request.json
├── nginx
│   └── capi-meta.conf
├── package.json
├── public
│   └── admin.css
├── sql
│   └── schema.sql
├── src
│   ├── admin.ts
│   ├── auth.ts
│   ├── config.ts
│   ├── db.ts
│   ├── dedup.ts
│   ├── express.d.ts
│   ├── logger.ts
│   ├── meta.ts
│   ├── queue.ts
│   ├── redis.ts
│   ├── server.ts
│   ├── types.ts
│   ├── worker.ts
│   ├── middleware
│   │   ├── apiKey.ts
│   │   └── ipWhitelist.ts
│   ├── services
│   │   ├── eventStore.ts
│   │   └── whitelistStore.ts
│   └── utils
│       ├── ip.ts
│       ├── logTail.ts
│       ├── mask.ts
│       └── security.ts
├── systemd
│   ├── capi-server.service
│   ├── capi-worker.service
│   └── logrotate-capi.conf
├── tsconfig.json
└── views
    ├── 404.ejs
    ├── dashboard.ejs
    ├── events.ejs
    ├── login.ejs
    ├── logs.ejs
    ├── queue.ejs
    ├── whitelist.ejs
    └── partials
        ├── footer.ejs
        └── header.ejs
```

## 5) Установка на Ubuntu (пошагово)

### 5.1 Установить системные пакеты

```bash
sudo apt update
sudo apt install -y curl git build-essential python3 make g++
```

### 5.2 Установить Node.js (LTS)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

### 5.3 Склонировать проект

```bash
cd /opt
sudo git clone <YOUR_REPO_URL> keitaro-meta-capi-bridge
cd /opt/keitaro-meta-capi-bridge
sudo chown -R $USER:$USER /opt/keitaro-meta-capi-bridge
```

### 5.4 Установить Redis (вариант A: docker-compose, только Redis)

```bash
sudo apt install -y docker.io docker-compose-plugin
sudo systemctl enable --now docker
cd /opt/keitaro-meta-capi-bridge
docker compose up -d
docker compose ps
```

### 5.5 Redis (вариант B: через apt, без docker)

```bash
sudo apt install -y redis-server
sudo systemctl enable --now redis-server
redis-cli ping
```

### 5.6 Установить зависимости Node.js

```bash
cd /opt/keitaro-meta-capi-bridge
npm install
```

### 5.7 Создать `.env`

```bash
cp .env.example .env
nano .env
```

Минимум обязательно изменить:
- `API_KEY`
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD`
- `ADMIN_SESSION_SECURE=false` для первого теста по HTTP, после включения HTTPS вернуть `true`
- при необходимости `PORT`, `REDIS_URL`, `META_GRAPH_VERSION`

### 5.8 Собрать проект

```bash
npm run build
```

### 5.9 Ручной запуск (первый тест)

Терминал 1:
```bash
npm run start:server
```

Терминал 2:
```bash
npm run start:worker
```

### 5.10 Проверить healthcheck

```bash
curl http://127.0.0.1:3000/health
```

Ожидаемо:
```json
{
  "ok": true,
  "app": "up",
  "redis": "up"
}
```

## 6) nginx и HTTPS

### 6.1 Настроить nginx reverse proxy

```bash
sudo apt install -y nginx
sudo cp nginx/capi-meta.conf /etc/nginx/sites-available/capi-meta.conf
sudo nano /etc/nginx/sites-available/capi-meta.conf
```

Измените:
- `server_name`
- пути к SSL сертификатам (появятся после certbot)
- при необходимости `proxy_pass` порт

Включить конфиг:

```bash
sudo ln -s /etc/nginx/sites-available/capi-meta.conf /etc/nginx/sites-enabled/capi-meta.conf
sudo nginx -t
sudo systemctl reload nginx
```

### 6.2 Выпустить HTTPS через certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com -d www.your-domain.com
```

Проверка автообновления:

```bash
sudo certbot renew --dry-run
```

## 7) systemd (автозапуск server и worker)

Скопируйте unit-файлы:

```bash
sudo cp systemd/capi-server.service /etc/systemd/system/
sudo cp systemd/capi-worker.service /etc/systemd/system/
```

Откройте и проверьте пути:
- `WorkingDirectory=/opt/keitaro-meta-capi-bridge`
- `EnvironmentFile=/opt/keitaro-meta-capi-bridge/.env`
- `ExecStart=/usr/bin/node /opt/keitaro-meta-capi-bridge/dist/server.js`
- `ExecStart=/usr/bin/node /opt/keitaro-meta-capi-bridge/dist/worker.js`

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now capi-server
sudo systemctl enable --now capi-worker
```

Проверка:

```bash
sudo systemctl status capi-server
sudo systemctl status capi-worker
```

Перезапуск:

```bash
sudo systemctl restart capi-server
sudo systemctl restart capi-worker
```

Логи:

```bash
sudo journalctl -u capi-server -f
sudo journalctl -u capi-worker -f
```

## 8) Админка

URL:
- `https://your-domain.com/admin`

Логин:
- берётся из `.env`: `ADMIN_USERNAME` / `ADMIN_PASSWORD`

После входа:
1. Перейдите в `IP Whitelist`.
2. Добавьте IP сервера Keitaro (или nginx/источника postback, откуда реально приходят запросы).
3. Только после этого `/capi/track` начнёт принимать события от этого IP.

Разделы:
- Dashboard: статистика за 24 часа
- IP Whitelist: добавить/удалить IP
- Events: список событий + фильтры + пагинация
- Queue: статусы `queued/sent/duplicate/failed`
- Logs: хвост `app.log`

## 9) Дедупликация и event_id

Дедупликация работает по `event_id` через Redis key с TTL:
- TTL задаётся `DEDUP_TTL_SECONDS`
- повторный `event_id` в пределах TTL не ставится в очередь
- возвращается статус `duplicate`

Рекомендация по event_id:
- `Lead`: `{subid}:lead`
- `Purchase`: `{subid}:purchase`

## 10) Настройка Keitaro (Lead)

### 10.1 Endpoint
- URL: `https://your-domain.com/capi/track`
- Method: `POST`
- Headers:
  - `Content-Type: application/json`
  - `x-api-key: <API_KEY из .env>`

### 10.2 Body (пример)

Файл-шаблон: `keitaro/lead-request.json`

```json
{
  "pixel_id": "{campaign.pixel_id}",
  "access_token": "{campaign.access_token}",
  "event_name": "Lead",
  "event_id": "{subid}:lead",
  "event_time": {timestamp},
  "value": 0,
  "currency": "USD",
  "fbp": "{fbp}",
  "fbc": "{fbc}",
  "ip": "{ip}",
  "user_agent": "{user_agent}",
  "event_source_url": "{landing_url}",
  "test_event_code": "{campaign.test_event_code}"
}
```

Важно: `pixel_id` и `access_token` передаются из кампании Keitaro. Для каждой кампании они могут быть разными.

## 11) Настройка Keitaro (Purchase)

`Purchase` должен уходить после postback от партнёрки:

Партнёрка -> postback в Keitaro -> Keitaro отправляет `Purchase` на этот сервер.

### 11.1 Endpoint
- URL: `https://your-domain.com/capi/track`
- Method: `POST`
- Headers:
  - `Content-Type: application/json`
  - `x-api-key: <API_KEY из .env>`

### 11.2 Body (пример)

Файл-шаблон: `keitaro/purchase-request.json`

```json
{
  "pixel_id": "{campaign.pixel_id}",
  "access_token": "{campaign.access_token}",
  "event_name": "Purchase",
  "event_id": "{subid}:purchase",
  "event_time": {timestamp},
  "value": {payout},
  "currency": "USD",
  "fbp": "{fbp}",
  "fbc": "{fbc}",
  "ip": "{ip}",
  "user_agent": "{user_agent}",
  "event_source_url": "{offer_url}",
  "test_event_code": "{campaign.test_event_code}"
}
```

## 12) Тест через curl

### 12.1 Lead

```bash
curl -X POST "https://your-domain.com/capi/track" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{
    "pixel_id":"123456789012345",
    "access_token":"EAAB...",
    "event_name":"Lead",
    "event_id":"abc123:lead",
    "event_time":1710000000,
    "value":0,
    "currency":"USD",
    "fbp":"fb.1.123",
    "fbc":"fb.1.456",
    "ip":"1.2.3.4",
    "user_agent":"Mozilla/5.0",
    "event_source_url":"https://example.com/lead",
    "test_event_code":"TEST12345"
  }'
```

### 12.2 Purchase

```bash
curl -X POST "https://your-domain.com/capi/track" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{
    "pixel_id":"123456789012345",
    "access_token":"EAAB...",
    "event_name":"Purchase",
    "event_id":"abc123:purchase",
    "event_time":1710000000,
    "value":49.99,
    "currency":"USD",
    "fbp":"fb.1.123",
    "fbc":"fb.1.456",
    "ip":"1.2.3.4",
    "user_agent":"Mozilla/5.0",
    "event_source_url":"https://example.com/thank-you",
    "test_event_code":"TEST12345"
  }'
```

## 13) Где смотреть логи

### Логи приложения
- файл: `logs/app.log`
- live:

```bash
tail -f /opt/keitaro-meta-capi-bridge/logs/app.log
```

### Логи systemd

```bash
sudo journalctl -u capi-server -f
sudo journalctl -u capi-worker -f
```

### Ротация логов

```bash
sudo cp systemd/logrotate-capi.conf /etc/logrotate.d/capi-meta
sudo logrotate -f /etc/logrotate.d/capi-meta
```

## 14) Что логируется

- старт сервера
- старт worker
- входящие запросы
- постановка в очередь
- duplicate события
- отправка в Meta (успех)
- ошибки Meta API
- ошибки очереди
- ошибки валидации
- отказы по IP
- отказы по API key
- действия в админке (login/logout, whitelist add/delete)

Секреты маскируются:
- `access_token` не пишется в логи полностью
- в SQLite сохраняется редактированный payload (`access_token = [REDACTED]`)

## 15) Важные переменные `.env`

- `API_KEY` — ключ для `x-api-key` на `/capi/track`
- `DEDUP_TTL_SECONDS` — TTL дедупликации по `event_id`
- `QUEUE_CONCURRENCY` — параллелизм worker
- `QUEUE_ATTEMPTS` + `QUEUE_BACKOFF_MS` — retry/backoff
- `EVENT_TIME_MAX_AGE_SECONDS` — насколько старый `event_time` допустим
- `EVENT_TIME_FUTURE_TOLERANCE_SECONDS` — насколько в будущем допустим `event_time`
- `ADMIN_SESSION_SECURE=true` — secure cookie (обязательно при HTTPS)

## 16) Поведение retry

Retry выполняется только при временных ошибках:
- HTTP `429`
- HTTP `5xx`
- сетевые ошибки

Без retry:
- HTTP `4xx` (кроме `429`)

## 17) Нормализация event_time

- если `event_time` отсутствует -> берётся текущее Unix время
- если слишком старый -> заменяется на текущее
- если слишком в будущем -> заменяется на текущее

## 18) Как выглядит полный поток

### Lead
`Keitaro -> Lead -> /capi/track -> Queue -> Worker -> Meta CAPI`

### Purchase
`Партнёрка -> postback в Keitaro -> Keitaro -> Purchase -> /capi/track -> Queue -> Worker -> Meta CAPI`

## 19) Что можно улучшить позже (не обязательно для первого запуска)

- добавить rate-limit на `/capi/track`
- вынести admin auth в 2FA
- добавить webhook signature от Keitaro (если используется на вашей стороне)
- добавить метрики Prometheus/Grafana
- добавить отдельные алерты на рост `failed` статусов
