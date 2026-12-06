# Шпаргалка по серверу

Все команды, которые нужны в работе: служба, обновления, база, игроки, столы,
деньги, рейтинг, магазин и диагностика.

Выполняются на сервере по SSH:

```bash
ssh root@playpoker24.online
```

Пути предполагаются стандартные: проект в `/srv/poker`, сервис `club`.

---

## 1. Служба

```bash
systemctl status club --no-pager      # состояние
systemctl restart club                # перезапуск
systemctl stop club                   # остановить
systemctl start club                  # запустить
journalctl -u club -f                 # логи в реальном времени
journalctl -u club -n 100 --no-pager  # последние 100 строк
journalctl -u caddy -n 50 --no-pager  # логи домена и сертификатов
```

Проверка, что сервер жив:

```bash
curl -s http://127.0.0.1:3001/health
curl -I https://playpoker24.online
```

---

## 2. Обновление и откат

```bash
cd /srv/poker
sudo bash deploy/deploy.sh              # обновление с копией базы
sudo bash deploy/deploy.sh --no-backup  # быстрое, без копии
```

Если что-то сломалось:

```bash
cd /srv/poker
sudo -u club git log --oneline -5       # найти рабочий коммит
sudo -u club git checkout <коммит>
sudo bash deploy/deploy.sh --no-backup
```

Какая версия запущена:

```bash
cd /srv/poker && sudo -u club git log --oneline -1
```

---

## 3. Резервные копии

Копии снимаются сами: первая через 30 секунд после старта, дальше каждую ночь
в 04:00. Каждая проверяется восстановлением.

```bash
cd /srv/poker

# список копий
sudo -u club pnpm restore

# снять копию вручную (только при ОСТАНОВЛЕННОМ сервисе)
sudo systemctl stop club
sudo -u club pnpm backup
sudo systemctl start club

# или без остановки — через API (работает на живой базе)
curl.exe -b cookies.txt -X POST http://127.0.0.1:3001/api/admin/backup
```

Восстановление:

```bash
sudo systemctl stop club
sudo -u club pnpm restore -- apps/server/backups/club-2026-12-06_04-00-00-123.tgz --yes
sudo systemctl start club
```

Сверка кошельков (баланс против журнала):

```bash
sudo systemctl stop club
sudo -u club pnpm wallet:audit            # отчёт
sudo -u club pnpm wallet:audit --fix --yes  # выровнять журнал
sudo systemctl start club
```

> `backup`, `restore`, `wallet:audit`, `seed`, `table:clear` работают только при
> остановленном сервисе: PGlite не пускает второй процесс к базе. Сервер это
> проверяет и отказывает с понятным сообщением.

---

## 4. Вход в API из консоли

Почти всё дальше делается через API с cookie админа.

```bash
cd /srv/poker

# 1. вход
curl -c cookies.txt -H "content-type: application/json" \
  -d '{"nickname":"ВАШ_НИК","password":"ВАШ_ПАРОЛЬ"}' \
  http://127.0.0.1:3001/api/auth/login

# 2. дальше передаём cookie
curl -b cookies.txt http://127.0.0.1:3001/api/admin/players
```

Проверить, кто вы:

```bash
curl -b cookies.txt http://127.0.0.1:3001/api/auth/me
```

---

## 5. Пользователи

### Создать админа или игрока из консоли

```bash
cd /srv/poker
sudo -u club pnpm --filter @club/server create-admin <ник> <пароль> <роль>
```

Роль: `player`, `admin`, `super_admin` (по умолчанию `super_admin`).

Пример:

```bash
sudo -u club pnpm --filter @club/server create-admin Nagibator СильныйПароль123 super_admin
sudo -u club pnpm --filter @club/server create-admin Рысь Пароль123 player
```

> Пароль от 10 символов. Первого супер-админа можно завести только так —
> через API нельзя, иначе владельцем клуба стал бы любой.

### Найти игрока

```bash
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/users?query=Рысь"
```

### Роли

```bash
# сделать дилером (статус + иконка, без прав)
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"role":"dealer"}' \
  http://127.0.0.1:3001/api/admin/users/<USER_ID>/role

# сделать админом
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"role":"admin"}' \
  http://127.0.0.1:3001/api/admin/users/<USER_ID>/role

# вернуть в игроки
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"role":"player"}' \
  http://127.0.0.1:3001/api/admin/users/<USER_ID>/role
```

### Баланс

```bash
# начислить фишки
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"userId":"<USER_ID>","amount":5000,"note":"покупка у кассы"}' \
  http://127.0.0.1:3001/api/admin/wallet/credit

# списать фишки
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"userId":"<USER_ID>","amount":1000,"note":"возврат"}' \
  http://127.0.0.1:3001/api/admin/wallet/debit

# история операций игрока
curl -b cookies.txt http://127.0.0.1:3001/api/admin/users/<USER_ID>/wallet
```

