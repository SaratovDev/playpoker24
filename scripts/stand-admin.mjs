const BASE = 'http://127.0.0.1:3001';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
});
const cookie = login.headers.getSetCookie()[0].split(';')[0];

for (let step = 0; step < 40; step += 1) {
  const list = await (await fetch(`${BASE}/api/tables`, { headers: { cookie } })).json();
  if (!list.myTable) { console.log('админ вне стола'); break; }
  const stand = await fetch(`${BASE}/api/tables/${list.myTable.tableId}/stand`, { method: 'POST', headers: { cookie } });
  console.log(`попытка ${step + 1}: ${stand.status}`);
  if (stand.ok) break;
  await new Promise((r) => setTimeout(r, 2000));
}

const final = await (await fetch(`${BASE}/api/tables`, { headers: { cookie } })).json();
for (const table of final.tables) {
  const view = (await (await fetch(`${BASE}/api/tables/${table.id}`, { headers: { cookie } })).json()).view;
  console.log(`${table.name}: ${view.seats.filter((s) => s.userId).length}/${table.maxSeats} занято, ботов ${view.seats.filter((s) => s.isBot).length}`);
}
