# Деплой клуба на реальный сервер

Пошаговая инструкция: от чистой машины до домена с HTTPS, готовой базой
и друзьями за столами. Всё, что нужно, лежит в папке `deploy/`.

Время на первый деплой — около 40–60 минут, из них большая часть уходит на DNS.

---

## 0. Что понадобится

| Что | Зачем | Ориентир по цене |
|---|---|---|
| VPS: 2 vCPU, 2–4 ГБ RAM, 40 ГБ SSD | сервер клуба | 300–600 ₽/мес |
| Домен | вход по нормальному адресу и HTTPS | 200–1500 ₽/год |
| SSH-доступ к серверу | установка | — |
| 40–60 минут | первый раз | — |

10–20 друзей на такой машине живут спокойно: игра почти не нагружает процессор,
основная нагрузка — сеть и база.

---

## 1. Сервер

1. Возьмите VPS с **Ubuntu 24.04** (или 22.04). Подойдёт Timeweb, Selectel, Hetzner, Aeza — любой.
2. При создании добавьте свой SSH-ключ.
3. Зайдите на сервер:

```bash
ssh root@ВАШ_IP
```

4. Обновите систему:

```bash
apt-get update && apt-get upgrade -y
```

---

## 2. Домен

1. Купите домен (если ещё нет).
2. В DNS-панели создайте **A-запись**:

```
club.example.com  →  ВАШ_IP     (TTL 300)
```

3. Проверьте, что запись разошлась (обычно 5–30 минут):

```bash
dig +short club.example.com
# должен вернуть ваш IP
```

> Не начинайте следующий шаг, пока домен не указывает на сервер:
> Caddy не сможет получить сертификат.

---

## 3. Подготовка сервера

Клонируйте репозиторий на сервер (если используете git):

```bash
mkdir -p /srv/poker
git clone <адрес-репозитория> /srv/poker
```

Затем запустите установочный скрипт — он поставит Node 22, pnpm, Caddy,
создаст пользователя `club` и каталог приложения, настроит файрвол:

```bash
cd /srv/poker && bash deploy/install.sh
```

Скрипт ничего не делает с базой и `.env` — это следующий шаг, там нужны ваши
секреты.

**Если скрипт не подходит** (свой порядок, другой дистрибутив), вот то же руками:

```bash
# Node 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
corepack enable && corepack prepare pnpm@latest --activate

# пользователь и каталог
useradd --create-home --shell /bin/bash club
mkdir -p /srv/poker && chown -R club:club /srv/poker

# Caddy (HTTPS)
apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
  | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
  -o /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install -y caddy

# файрвол
ufw allow 22,80,443/tcp && ufw --force enable
```

---

## 4. Окружение

```bash
sudo -u club cp /srv/poker/deploy/env.production.example /srv/poker/.env
sudo -u club nano /srv/poker/.env
```

Что обязательно заполнить:

```ini
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
WEB_ORIGIN=https://club.example.com     # ваш домен, символ в символ
COOKIE_SECRET=<вставьте сгенерированный>
PGLITE_DIR=.data/pglite
```

Секрет:

```bash
openssl rand -hex 32
```

Права на файл — только владельцу:

```bash
chmod 600 /srv/poker/.env
```

> `WEB_ORIGIN` должен совпадать с адресом в браузере точно, включая `https://`.
> Одна опечатка — и вход молча не работает: CORS режет запросы, cookie не ставится.

---

## 5. База

### Вариант А — PGlite (быстрый старт, тест с друзьями)

Ничего делать не нужно: база создастся сама в `apps/server/.data/pglite`
при первом запуске. Минус один — база живёт в одном процессе, поэтому
нельзя запускать скрипты параллельно с работающим сервером (это защищено замком).

### Вариант Б — PostgreSQL (рекомендуется для клуба)

```bash
apt-get install -y postgresql
sudo -u postgres psql <<'SQL'
CREATE USER club WITH PASSWORD 'ЗАМЕНИТЕ_НА_СВОЙ';
CREATE DATABASE club_poker OWNER club;
SQL
```

В `.env` раскомментируйте:

```ini
DATABASE_URL=postgres://club:ЗАМЕНИТЕ_НА_СВОЙ@127.0.0.1:5432/club_poker
```

PGlite при этом игнорируется. Копии в этом режиме снимаются через `pg_dump`
(он ставится вместе с `postgresql`).

---

## 6. Зависимости, база, админ

```bash
cd /srv/poker
sudo -u club pnpm install --frozen-lockfile
sudo -u club pnpm --filter @club/server db:migrate
sudo -u club pnpm --filter @club/server create-admin
```

