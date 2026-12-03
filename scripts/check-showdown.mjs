// Проверка: рубашки соперников, вскрытие карт, подсветка победителя.
// Работает на отдельном временном столе, чтобы не мешать живой игре.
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
    body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'стенд для проверки' }),
  });

  const stamp = Date.now().toString(36).slice(-8);
  const created = await fetch('/api/admin/tables', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `NL 5/10 ${stamp}`, smallBlind: 5, bigBlind: 10, maxSeats: 6 }),
  });
  const data = await created.json();
  const id = data.table.id;
  const sit = await fetch(`/api/tables/${id}/sit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: 1000 }),
  });
  console.log('temp table', id, 'sit', sit.status);
  return id;
});
console.log('временный стол:', tableId);

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);

await page.evaluate(async (id) => {
  const me = await (await fetch('/api/auth/me')).json();
  const mod = await import('/src/socket.ts');
  const socket = mod.getSocket();

  socket.emit('table:subscribe', { tableId: id });
  socket.on('table:state', (payload) => {
    window.__state = payload;
    const view = payload.view;
    if (view.actor !== me.user.id) return;
    const check = view.actions.find((option) => option.type === 'check');
    const call = view.actions.find((option) => option.type === 'call');
    const action = check ? { type: 'check' } : call ? { type: 'call', amount: call.amount } : null;
    if (action) {
      socket.emit('table:action', { tableId: id, action, expectedVersion: view.version }, () => {});
    }
  });
}, tableId);

let backShot = false;
let showdownShot = false;

for (let step = 0; step < 150; step += 1) {
  await page.waitForTimeout(400);
  const state = await page.evaluate(() => window.__state ?? null);
  if (!state) continue;

  const view = state.view;

  if (!backShot && view.inHand && view.stage !== 'preflop') {
    await page.screenshot({ path: 'shots/table-street.png' });
    backShot = true;
    console.log('сняли улицу:', view.stage);
  }

  if (!showdownShot && !view.inHand && state.lastHand?.showdown) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'shots/table-showdown.png' });
    showdownShot = true;
    console.log(
      'шоудаун: вскрыто рук',
      Object.keys(state.lastHand.revealed ?? {}).length,
      '| победителей',
      state.lastHand.payouts.length,
    );
  }

  // Следующая раздача: вскрытые карты прошлой руки не должны висеть
  if (showdownShot && view.inHand) {
    await page.waitForTimeout(200);
    await page.screenshot({ path: 'shots/table-next-hand.png' });
    const revealedCount = Object.keys(view.revealed ?? {}).length;
    console.log('новая раздача: вскрытых карт в срезе', revealedCount, '| карт у себя', view.holeCards?.length ?? 0);
    break;
  }
}

await page.evaluate(async (id) => {
  await fetch(`/api/tables/${id}/stand`, { method: 'POST' });
  await fetch(`/api/admin/tables/${id}/status`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'closed' }),
  });
}, tableId);

console.log('временный стол закрыт');
await context.close();
await browser.close();
