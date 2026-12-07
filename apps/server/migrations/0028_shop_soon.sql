-- Витрина магазина: тестовые шуточные товары и режим «скоро откроемся».
--
-- Магазин пока в разработке: покупки выключены флагом shop_mode, но витрину
-- уже можно показывать. Когда всё будет готово, режим переключается на live
-- без миграций — через админку или SQL.

insert into settings (key, value)
values ('shop_mode', '{"mode":"soon"}'::jsonb)
on conflict (key) do nothing;

insert into shop_items (id, title, description, price, kind, currency, payload, limit_per_week, sort_order, active, scene)
values
  (
    'joke_gold_chip',
    'Золотая фишка',
    'Ничего не делает, но выглядит дорого. Идеально для тех, кто любит блеск.',
    10,
    'cosmetic',
    'tickets',
    '{"cosmetic":"gold_chip"}'::jsonb,
    1,
    110,
    true,
    '{"face":["GOLD","CHIP"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"GOLD CHIP","accent":"#e9d3a0","velvet":"#3b0816"}'::jsonb
  ),
  (
    'joke_dealer_hat',
    'Шляпа дилера',
    'Для тех, кто раздаёт уверенно. Карты не подсказывает, но статус держит.',
    7,
    'cosmetic',
    'tickets',
    '{"cosmetic":"dealer_hat"}'::jsonb,
    1,
    120,
    true,
    '{"face":["DEALER","HAT"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"DEALER HAT","accent":"#41ba41","velvet":"#0b2a18"}'::jsonb
  ),
  (
    'joke_mug',
    'Кружка клуба',
    'Чай после бэд-бита. Не лечит дисперсию, но согревает.',
    5,
    'cosmetic',
    'tickets',
    '{"cosmetic":"mug"}'::jsonb,
    1,
    130,
    true,
    '{"face":["CLUB","MUG"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"CLUB MUG","accent":"#8ac6ff","velvet":"#0b1a2a"}'::jsonb
  ),
  (
    'joke_flamingo',
    'Фламинго удачи',
    'Стоит на столе и приносит... что-то. Наука пока молчит.',
    12,
    'cosmetic',
    'tickets',
    '{"cosmetic":"flamingo"}'::jsonb,
    1,
    140,
    true,
    '{"face":["LUCKY","FLAMINGO"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"LUCKY FLAMINGO","accent":"#ff7ab6","velvet":"#2a0b1a"}'::jsonb
  ),
  (
    'joke_cap',
    'Кепка Check-Check',
    'Козырь не гарантирован. Кепка — да.',
    8,
    'cosmetic',
    'tickets',
    '{"cosmetic":"cap"}'::jsonb,
    1,
    150,
    true,
    '{"face":["CHECK","CAP"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"CHECK CAP","accent":"#ffd166","velvet":"#2a220b"}'::jsonb
  ),
  (
    'joke_sticker',
    'Наклейка на ноутбук',
    'Чтобы соперники знали, что вы серьёзно настроены.',
    3,
    'cosmetic',
    'tickets',
    '{"cosmetic":"sticker"}'::jsonb,
    1,
    160,
    true,
    '{"face":["CLUB","STICKER"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"STICKER","accent":"#b388ff","velvet":"#1a0b2a"}'::jsonb
  ),
  (
    'joke_title',
    'Титул «Шутник»',
    'Плашка в профиле для тех, кто смеётся даже на ривере. Особенно на ривере.',
    15,
    'cosmetic',
    'tickets',
    '{"cosmetic":"title_joker"}'::jsonb,
    1,
    170,
    true,
    '{"face":["JOKER","TITLE"],"back":"Saratov","rim":"CHECK-CHECK","engraving":"JOKER TITLE","accent":"#ff6b6b","velvet":"#2a0b0b"}'::jsonb
  )
on conflict (id) do nothing;
