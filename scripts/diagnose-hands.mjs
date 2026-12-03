// Диагностика: доходим ли мы до флопа, если играем за человека.
import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:5173';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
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
    body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'диагностика' }),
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
await page.waitForTimeout(1000);

await page.evaluate(async (id) => {
  const me = await (await fetch('/api/auth/me')).json();
  const mod = await import('/src/socket.ts');
  const socket = mod.getSocket();
  window.__trace = [];

  socket.emit('table:subscribe', { tableId: id });
  socket.on('table:state', (payload) => {
    const view = payload.view;
    window.__trace.push({
      stage: view.stage,
      inHand: view.inHand,
      board: (view.board.flop?.length ?? 0) + (view.board.turn ? 1 : 0) + (view.board.river ? 1 : 0),
      actor: view.seats.find((s) => s.userId === view.actor)?.nickname ?? null,
      pot: view.potTotal,
      me: view.actor === me.user.id,
      hole: view.holeCards?.length ?? 0,
    });

    if (view.actor !== me.user.id) return;
    const raise = view.actions.find((o) => o.type === 'raise' || o.type === 'bet');
    const check = view.actions.find((o) => o.type === 'check');
    const call = view.actions.find((o) => o.type === 'call');

    // Играем как человек: опен 2.5 ББ префлоп, дальше чек/колл
    let action = null;
    if (view.stage === 'preflop' && raise && view.potTotal <= view.table.bigBlind * 2.6) {
      const target = Math.max(raise.min ?? 0, Math.round(view.table.bigBlind * 2.5));
      action = { type: raise.type, amount: Math.min(target, raise.max ?? target) };
    } else if (check) {
      action = { type: 'check' };
    } else if (call) {
      action = { type: 'call', amount: call.amount };
    } else if (raise) {
      action = { type: raise.type, amount: raise.min };
    }

    if (action) {
      socket.emit('table:action', { tableId: id, action, expectedVersion: view.version }, (ack) => {
        window.__trace.push({ ack: ack?.ok === true ? 'ok' : ack?.error });
      });
    }
  });
}, tableId);

await page.waitForTimeout(45000);

const trace = await page.evaluate(() => window.__trace);
const hands = [];
let current = null;

for (const entry of trace) {
  if (entry.stage === undefined && entry.ack) {
    if (current) current.acks.push(entry.ack);
    continue;
  }
  if (entry.inHand) {
    if (!current) current = { stages: new Set(), maxBoard: 0, acks: [], pot: 0 };
    current.stages.add(entry.stage);
    current.maxBoard = Math.max(current.maxBoard, entry.board);
    current.pot = Math.max(current.pot, entry.pot);
  } else if (current) {
    hands.push(current);
    current = null;
  }
}

console.log('раздач наблюдено:', hands.length);
for (const [index, hand] of hands.entries()) {
  console.log(
    `  #${index + 1}: улицы [${[...hand.stages].join(', ')}], карт на борде ${hand.maxBoard}, банк до ${hand.pot}, ответы [${hand.acks.join(',')}]`,
  );
}
console.log('до флопа дошли:', hands.filter((h) => h.maxBoard >= 3).length, 'из', hands.length);

await page.evaluate(async (id) => {
  const list = await (await fetch('/api/tables')).json();
  if (list.myTable) await fetch(`/api/tables/${list.myTable.tableId}/stand`, { method: 'POST' });
  await fetch(`/api/admin/tables/${id}/status`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'closed' }),
  });
}, tableId);

await context.close();
await browser.close();
