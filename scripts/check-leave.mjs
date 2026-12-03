const BASE = 'http://127.0.0.1:3001';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
});
const cookie = login.headers.getSetCookie()[0].split(';')[0];
const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { cookie } })).json();
await fetch(`${BASE}/api/admin/wallet/credit`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ userId: me.user.id, amount: 5000, note: 'тест выхода' }),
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
const started = await fetch(`${BASE}/api/tables/${id}/start`, { method: 'POST', headers: { cookie } });
console.log('старт раздачи:', started.status);

const leave = await fetch(`${BASE}/api/tables/${id}/leave`, { method: 'POST', headers: { cookie } });
console.log('выход во время раздачи:', leave.status);

for (let step = 0; step < 50; step += 1) {
  await new Promise((r) => setTimeout(r, 1500));
  const list = await (await fetch(`${BASE}/api/tables`, { headers: { cookie } })).json();
  if (!list.myTable) { console.log(`место освобождено через ${(step + 1) * 1.5} с, в лобби`); break; }
  if (step === 19) console.log('место не освободилось');
}

await fetch(`${BASE}/api/admin/tables/${id}/status`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ status: 'closed' }),
});
