// Проверка мобильной вёрстки стола на двух размерах экрана.
import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:5173';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await chromium.launch({ executablePath: EDGE, headless: true });

async function shot(width, height, name) {
  const context = await browser.newContext({
    viewport: { width, height },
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

  const seated = await page.evaluate(async () => {
    const me = await (await fetch('/api/auth/me')).json();
    await fetch('/api/admin/wallet/credit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'стенд вёрстки' }),
    });
    const list = await (await fetch('/api/tables')).json();
    if (list.myTable) return list.myTable.tableId;
    const table = list.tables.find((row) => row.name === 'NL 5/10');
    const response = await fetch(`/api/tables/${table.id}/sit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 1000 }),
    });
    return response.ok ? table.id : null;
  });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  // Автоход, чтобы раздача дошла до флопа/тёрна
  await page.evaluate(async (tableId) => {
    const me = await (await fetch('/api/auth/me')).json();
    const mod = await import('/src/socket.ts');
    const socket = mod.getSocket();
    socket.emit('table:subscribe', { tableId });
    socket.on('table:state', (payload) => {
      window.__state = payload;
      const view = payload.view;
      if (view.actor !== me.user.id) return;
      const check = view.actions.find((option) => option.type === 'check');
      const call = view.actions.find((option) => option.type === 'call');
      const action = check ? { type: 'check' } : call ? { type: 'call', amount: call.amount } : null;
      if (action) {
        socket.emit('table:action', { tableId, action, expectedVersion: view.version }, () => {});
      }
    });
  }, seated);

  for (let step = 0; step < 40; step += 1) {
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => window.__state ?? null);
    if (!state) continue;
    if (state.view.inHand && (state.view.board.flop?.length ?? 0) > 0) break;
  }

  await page.screenshot({ path: `shots/${name}.png` });

  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollHeight > window.innerHeight + 2,
    docHeight: document.documentElement.scrollHeight,
    viewport: window.innerHeight,
  }));
  console.log(name, 'переполнение:', overflow);

  await page.evaluate(async () => {
    const list = await (await fetch('/api/tables')).json();
    if (list.myTable) {
      await fetch(`/api/tables/${list.myTable.tableId}/stand`, { method: 'POST' });
    }
  });

  await context.close();
}

await shot(390, 844, 'table-phone');
await shot(360, 640, 'table-small');

await browser.close();
console.log('готово');
