// Проверка: открываем стол как наблюдатель, боты должны сесть и начать играть.
import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:5173';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
const login = await page.evaluate(async () => {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
  });
  return response.ok;
});
console.log('вход наблюдателя:', login);

const tableId = await page.evaluate(async () => {
  const list = await (await fetch('/api/tables')).json();
  return list.tables.find((table) => table.name === 'NL 5/10')?.id ?? null;
});
console.log('стол:', tableId);

// Открываем карточку стола без посадки — так сработает синхронизация ботов.
await page.evaluate(async (id) => {
  const socketMod = await import('/src/socket.ts');
  const socket = socketMod.getSocket();
  socket.emit('table:subscribe', { tableId: id });
}, tableId);

for (let step = 0; step < 12; step += 1) {
  await page.waitForTimeout(1500);
  const state = await page.evaluate(async (id) => {
    const view = (await (await fetch(`/api/tables/${id}`)).json()).view;
    return {
      seats: view.seats.filter((seat) => seat.userId).length,
      bots: view.seats.filter((seat) => seat.isBot).length,
      inHand: view.inHand,
      stage: view.stage,
    };
  }, tableId);
  console.log(`t=${((step + 1) * 1.5).toFixed(1)}s`, state);
  if (state.bots > 0 && state.inHand) break;
}

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.evaluate(async (id) => {
  const socketMod = await import('/src/socket.ts');
  socketMod.getSocket().emit('table:subscribe', { tableId: id });
}, tableId);
await page.waitForTimeout(3500);
await page.screenshot({ path: 'shots/table-bots-live.png' });

await context.close();
await browser.close();
console.log('готово');
