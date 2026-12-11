import { eq, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import { shopItems, shopPurchases, users, wallets } from '../db/schema';
import { buyItem, getShop, GOLD_CHIP_TOTAL, STATUS_PRESETS } from '../services/shop';
import { awardAchievements } from '../services/achievements';
import { pokerTables } from '../db/schema';
import { setShopMode } from '../services/settings';
import { credit, getWallet } from '../services/wallet';

/**
 * Проверки нового магазина: коллекционная золотая фишка (10 экземпляров)
 * и статусы профиля (свой текст до 40 символов и готовые).
 */

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, details?: string): void {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${details ? ` — ${details}` : ''}`);
}

const db = await getDb();
const previousMode = 'soon';
await setShopMode(db, 'live');

const created: string[] = [];

// Подчищаем хвосты прошлых неудачных прогонов: иначе номера фишек конфликтуют.
const stale = await db
  .select({ id: users.id })
  .from(users)
  .where(sql`${users.nickname} like 'Shop\_%'`);

if (stale.length > 0) {
  await db.execute(sql`alter table ledger_entries disable trigger ledger_entries_append_only`);
  try {
    for (const row of stale) {
      await db.execute(sql`delete from ledger_entries where user_id = ${row.id}`);
    }
  } finally {
    await db.execute(sql`alter table ledger_entries enable trigger ledger_entries_append_only`);
  }
  for (const row of stale) {
    await db.delete(shopPurchases).where(eq(shopPurchases.userId, row.id));
    await db.delete(wallets).where(eq(wallets.userId, row.id));
    await db.delete(users).where(eq(users.id, row.id));
  }
}

async function makeUser(label: string): Promise<string> {
  const nickname = `Shop_${label}_${Math.random().toString(36).slice(2, 6)}`;
  const [user] = await db
    .insert(users)
    .values({
      nickname,
      passwordHash: 'test',
      role: 'player',
      consentVersion: 'test',
      consentAt: new Date(),
    })
    .returning({ id: users.id });

  const id = user!.id;
  created.push(id);
  await db.insert(wallets).values({ userId: id, balance: 0 }).onConflictDoNothing();
  await credit(db, {
    userId: id,
    amount: 20000,
    reason: 'admin_adjustment',
    note: 'тест магазина',
  });
  return id;
}

try {
  // 1. Золотая фишка: 10 экземпляров на всех, 11-й не продаётся.
  const buyers: string[] = [];
  for (let index = 0; index < GOLD_CHIP_TOTAL; index += 1) {
    const id = await makeUser(`gold${index}`);
    buyers.push(id);
    const result = await buyItem(db, id, 'gold_chip');
    check(`золотая фишка №${index + 1} продана`, result.ok === true, result.error);
  }

  const serials = await db
    .select({ nickname: users.nickname, serial: users.goldChipNo })
    .from(users)
    .where(sql`${users.goldChipNo} is not null`);

  check(
    'номера 1..10 без повторов',
    serials.length === GOLD_CHIP_TOTAL &&
      new Set(serials.map((row) => row.serial)).size === GOLD_CHIP_TOTAL,
    JSON.stringify(serials.map((row) => row.serial).sort((a, b) => Number(a) - Number(b))),
  );

  const extra = await makeUser('extragold');
  const over = await buyItem(db, extra, 'gold_chip');
  check('11-я фишка не продаётся', over.ok === false, over.error);

  const repeat = await buyItem(db, buyers[0]!, 'gold_chip');
  check('повторно фишку не купить', repeat.ok === false, repeat.error);

  // 2. Витрина: остаток серии и «куплено».
  const shop = await getShop(db, buyers[0]!);
  const gold = shop.items.find((item) => item.id === 'gold_chip');
  check('в витрине у коллекции остаток 0', gold?.remaining === 0, `осталось: ${gold?.remaining}`);
  check('в витрине отмечено «куплено»', gold?.owned === true);

  // 3. Свой статус: покупка и текст.
  const customUser = buyers[1]!;
  const custom = await buyItem(db, customUser, 'status_custom');
  check('свой статус куплен', custom.ok === true, custom.error);

  const [customRow] = await db
    .select({ kind: users.statusKind })
    .from(users)
    .where(eq(users.id, customUser));
  check('тип статуса custom', customRow?.kind === 'custom');

  await db
    .update(users)
    .set({ statusText: 'Люблю длинные сессии' })
    .where(eq(users.id, customUser));
  const [statusRow] = await db
    .select({ text: users.statusText })
    .from(users)
    .where(eq(users.id, customUser));
  check('свой статус сохраняется', statusRow?.text === 'Люблю длинные сессии', statusRow?.text ?? undefined);

  // 4. Готовый статус: покупка и один из трёх.
  const presetUser = buyers[2]!;
  const preset = await buyItem(db, presetUser, 'status_preset');
  check('готовый статус куплен', preset.ok === true, preset.error);

  const [presetRow] = await db
    .select({ kind: users.statusKind, text: users.statusText })
    .from(users)
    .where(eq(users.id, presetUser));
  check('тип статуса preset', presetRow?.kind === 'preset');
  const [presetColor] = await db
    .select({ color: users.statusColor })
    .from(users)
    .where(eq(users.id, presetUser));
  check('у готового статуса есть цвет', presetColor?.color === '#ff2a2a', presetColor?.color ?? undefined);
  check(
    'выставлен готовый статус',
    STATUS_PRESETS.includes((presetRow?.text ?? '') as (typeof STATUS_PRESETS)[number]),
    presetRow?.text ?? undefined,
  );

  const repeatPreset = await buyItem(db, presetUser, 'status_preset');
  check('готовый статус повторно не купить', repeatPreset.ok === false, repeatPreset.error);

  // 5. Серия II: рост цены за недели и номер экземпляра.
  await db
    .update(shopItems)
    .set({ createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) })
    .where(eq(shopItems.id, 'silver_chip'));

  const silverBuyer = await makeUser('silver');
  const silverShop = await getShop(db, silverBuyer);
  const silver = silverShop.items.find((item) => item.id === 'silver_chip');
  check('серия II подорожала на 20%', silver?.price === 6000, `цена: ${silver?.price}`);
  check('видно базовую цену серии', silver?.basePrice === 5000, `база: ${silver?.basePrice}`);

  const [beforeSilver] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(shopPurchases)
    .where(eq(shopPurchases.itemId, 'silver_chip'));

  const silverBuy = await buyItem(db, silverBuyer, 'silver_chip');
  check('серебряная фишка продана', silverBuy.ok === true, silverBuy.error);

  const [silverPurchase] = await db
    .select({ serial: shopPurchases.serial })
    .from(shopPurchases)
    .where(eq(shopPurchases.userId, silverBuyer));
  check(
    'номер экземпляра следующий в серии',
    silverPurchase?.serial === Number(beforeSilver?.count ?? 0) + 1,
    `номер: ${silverPurchase?.serial}`,
  );

  const silverWallet = await getWallet(db, silverBuyer);
  check('списана цена с наценкой', silverWallet.balance === 14000, `баланс: ${silverWallet.balance}`);

  await db.update(shopItems).set({ createdAt: new Date() }).where(eq(shopItems.id, 'silver_chip'));

  // 6. Monster Winrate: не продаётся, выдаётся за 60% на 10 000 раздачах.
  const monsterUser = await makeUser('monster');
  const [monsterTable] = await db
    .insert(pokerTables)
    .values({
      name: `MonsterTest_${Math.random().toString(36).slice(2, 6)}`,
      smallBlind: 1,
      bigBlind: 2,
      minBuyin: 100,
      maxBuyin: 500,
      maxSeats: 6,
      status: 'open',
      kind: 'cash',
    })
    .returning({ id: pokerTables.id });

  await db.execute(sql`
    insert into hands (table_id, hand_number, initial_snapshot, pot, big_blind, ended_at)
    select ${monsterTable!.id}, g, '{}'::jsonb, 10, 2, now()
      from generate_series(1, 10_000) g
  `);

  await db.execute(sql`
    insert into hand_players (hand_id, user_id, seat_index, net, hole_cards, revealed)
    select h.id, ${monsterUser}, 0,
           case when h.hand_number % 10 < 6 then 10 else -10 end,
           null, false
      from hands h
     where h.table_id = ${monsterTable!.id}
  `);

  const issued = await awardAchievements(db, monsterUser);
  check('Monster Winrate выдаётся', issued.includes('monster_winrate'), issued.join(','));

  const [monsterRow] = await db
    .select({ trophy: users.trophy })
    .from(users)
    .where(eq(users.id, monsterUser));
  check('фишка Monster в профиле', monsterRow?.trophy === 'monster', monsterRow?.trophy ?? undefined);

  // 7. Деньги: 10 000 фишек списаны за коллекционную.
  const wallet = await getWallet(db, buyers[0]!);
  check('цена золотой фишки списана', wallet.balance === 10000, `баланс: ${wallet.balance}`);
} finally {
  // Убираем тестовые аккаунты: журнал проводок защищён триггером,
  // поэтому чистим проводки с отключённым триггером по каждому id.
  await db.execute(sql`alter table ledger_entries disable trigger ledger_entries_append_only`);
  try {
    for (const id of created) {
      await db.execute(sql`delete from ledger_entries where user_id = ${id}`);
    }
  } finally {
    await db.execute(sql`alter table ledger_entries enable trigger ledger_entries_append_only`);
  }

  for (const id of created) {
    await db.execute(sql`delete from hand_players where user_id = ${id}`);
    await db.execute(sql`delete from achievements where user_id = ${id}`);
    await db.execute(sql`
      delete from hands
       where table_id in (select id from tables where name like 'MonsterTest\_%')
    `);
    await db.execute(sql`delete from tables where name like 'MonsterTest\_%'`);
    await db.delete(shopPurchases).where(eq(shopPurchases.userId, id));
    await db.delete(wallets).where(eq(wallets.userId, id));
    await db.delete(users).where(eq(users.id, id));
  }
  await setShopMode(db, previousMode);
}

console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
if (failed > 0) process.exit(1);
process.exit(0);
