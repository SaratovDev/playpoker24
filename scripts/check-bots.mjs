const BASE = 'http://127.0.0.1:3001';

async function main() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname: 'e2e_admin', password: 'ClubPass123' }),
  });
  const cookie = login.headers.getSetCookie?.()[0]?.split(';')[0] ?? '';
  const list = await (await fetch(`${BASE}/api/tables`, { headers: { cookie } })).json();
  const table = list.tables.find((t) => t.name === 'NL 5/10');

  for (let step = 0; step < 20; step += 1) {
    const view = (await (await fetch(`${BASE}/api/tables/${table.id}`, { headers: { cookie } })).json()).view;
    const seats = view.seats.filter((s) => s.userId).length;
    const bots = view.seats.filter((s) => s.isBot).length;
    console.log(`t=${step * 3}s сидят=${seats} ботов=${bots} вРаздаче=${view.inHand}`);
    if (bots === 0) { console.log('боты ушли'); return; }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log('боты остались');
}

main().catch((e) => { console.error(e); process.exit(1); });