> Ставьте зависимости **без** `--prod`. Сервер запускается через `tsx`
> (TypeScript исполняется на лету, отдельной сборки нет), а `tsx` — это
> dev-зависимость. На диске это лишние ~200 МБ, зато деплой простой и без
> сюрпризов с компиляцией.

`create-admin` спросит ник и пароль — это вход владельца клуба. Пароль
не короче 10 символов, не словарный.

Проверьте, что таблицы создались:

```bash
sudo -u club pnpm --filter @club/server db:migrate
# должно ответить: миграции: схема актуальна
```

---

## 7. Сборка клиента

```bash
sudo -u club pnpm --filter @club/web build
```

Результат — `/srv/poker/apps/web/dist`. Именно эту папку будет отдавать Caddy.

---

## 8. Сервис (автозапуск и перезапуск при падении)

```bash
sudo cp /srv/poker/deploy/club.service /etc/systemd/system/club.service
sudo systemctl daemon-reload
sudo systemctl enable --now club
```

Проверка:

```bash
systemctl status club --no-pager
curl -s http://127.0.0.1:3001/health
```

В ответ должно прийти `{"status":"ok",...}` или похожая строка.

Логи:

```bash
journalctl -u club -f
```

---

## 9. Домен и HTTPS

Откройте `/srv/poker/deploy/Caddyfile`, замените `club.example.com` на ваш домен,
скопируйте и перезагрузите Caddy:

```bash
sudo cp /srv/poker/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile        # вписать домен
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Через 10–30 секунд Caddy сам получит сертификат. Проверка:

```bash
curl -I https://club.example.com
# HTTP/2 200, заголовок server: Caddy
```

Откройте домен в браузере — должна открыться страница входа.

> Если Caddy не смог получить сертификат: почти всегда DNS ещё не разошёлся
> или закрыт порт 80. Логи: `journalctl -u caddy -n 50`.

---

## 10. Резервные копии

Копии снимаются сами: первая — через 30 секунд после старта, дальше каждую
ночь в `BACKUP_HOUR`. Каждая проверяется восстановлением.

Обязательно настройте второй носитель — иначе копии умрут вместе с диском:

```bash
# вариант: смонтированный диск
sudo mkdir -p /mnt/backup && sudo chown club:club /mnt/backup
```

В `.env`:

```ini
BACKUP_MIRROR_DIR=/mnt/backup/club
```

Перезапустите сервис и убедитесь, что всё работает:

```bash
sudo systemctl restart club
sudo -u club pnpm backup      # сервер должен быть остановлен для ручного запуска
```

> `pnpm backup` при работающем сервере откажется: PGlite держит базу.
> Плановые копии делаются внутри сервера, ручные — только на остановленном.

Проверка восстановления (на копии, не на живой базе):

```bash
sudo systemctl stop club
sudo -u club pnpm restore                       # список копий
sudo -u club pnpm wallet:audit                  # инвариант кошельков
sudo systemctl start club
```

Полная инструкция по копиям и восстановлению — [`docs/BACKUP.md`](BACKUP.md).

---

## 11. Приёмка перед друзьями

Пройдите по списку на реальном домене:

- [ ] `https://club.example.com` открывается, замок в адресной строке
- [ ] вход владельцем работает
- [ ] регистрация по инвайту работает, без инвайта — отказ
- [ ] посадка за стол, раздача, фолд
- [ ] ставка ползунком, банк меняется плавно
- [ ] выход из-за стола возвращает стек в кошелёк
- [ ] обнуление → окно докупки с таймером 10 секунд
- [ ] рейтинг открывается, фонд недели считается
- [ ] профиль другого игрока открывается по нику
- [ ] в админке снимается копия и показывает «проверена»
- [ ] на телефоне: стол в ландшафте, всё влезает

---

## 12. Друзья

1. В админке: раздел **Инвайты** → создать код (или несколько).
2. Отправьте другу код и адрес `https://club.example.com`.
3. Владелец пополняет фишки вручную: **Игроки** → «+ фишки». 1 фишка = 1 ₽.

Регистрация по инвайтам включена по умолчанию — случайные люди не зайдут.

---

## 13. Обновление версии

На сервере:

```bash
cd /srv/poker && sudo bash deploy/deploy.sh
```

Скрипт по шагам: обновит код, поставит зависимости, **остановит сервис**,
снимет копию базы, применит миграции, соберёт клиент, запустит сервис
и проверит здоровье. Если копия не снялась — обновление остановится,
база останется нетронутой.

Лёгкое обновление без копии:

```bash
sudo bash deploy/deploy.sh --no-backup
```

### Типовой цикл обновления

