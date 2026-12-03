const BASE = 'http://127.0.0.1:3001';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
});
const cookie = login.headers.getSetCookie()[0].split(';')[0];
const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { cookie } })).json();
await fetch(`${BASE}/api/admin/wallet/credit`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'diag' }),
});
const stamp = Date.now().toString(36).slice(-8);
const created = await (await fetch(`${BASE}/api/admin/tables`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ name: `NL 5/10 ${stamp}`, smallBlind: 5, bigBlind: 10, maxSeats: 6 }),
})).json();
const id = created.table.id;
await fetch(`${BASE}/api/tables/${id}/sit`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ amount: 1000 }),
});
await fetch(`${BASE}/api/tables/${id}/start`, { method: 'POST', headers: { cookie } });
const leave = await fetch(`${BASE}/api/tables/${id}/leave`, { method: 'POST', headers: { cookie } });
console.log('leave', leave.status, await leave.text());

for (let step = 0; step < 20; step += 1) {
  await new Promise((r) => setTimeout(r, 2000));
  const view = (await (await fetch(`${BASE}/api/tables/${id}`, { headers: { cookie } })).json()).view;
  const meSeat = view.seats.find((s) => s.isSelf);
  console.log(`t=${(step + 1) * 2}s вРаздаче=${view.inHand} стадия=${view.stage} актор=${view.actor ? 'есть' : 'нет'} моёМесто=${meSeat ? meSeat.stack : 'нет'}`);
  if (!meSeat) { console.log('место освобождено'); break; }
}
await fetch(`${BASE}/api/admin/tables/${id}/status`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ status: 'closed' }),
});
