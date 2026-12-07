# Сброс данных перед стартом

Сценарий: показать заказчику клуб с живой статистикой, получить одобрение и
при нём обнулить всё, начав регистрировать людей.

Делать это лучше **кнопками в админке**: они дополнительно сбрасывают столы из
памяти процесса. SQL-команды ниже — для аварийного случая, когда админка
недоступна.

> Перед любым сбросом снимите резервную копию: админка → «Бэкапы» →
> «Создать копию». Откат: `pnpm restore -- <файл> --yes`.

## Кнопки в админке

Раздел **«Сброс»** (виден только супер-админу). Каждое действие требует
написать слово `СБРОС`.

| Кнопка | Что делает | Что остаётся |
|---|---|---|
| Обнулить кошельки | освобождает столы, пишет компенсирующие проводки, балансы → 0 | профили, история, достижения, билеты |
| Обнулить достижения | удаляет выданные достижения | всё остальное |
| Обнулить статистику раздач | удаляет руки, рейк, нокауты, награды недель, освобождает столы | игроки, кошельки, достижения, билеты |
| Полный сброс клуба | удаляет игроков, историю, достижения, билеты, покупки, инвайты, турниры | только супер-админы, столы, настройки |

## Команды на сервере

Выполняются при **остановленном** сервисе (PGlite в проде не используется, но
так безопаснее):

```bash
sudo systemctl stop club
sudo -u postgres psql club_poker
```

### 1. Обнулить кошельки

```sql
begin;

delete from table_seats;
delete from table_waitlist;

insert into ledger_entries (user_id, delta, balance_after, reason, note)
select user_id, -balance, 0, 'admin_adjustment', 'обнуление кошельков'
  from wallets
 where balance <> 0;

update wallets set balance = 0, updated_at = now();

commit;
```

Журнал append-only — балансы обнуляются проводками, а не правкой истории.
Проверка: `select sum(delta) from ledger_entries;` должно быть `0`.

### 2. Обнулить достижения

```sql
delete from achievements;
```

### 3. Обнулить статистику раздач

```sql
begin;

truncate table
  hand_events, rake_entries, knockouts, hand_players, hands, rating_awards
restart identity cascade;

delete from table_seats;
delete from cup_holders;

commit;
```

### 4. Полный сброс

```sql
begin;

truncate table
  hand_events, rake_entries, knockouts, hand_players, hands,
  rating_awards, achievements, ticket_entries, shop_purchases,
  cup_holders, invites, table_seats, table_waitlist,
  ledger_entries
restart identity cascade;

-- турниры построчно: у столов FK на турниры, TRUNCATE ... CASCADE снёс бы кэш-столы
delete from tournament_entries;
delete from tournament_seats;
delete from tournaments;

delete from users where role <> 'super_admin';
update wallets set balance = 0, updated_at = now();

commit;
```

После:

```bash
sudo systemctl start club
curl -s http://127.0.0.1:3001/health
```

## Что проверить после сброса

```bash
# кошельки и столы пусты
psql club_poker -c "select (select sum(balance) from wallets) as wallets, (select count(*) from table_seats) as seats"

# история пуста
psql club_poker -c "select (select count(*) from hands) as hands, (select count(*) from achievements) as achievements"

# вход супер-админа работает
curl -s -X POST http://127.0.0.1:3001/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"nickname":"ВАШ_НИК","password":"ВАШ_ПАРОЛЬ"}'
```

## Что нельзя делать

- `truncate tournaments cascade` — снесёт все столы, потому что у `tables`
  есть внешний ключ на турниры;
- удалять `users` до очистки `ledger_entries` — FK `restrict` не даст;
- править `ledger_entries` и `hand_events` обычными `DELETE`/`UPDATE` —
  сработает защита append-only.
