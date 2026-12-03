// Скриншоты интерфейса для визуальной проверки (не часть продукта).
// Запуск: node scripts/shots.mjs  (нужны запущенные server и vite)
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:5173';
const OUT = 'shots';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const viewport = { width: 390, height: 844 };

async function open(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
}

async function login(page, nickname, password) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const ok = await page.evaluate(
    async ({ nickname, password }) => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname, password }),
      });
      return response.ok;
    },
    { nickname, password },
  );
  if (!ok) throw new Error(`login failed: ${nickname}`);
  await open(page);
}

// 1. Экран входа и регистрации
const ctxAuth = await browser.newContext({ viewport, deviceScaleFactor: 2 });
const pageAuth = await ctxAuth.newPage();
await open(pageAuth);
await pageAuth.screenshot({ path: `${OUT}/auth.png` });
await pageAuth.click('text=Регистрация');
await pageAuth.waitForTimeout(300);
await pageAuth.screenshot({ path: `${OUT}/auth-register.png` });
await ctxAuth.close();

// 2. Админ заходит и садится один — боты должны занять места
const ctxA = await browser.newContext({ viewport, deviceScaleFactor: 2 });
const pageA = await ctxA.newPage();
await login(pageA, 'e2e_admin', 'ClubPass123');

const names = await pageA.evaluate(async () => {
  const me = await (await fetch('/api/auth/me')).json();
  const found = await (await fetch('/api/admin/users?query=shot_player')).json();
  const other = found.users[0];
  const credit = (userId) =>
    fetch('/api/admin/wallet/credit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, amount: 5000, note: 'демо-начисление' }),
    });
  await credit(me.user.id);
  if (other) await credit(other.id);
  return { me: me.user.nickname, other: other?.nickname };
});

await open(pageA);
await pageA.screenshot({ path: `${OUT}/lobby-admin.png` });

const tableId = await pageA.evaluate(async () => {
  const list = await (await fetch('/api/tables')).json();
  return list.tables.find((table) => table.name === 'NL 5/10')?.id ?? null;
});
if (!tableId) throw new Error('стол NL 5/10 не найден');

const sit = (page, id) =>
  page.evaluate(
    async (tableId) => {
      const response = await fetch(`/api/tables/${tableId}/sit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amount: 1000 }),
      });
      return { ok: response.ok, body: await response.text() };
    },
    id,
  );

console.log('посадка админа:', await sit(pageA, tableId));
await open(pageA);
await pageA.waitForTimeout(6000);
await pageA.screenshot({ path: `${OUT}/table-bots.png` });

const botState = await pageA.evaluate(async (id) => {
  const view = (await (await fetch(`/api/tables/${id}`)).json()).view;
  return {
    seats: view.seats.filter((seat) => seat.userId).length,
    bots: view.seats.filter((seat) => seat.isBot).length,
    stage: view.stage,
    inHand: view.inHand,
  };
}, tableId);
console.log('стол с ботами:', botState);

// 3. Второй живой игрок — боты должны исчезнуть
const ctxB = await browser.newContext({ viewport, deviceScaleFactor: 2 });
const pageB = await ctxB.newPage();
await login(pageB, 'shot_player', 'shotpass123');
console.log('посадка второго:', await sit(pageB, tableId));

await open(pageA);

// Ждём, пока доиграется раздача ботов и они уйдут.
let evictedAt = null;
for (let step = 0; step < 30; step += 1) {
  await pageA.waitForTimeout(1500);
  const state = await pageA.evaluate(async (id) => {
    const view = (await (await fetch(`/api/tables/${id}`)).json()).view;
    return {
      seats: view.seats.filter((seat) => seat.userId).length,
      bots: view.seats.filter((seat) => seat.isBot).length,
      inHand: view.inHand,
    };
  }, tableId);

  if (state.bots === 0) {
    evictedAt = ((step + 1) * 1.5).toFixed(1);
    console.log('боты ушли через', evictedAt, 'с, мест:', state.seats);
    break;
  }
}
if (!evictedAt) console.log('боты НЕ ушли за 45 с');

await pageA.screenshot({ path: `${OUT}/table-humans.png` });

const humanState = await pageA.evaluate(async (id) => {
  const view = (await (await fetch(`/api/tables/${id}`)).json()).view;
  return {
    seats: view.seats.filter((seat) => seat.userId).length,
    bots: view.seats.filter((seat) => seat.isBot).length,
    inHand: view.inHand,
  };
}, tableId);
console.log('стол с двумя людьми:', humanState);

console.log('готово', names);
await browser.close();
