-- Monster Winrate больше не продаётся: фишка выдаётся за винрейт.
--
-- Условие: 10 000 раздач и винрейт 60%. Выдаётся автоматически после раздачи,
-- вместе с достижением «Monster Winrate».

update shop_items set active = false where id = 'trophy_blackberry';
