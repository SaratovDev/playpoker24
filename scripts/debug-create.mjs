const BASE = 'http://127.0.0.1:3001';
const health = await fetch(`${BASE}/health`);
console.log('health', health.status);
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
});
console.log('login', login.status);
const cookie = login.headers.getSetCookie()[0].split(';')[0];
const me = await (await fetch(`${BASE}/api/auth/me`, { headers: { cookie } })).json();
console.log('role', me.user?.role);
const created = await fetch(`${BASE}/api/admin/tables`, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ name: `NL 5/10 ${Date.now().toString(36).slice(-8)}`, smallBlind: 5, bigBlind: 10, maxSeats: 6 }),
});
console.log('create', created.status, (await created.text()).slice(0, 200));