Каждая операция попадает в журнал с причиной и админом, который её сделал.

### Билеты и блокировка

```bash
# выдать билеты (бонус, компенсация, тест магазина)
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"userId":"<USER_ID>","amount":10,"note":"бонус за активность"}' \
  http://127.0.0.1:3001/api/admin/tickets/grant

# заблокировать игрока
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"status":"blocked"}' \
  http://127.0.0.1:3001/api/admin/users/<USER_ID>/status

# разблокировать
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"status":"active"}' \
  http://127.0.0.1:3001/api/admin/users/<USER_ID>/status
```

Заблокированный не входит в клуб (403), но баланс и история остаются.

### Инвайты

```bash
# один код на 7 дней
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"count":1,"expiresInDays":7,"note":"друзья"}' \
  http://127.0.0.1:3001/api/admin/invites

# список кодов
curl -b cookies.txt http://127.0.0.1:3001/api/admin/invites
```

То же из консоли:

```bash
cd /srv/poker
sudo -u club pnpm invite          # один код на 7 дней
sudo -u club pnpm invite 5        # пять кодов
sudo -u club pnpm invite 5 30     # пять кодов на 30 дней
```

Режим регистрации (по инвайтам или открытый):

```bash
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"mode":"invite"}' \
  http://127.0.0.1:3001/api/admin/settings/registration-mode
```

---

## 6. Столы

### Посмотреть столы и кто за ними

```bash
curl -b cookies.txt http://127.0.0.1:3001/api/tables
```

### Создать стол

```bash
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"name":"Raiser #3","smallBlind":5,"bigBlind":10,"maxSeats":6}' \
  http://127.0.0.1:3001/api/admin/tables
```

`maxSeats`: 2 (heads-up), 6 или 9. Закупка считается автоматически:
25–150 больших блайндов.

### Поставить на паузу или закрыть

```bash
curl -b cookies.txt -X PATCH -H "content-type: application/json" \
  -d '{"status":"paused"}' \
  http://127.0.0.1:3001/api/admin/tables/<TABLE_ID>/status

# статусы: open | paused | closed
```

### Освободить стол (все встают, стеки возвращаются в кошельки)

```bash
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"tableId":"<TABLE_ID>"}' \
  http://127.0.0.1:3001/api/admin/tables/clear
```

### Освободить сразу все столы

```bash
sudo systemctl stop club
cd /srv/poker && sudo -u club pnpm table:clear
sudo systemctl start club
```

### Посадить игрока за стол (от его имени)

```bash
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"amount":1000,"seatIndex":2}' \
  http://127.0.0.1:3001/api/tables/<TABLE_ID>/sit

# встать
curl -b cookies.txt -X POST http://127.0.0.1:3001/api/tables/<TABLE_ID>/stand

# пас и выход после раздачи
curl -b cookies.txt -X POST http://127.0.0.1:3001/api/tables/<TABLE_ID>/leave
```

---

## 7. Деньги и отчёты

```bash
# рейк: суммы, дни, столы
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/rake?days=30"

# общий отчёт за период
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/report?days=7"

# журнал аудита
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/audit"

# сводка по игрокам (балансы, роли)
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/players"

# живые метрики клуба (как на лобби)
curl -b cookies.txt "http://127.0.0.1:3001/api/live"
```

Проверка инварианта кошельков — см. раздел 3 (`wallet:audit`).

---

## 8. Рейтинг недели

```bash
# общий зачёт (кубки и таблица)
curl -b cookies.txt "http://127.0.0.1:3001/api/rating?period=all"

# конкретная неделя
curl -b cookies.txt "http://127.0.0.1:3001/api/rating?period=1"

# только призовой фонд текущей недели
curl -b cookies.txt "http://127.0.0.1:3001/api/rating/prize"

# выдать награды за неделю (фишки топ-3, билеты по местам, титулы)
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"week":1}' \
  http://127.0.0.1:3001/api/admin/rating/award

# сдвинуть начало нумерации недель
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"start":"2026-12-14"}' \
  http://127.0.0.1:3001/api/admin/rating/anchor
```

Минимум раздач для недельного зачёта — 100. Повторная выдача наград ничего
не дублирует.

---

## 9. Магазин и достижения

```bash
# витрина и балансы (билеты + фишки)
curl -b cookies.txt http://127.0.0.1:3001/api/shop

# купить товар от имени игрока
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"itemId":"banner_gold"}' \
  http://127.0.0.1:3001/api/shop/buy

# история покупок
curl -b cookies.txt http://127.0.0.1:3001/api/shop/purchases

# новые достижения игрока и отметка «показано»
curl -b cookies.txt http://127.0.0.1:3001/api/achievements/unseen
curl -b cookies.txt -X POST http://127.0.0.1:3001/api/achievements/seen
```

Товары сейчас: `banner_gold` (12 билетов), `trophy_blackberry` (15 билетов),
`nickname_change` (500 фишек).

