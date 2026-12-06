/**
 * Автотесты резервных копий.
 *
 * Копия проверяется так же, как в жизни: снимаем снимок, разворачиваем его
 * в отдельный каталог и открываем как настоящую базу. Отдельно проверяем,
 * что тест ловит битую копию и несовпадение чисел — иначе «проверка
 * восстановления» была бы ритуалом без содержания.
 *
 * Запуск: pnpm --filter @club/server test:backup
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { users } from '../db/schema';
import {
  backupDir,
  collectStats,
  listBackups,
  pruneBackups,
  restoreBackup,
  runBackupCycle,
  verifyBackup,
} from '../services/backup';
import { credit } from '../services/wallet';
import {
  assert,
  assertEqual,
  check,
  createTestDb,
  makePlayer,
  report,
} from './lib/harness';

// Копии пишем во временный каталог, а не в рабочий: тесты не должны
// оставлять мусор рядом с боевыми копиями.
const workDir = await mkdtemp(path.join(tmpdir(), 'club-backup-test-'));
process.env.BACKUP_DIR = path.join(workDir, 'backups');

const { db, driver, close } = await createTestDb();

// Два игрока с историей: с такой базой уже видно расхождение баланса и журнала.
const alice = await makePlayer(db, 'Алиса');
const bob = await makePlayer(db, 'Боб');
await credit(db, { userId: alice, amount: 5_000, reason: 'club_purchase' });
await credit(db, { userId: bob, amount: 1_500, reason: 'club_purchase' });
await credit(db, { userId: alice, amount: 300, reason: 'cashout' });

const sourceStats = await collectStats(db);

await check('копия снимается и проходит проверку восстановлением', async () => {
  assertEqual(backupDir(), process.env.BACKUP_DIR, 'каталог копий');
  assertEqual(sourceStats.users, 2, 'игроков в исходной базе');
  assertEqual(sourceStats.walletMismatches, 0, 'расхождений в исходной базе');

  const { record } = await runBackupCycle({ db, driver, keep: 10 });

  assert(record.bytes > 0, 'файл копии не пустой');
  assert(record.verification.ok, `проверка не прошла: ${record.verification.problems.join('; ')}`);

  const stats = record.verification.stats;
  assert(stats, 'в проверке должны быть числа восстановленной базы');
  assertEqual(stats.users, sourceStats.users, 'игроков в копии');
  assertEqual(stats.wallets, sourceStats.wallets, 'кошельков в копии');
  assertEqual(stats.ledgerEntries, sourceStats.ledgerEntries, 'проводок в копии');
  assertEqual(stats.migrations, sourceStats.migrations, 'миграций в копии');
  assertEqual(stats.walletMismatches, 0, 'расхождений в копии');
});

await check('копия действительно содержит данные, а не пустую схему', async () => {
  const restoreTarget = path.join(workDir, 'restored');
  const items = await listBackups();
  const newest = items[0];
  assert(newest, 'должна быть хотя бы одна копия');

  const result = await restoreBackup(newest.file, { targetDir: restoreTarget });
  assertEqual(result.stats.users, 2, 'игроков после восстановления');
  assertEqual(result.stats.walletMismatches, 0, 'расхождений после восстановления');
  assertEqual(result.previousDir, null, 'восстановление в пустой каталог');

  // Открываем восстановленную базу и читаем конкретного игрока.
  const restored = new PGlite(restoreTarget);
  try {
    await restored.waitReady;
    const rows = await restored.query<{ nickname: string }>(
      'select nickname from users order by nickname',
    );
    const nicknames = rows.rows.map((row) => row.nickname);
    assertEqual(nicknames.length, 2, 'игроков в восстановленной базе');
    assert(nicknames.includes('Алиса') && nicknames.includes('Боб'), `никнеймы: ${nicknames.join(', ')}`);
  } finally {
    await restored.close();
  }
});

await check('битая копия не проходит проверку', async () => {
  const broken = path.join(backupDir(), 'club-2026-01-01_00-00-00-000.tgz');
  await writeFile(broken, 'это не архив, а мусор');

  const result = await verifyBackup(broken, sourceStats, 'pglite');
  assertEqual(result.ok, false, 'проверка битой копии');
  assert(result.problems.length > 0, 'должны быть описаны причины');

  await rm(broken, { force: true });
});

await check('несовпадение чисел с базой ловится', async () => {
  const items = await listBackups();
  const newest = items[0];
  assert(newest, 'должна быть хотя бы одна копия');

  // Делаем вид, что в базе было на одного игрока больше.
  const wrong = { ...sourceStats, users: sourceStats.users + 1 };
  const result = await verifyBackup(newest.file, wrong, 'pglite');

  assertEqual(result.ok, false, 'проверка с неверными числами');
  assert(
    result.problems.some((problem) => problem.includes('игроков')),
    `ожидали проблему про игроков: ${result.problems.join('; ')}`,
  );
});

await check('старые копии удаляются по лимиту', async () => {
  await runBackupCycle({ db, driver, keep: 10 });
  await runBackupCycle({ db, driver, keep: 10 });

  const before = await listBackups();
  assert(before.length >= 3, `ожидали минимум 3 копии, получили ${before.length}`);

  const removed = await pruneBackups(2);
  const after = await listBackups();

  assertEqual(after.length, 2, 'копий после чистки');
  assertEqual(removed.length, before.length - 2, 'удалено файлов');
});

await check('игроки из копии читаются через drizzle', async () => {
  const restoreTarget = path.join(workDir, 'restored-orm');
  const items = await listBackups();
  const newest = items[0];
  assert(newest, 'должна быть хотя бы одна копия');

  await restoreBackup(newest.file, { targetDir: restoreTarget });

  const client = new PGlite(restoreTarget);
  try {
    await client.waitReady;
    const { drizzle } = await import('drizzle-orm/pglite');
    const schema = await import('../db/schema');
    const restoredDb = drizzle(client, { schema }) as unknown as typeof db;

    const rows = await restoredDb.select().from(users).where(eq(users.nickname, 'Алиса'));
    assertEqual(rows.length, 1, 'Алиса в восстановленной базе');
  } finally {
    await client.close();
  }
});

await check('копия неисправной базы помечается, но восстанавливается', async () => {
  // Портим баланс напрямую: так выглядит база после ручной правки в обход журнала.
  await db.execute(sql`update wallets set balance = balance + 500 where user_id = ${alice}`);

  const { record } = await runBackupCycle({ db, driver, keep: 10 });
  assertEqual(record.verification.ok, false, 'копия с расхождением не может считаться исправной');
  assert(
    record.verification.problems.some((problem) => problem.includes('расхожден')),
    `ожидали проблему про расхождения: ${record.verification.problems.join('; ')}`,
  );

  // Восстановиться всё равно можно: копию достают как раз в аварийной ситуации.
  const restoreTarget = path.join(workDir, 'restored-broken');
  const result = await restoreBackup(record.file, { targetDir: restoreTarget });
  assertEqual(result.stats.users, sourceStats.users, 'игроков в неисправной копии');
  assertEqual(result.warnings.length, 1, 'предупреждений при восстановлении');
  assert(
    result.warnings[0]!.includes('wallet:audit'),
    `предупреждение должно подсказывать сверку: ${result.warnings[0]}`,
  );

  // Возвращаем баланс на место, чтобы не влиять на остальные проверки.
  await db.execute(sql`update wallets set balance = balance - 500 where user_id = ${alice}`);
});

await close();
await rm(workDir, { recursive: true, force: true }).catch(() => undefined);

report();
