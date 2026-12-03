import { desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { invites } from '../db/schema';
import { createInviteCode } from '../lib/tokens';

export interface CreateInvitesInput {
  creatorId: string;
  count: number;
  expiresInDays: number | null;
  note?: string;
}

export interface CreatedInvite {
  code: string;
  expiresAt: Date | null;
}

export interface InviteRow {
  code: string;
  note: string | null;
  createdBy: string | null;
  usedBy: string | null;
  usedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Создаёт пачку одноразовых кодов. */
export async function createInvites(
  db: Db,
  input: CreateInvitesInput,
): Promise<CreatedInvite[]> {
  const expiresAt =
    input.expiresInDays === null
      ? null
      : new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);

  const created: CreatedInvite[] = [];

  for (let index = 0; index < input.count; index += 1) {
    // Коллизия 10 символов из 31-буквенного алфавита практически невозможна,
    // но повторяем один раз, чтобы не падать из-за уникального индекса.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const code = createInviteCode();
        await db.insert(invites).values({
          code,
          createdBy: input.creatorId,
          note: input.note ?? null,
          expiresAt,
        });
        created.push({ code, expiresAt });
        break;
      } catch (error) {
        if (attempt === 1) throw error;
      }
    }
  }

  return created;
}

export async function listInvites(db: Db, limit = 50): Promise<InviteRow[]> {
  const rows = await db
    .select({
      code: invites.code,
      note: invites.note,
      createdBy: invites.createdBy,
      usedBy: invites.usedBy,
      usedAt: invites.usedAt,
      expiresAt: invites.expiresAt,
      createdAt: invites.createdAt,
    })
    .from(invites)
    .orderBy(desc(invites.createdAt))
    .limit(limit);

  return rows;
}

export async function findInvite(db: Db, code: string): Promise<InviteRow | undefined> {
  const rows = await db
    .select({
      code: invites.code,
      note: invites.note,
      createdBy: invites.createdBy,
      usedBy: invites.usedBy,
      usedAt: invites.usedAt,
      expiresAt: invites.expiresAt,
      createdAt: invites.createdAt,
    })
    .from(invites)
    .where(eq(invites.code, normalizeCode(code)));

  return rows[0];
}

export { normalizeCode };