---

## 10. База данных напрямую

Если база в PostgreSQL (как сейчас на сервере):

```bash
sudo -u postgres psql club_poker
```

Полезные запросы:

```sql
-- игроки и балансы
select u.nickname, u.role, w.balance
  from users u left join wallets w on w.user_id = u.id
 order by w.balance desc limit 20;

-- сверка: у кого баланс не равен сумме проводок
select u.nickname, w.balance, coalesce(sum(l.delta), 0) as ledger
  from users u
  left join wallets w on w.user_id = u.id
  left join ledger_entries l on l.user_id = u.id
 group by u.id, u.nickname, w.balance
having coalesce(w.balance,0) <> coalesce(sum(l.delta),0);

-- рейк за неделю
select sum(amount) from rake_entries where created_at > now() - interval '7 days';

-- сколько мест занято
select t.name, count(s.id) as seats
  from tables t left join table_seats s on s.table_id = t.id
 group by t.id, t.name;

-- кто за столом
select t.name, u.nickname, s.stack
  from table_seats s
  join tables t on t.id = s.table_id
  join users u on u.id = s.user_id
 order by t.name, s.seat_index;
```

Размеры таблиц:

```sql
select relname, pg_size_pretty(pg_total_relation_size(relid)) as size
  from pg_catalog.pg_statio_user_tables
 order by pg_total_relation_size(relid) desc limit 10;
```

---

## 11. Проверки и тесты

```bash
cd /srv/poker

# типы
sudo -u club pnpm -r typecheck

# все автотесты (65 проверок)
sudo -u club pnpm test

# по отдельности
sudo -u club pnpm test:money      # деньги и рейк
sudo -u club pnpm test:settle     # расчёт раздачи
sudo -u club pnpm test:rebuy      # докупка
sudo -u club pnpm test:rating     # рейтинг и достижения
sudo -u club pnpm test:backup     # резервные копии

# ручные проверки API (нужен запущенный сервер)
sudo -u club pnpm verify:auth
sudo -u club pnpm verify:wallet
sudo -u club pnpm verify:table
```

> Тесты используют базу в памяти и боевую не трогают.

---

## 12. Диагностика

| Симптом | Что смотреть |
|---|---|
| 502 на домене | `systemctl status club`, `journalctl -u club -n 50` |
| Страница есть, но «Нет связи» | `WEB_ORIGIN` в `.env` должен совпадать с доменом |
| Вход не работает | открывать только `https://`, cookie `secure` |
| Стол висит | `journalctl -u club -n 50`, проверить websocket в Caddy |
| `открытие базы PGlite…` | где-то запущен второй процесс — остановить |
| Порт занят | `ss -lptn 'sport = :3001'` |
| Диск полон | `df -h`, почистить `apps/server/backups` |

Быстрый сбор состояния:

```bash
systemctl status club --no-pager | head -5
curl -s localhost:3001/health
journalctl -u club -n 20 --no-pager
df -h / | tail -1
```

---

## 12а. PWA: проверка установки

```bash
# манифест и иконки отдаются
curl -s https://playpoker24.online/manifest.webmanifest | head -5
curl -s -o /dev/null -w "%{http_code}\n" https://playpoker24.online/icon-192.png

# service worker на месте
curl -s -o /dev/null -w "%{http_code}\n" https://playpoker24.online/sw.js
```

Установка: Chrome — иконка «Установить» в адресной строке; Android — меню →
«Добавить на главный экран»; iPhone — Поделиться → «На экран „Домой“».

После обновления сайта service worker подтянет новую версию сам: HTML
запрашивается из сети, у статики хеш в имени.

## 13. Чего делать нельзя

- **Запускать скрипты при работающем сервисе** — PGlite держит базу, а второй
  процесс может испортить данные. Сервер сам откажет, но лучше помнить.
- **Менять баланс напрямую в базе** — журнал перестанет сходиться. Только через
  `wallet/credit` и `wallet/debit`, иначе потом `wallet:audit`.
- **Продавать фишки за билеты** — фишка равна рублю, это печать денег.
- **Трогать `.env` без перезапуска** — изменения читаются только при старте.

---

## 14. Типовой день владельца

```bash
# утром: всё ли живо
ssh root@playpoker24.online
systemctl status club --no-pager | head -5
curl -s localhost:3001/health

# вчерашние деньги
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/rake?days=1"

# кто просил фишек — найдя ник
curl -b cookies.txt "http://127.0.0.1:3001/api/admin/users?query=Рысь"

# начислить
curl -b cookies.txt -X POST -H "content-type: application/json" \
  -d '{"userId":"<ID>","amount":5000,"note":"касса"}' \
  http://127.0.0.1:3001/api/admin/wallet/credit

# вечером: обновление, если было
cd /srv/poker && sudo bash deploy/deploy.sh
```
