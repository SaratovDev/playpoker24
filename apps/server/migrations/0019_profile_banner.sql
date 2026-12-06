-- Стенка профиля: цвет выбирает сам игрок. Уникальные стенки — позже в магазине.
alter table users add column if not exists banner_color text not null default 'burgundy';
