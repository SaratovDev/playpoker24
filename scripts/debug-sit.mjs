const BASE = 'http://127.0.0.1:3001';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
});
const cookie = login.headers.getSetCookie()[0].split(';')[0];
const list = await (await fetch(`${BASE}/api/tables`, { headers: { cookie } })).json();
console.log('tables:', list.tables.map((t) => `${t.name} ${t.seated}/${t.maxSeats}`), 'myTable:', list.myTable);
const table = list.tables.find((t) => t.name === 'NL 5/10');
const sit = await fetch(`${BASE}/api/tables/${table.id}/sit`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ amount: 1000 }),
});
console.log('sit:', sit.status, await sit.text());
