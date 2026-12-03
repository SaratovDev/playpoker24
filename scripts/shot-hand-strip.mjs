// Проверка полосы своих карт на отдельном столе.
import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:5173';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({
  viewport: { width: Number(process.env.W ?? 390), height: Number(process.env.H ?? 844) },
  deviceScaleFactor: 2,
});
const page = await context.newPage();

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.evaluate(async () => {
  await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
  });
});

const tableId = await page.evaluate(async () => {
  const me = await (await fetch('/api/auth/me')).json();
  await fetch('/api/admin/wallet/credit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'стенд вёрстки' }),
  });
  const stamp = Date.now().toString(36).slice(-8);
  const created = await fetch('/api/admin/tables', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `NL 5/10 ${stamp}`, smallBlind: 5, bigBlind: 10, maxSeats: 6 }),
  });
  const data = await created.json();
  await fetch(`/api/tables/${data.table.id}/sit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: 1000 }),
  });
  return data.table.id;
});

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);

await page.evaluate(async (id) => {
  const mod = await import('/src/socket.ts');
  const socket = mod.getSocket();
  socket.emit('table:subscribe', { tableId: id });
  socket.on('table:state', (payload) => {
    window.__state = payload;
  });
}, tableId);

let shot = false;
for (let step = 0; step < 40; step += 1) {
  await page.waitForTimeout(400);
  const state = await page.evaluate(() => window.__state ?? null);
  if (!state) continue;
  if ((state.view.holeCards?.length ?? 0) === 2 && state.view.inHand) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'shots/table-hand-strip.png' });
    shot = true;
    console.log('сняли раздачу, карт:', state.view.holeCards.length);
    break;
  }
}
if (!shot) console.log('не дождались своих карт');

await page.evaluate(async (id) => {
  await fetch(`/api/admin/tables/${id}/status`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'closed' }),
  });
}, tableId);

await context.close();
await browser.close();
console.log('готово');