1. **У себя:** правки → `pnpm typecheck` → `pnpm test` → коммит → `git push origin main`.
2. **На сервере:** `cd /srv/poker && sudo bash deploy/deploy.sh`.
3. **Проверка:** `curl -s localhost:3001/health`, открыть домен, `journalctl -u club -n 30`.

В браузере после обновления сделайте жёсткую перезагрузку (**Ctrl+F5**), иначе
останется старый бандл из кэша.

### Появились новые настройки в `.env`?

Скрипт обновления не трогает `.env` — секреты обновляются только руками.
Сравнить, чего не хватает:

```bash
cd /srv/poker
comm -23 \
  <(grep -oE '^[A-Z_]+=' deploy/env.production.example | sort -u) \
  <(grep -oE '^[A-Z_]+=' .env | sort -u)
```

Команда печатает ключи, которые есть в шаблоне, но отсутствуют у вас.
После правки `.env`: `systemctl restart club`.

### Если обновление сломало работу

```bash
cd /srv/poker
sudo -u club git log --oneline -5        # найти предыдущий рабочий коммит
sudo -u club git checkout <коммит>
sudo bash deploy/deploy.sh --no-backup
```

Если проблема в миграции базы — восстановление из копии, которую скрипт снял
перед обновлением (см. [`docs/BACKUP.md`](BACKUP.md)).

### Откат

```bash
cd /srv/poker
sudo -u club git log --oneline -5          # найдите предыдущий коммит
sudo -u club git checkout <коммит>
sudo bash deploy/deploy.sh --no-backup
```

Если после отката база не подходит (миграция уже применилась) — восстановите
копию из `apps/server/backups` по инструкции [`docs/BACKUP.md`](BACKUP.md).

---

## 14. Диагностика

| Симптом | Причина | Что делать |
|---|---|---|
| 502 Bad Gateway | сервис не запущен | `systemctl status club`, `journalctl -u club -n 50` |
| Страница есть, но «Нет связи» | `WEB_ORIGIN` не совпал с доменом | исправить в `.env`, `systemctl restart club` |
| Вход «проходит», но сразу выкидывает | открыт http вместо https (cookie `secure`) | заходить только по `https://` |
| Стол «висит», ходы не приходят | websocket не проксируется | проверить `handle /socket.io/*` в Caddy |
| `открытие базы PGlite нельзя…` | запущен второй процесс | остановить лишний: `systemctl stop club` или закрыть скрипт |
| `Некоректная конфигурация окружения` | в `.env` короткий `COOKIE_SECRET` | сгенерировать заново, ≥32 символов |
| Порт 3001 занят | старый процесс висит | `ss -lptn 'sport = :3001'`, убить |
| Caddy: `no such host` | DNS ещё не разошёлся | подождать, проверить `dig` |
| служба падает с `226/NAMESPACE` | в юните `ReadWritePaths` на несуществующий каталог | убрать эту директиву или создать каталоги (`mkdir -p`) |

Полезные команды:

```bash
systemctl status club            # состояние
journalctl -u club -f            # логи сервера в реальном времени
journalctl -u caddy -n 50        # логи Caddy (сертификаты)
curl -s localhost:3001/health    # здоровье API
du -sh /srv/poker/apps/server/backups   # размер копий
```

---

## 15. Безопасность: минимум перед первым другом

- [ ] Пароль владельца не словарный, хранится в менеджере паролей
- [ ] SSH только по ключу (`PasswordAuthentication no` в `/etc/ssh/sshd_config`)
- [ ] `.env` с правами `600`, владелец `club`
- [ ] `ufw` включён, открыты только 22/80/443
- [ ] Регистрация по инвайтам (по умолчанию включена)
- [ ] Второй носитель для копий настроен и проверен
- [ ] Доступ к серверу есть у вас и ни у кого больше

---

## 16. Что ещё не готово (честно)

| Что | Состояние | Влияние на деплой |
|---|---|---|
| PWA (манифест, service worker) | нет | нельзя «установить на телефон», работает как сайт |
| Витрина магазина | заглушка | билеты тратить негде, но копятся |
| Турниры и финал недели | заморожены | рейтинг есть, финала нет |
| Кнопка выдачи наград недели | только API | награды вручную через `curl` |
| CI и e2e-тесты | нет | проверяем руками по чеклисту выше |

---

## Шпаргалка команд

```bash
# состояние и логи
systemctl status club
journalctl -u club -f

# обновить
cd /srv/poker && sudo bash deploy/deploy.sh

# ручная копия (сервер остановлен)
sudo systemctl stop club
sudo -u club pnpm backup
sudo systemctl start club

# сверка кошельков
sudo systemctl stop club
sudo -u club pnpm wallet:audit
sudo systemctl start club

# тесты
sudo -u club pnpm test
```
