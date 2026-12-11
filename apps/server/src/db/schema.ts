import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Схема клуба. Источник правды по DDL — SQL-миграции в ./migrations;
 * этот файл даёт типизированный доступ. Держать их в согласии.
 *
 * Append-only таблицы (`ledger_entries`, `hand_events`, `audit_log`) защищены
 * триггерами на уровне БД, а не только кодом.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    nickname: text('nickname').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('player'),
    status: text('status').notNull().default('active'),
    verificationStatus: text('verification_status').notNull().default('unverified'),
    verifiedBy: uuid('verified_by'),
    verifiedAt: ts('verified_at'),
    isBot: boolean('is_bot').notNull().default(false),
    /** Купленный статус: custom — свой текст, preset — один из готовых. */
    statusKind: text('status_kind'),
    /** Текст статуса вместо «Игрок»; до 40 символов. */
    statusText: text('status_text'),
    /** Номер коллекционной золотой фишки: 1..10. */
    goldChipNo: integer('gold_chip_no'),
    /** Цвет статуса профиля. */
    statusColor: text('status_color'),
    /** Цвет статуса профиля. */
    age: integer('age'),
    about: text('about'),
    bannerColor: text('banner_color').notNull().default('burgundy'),
    /** Купленные стенки: список ключей, кроме бесплатных. */
    bannerUnlocks: jsonb('banner_unlocks').notNull().default(sql`'[]'::jsonb`),
    /** Купленная 3D-фишка профиля. */
    trophy: text('trophy'),
    /** Право на смену ника: покупается в магазине. */
    nicknameChangeCredits: integer('nickname_change_credits').notNull().default(0),
    /** Порядковый номер регистрации: у первых игроков клуба. */
    registrationNumber: integer('registration_number'),
    consentVersion: text('consent_version'),
    consentAt: ts('consent_at'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: ts('locked_until'),
    lastLoginAt: ts('last_login_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_nickname_lower_idx').on(sql`lower(${t.nickname})`),
    index('users_role_idx').on(t.role),
  ],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
  },
  (t) => [
    uniqueIndex('auth_sessions_token_hash_idx').on(t.tokenHash),
    index('auth_sessions_user_idx').on(t.userId),
  ],
);

export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    code: text('code').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    usedBy: uuid('used_by').references(() => users.id, { onDelete: 'set null' }),
    usedAt: ts('used_at'),
    expiresAt: ts('expires_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('invites_code_idx').on(t.code)],
);

export const wallets = pgTable('wallets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  balance: bigint('balance', { mode: 'number' }).notNull().default(0),
  version: integer('version').notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    delta: bigint('delta', { mode: 'number' }).notNull(),
    balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
    reason: text('reason').notNull(),
    refType: text('ref_type'),
    refId: text('ref_id'),
    adminId: uuid('admin_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('ledger_entries_user_created_idx').on(t.userId, t.createdAt),
    index('ledger_entries_reason_idx').on(t.reason),
  ],
);

export const pokerTables = pgTable('tables', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  name: text('name').notNull(),
  smallBlind: integer('small_blind').notNull(),
  bigBlind: integer('big_blind').notNull(),
  minBuyin: bigint('min_buyin', { mode: 'number' }).notNull(),
  maxBuyin: bigint('max_buyin', { mode: 'number' }).notNull(),
  maxSeats: integer('max_seats').notNull().default(6),
  status: text('status').notNull().default('open'),
  kind: text('kind').notNull().default('cash'),
  /** Стол против ИИ: играют на фейковые фишки. */
  isBotTable: boolean('is_bot_table').notNull().default(false),
  tournamentId: uuid('tournament_id').references(() => tournaments.id, { onDelete: 'cascade' }),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const tableSeats = pgTable(
  'table_seats',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    tableId: uuid('table_id')
      .notNull()
      .references(() => pokerTables.id, { onDelete: 'cascade' }),
    seatIndex: integer('seat_index').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('occupied'),
    stack: bigint('stack', { mode: 'number' }).notNull().default(0),
    isBot: boolean('is_bot').notNull().default(false),
    joinedAt: ts('joined_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('table_seats_position_idx').on(t.tableId, t.seatIndex),
    uniqueIndex('table_seats_user_idx').on(t.tableId, t.userId),
  ],
);

export const hands = pgTable(
  'hands',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    tableId: uuid('table_id')
      .notNull()
      .references(() => pokerTables.id, { onDelete: 'restrict' }),
    handNumber: integer('hand_number').notNull(),
    initialSnapshot: jsonb('initial_snapshot').notNull(),
    engineState: jsonb('engine_state'),
    board: jsonb('board'),
    pot: bigint('pot', { mode: 'number' }).notNull().default(0),
    rake: bigint('rake', { mode: 'number' }).notNull().default(0),
    /** Большой блайнд раздачи: рейтинг считается в BB, а не в фишках. */
    bigBlind: integer('big_blind').notNull().default(0),
    startedAt: ts('started_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
    /** Раздача отменена при рестарте: состояние руки жило только в памяти. */
    abortedAt: ts('aborted_at'),
    abortReason: text('abort_reason'),
  },
  (t) => [index('hands_table_number_idx').on(t.tableId, t.handNumber)],
);

export const handEvents = pgTable(
  'hand_events',
  {
    handId: uuid('hand_id')
      .notNull()
      .references(() => hands.id, { onDelete: 'restrict' }),
    eventIndex: integer('event_index').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.handId, t.eventIndex] })],
);

export const rakeEntries = pgTable(
  'rake_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handId: uuid('hand_id')
      .notNull()
      .references(() => hands.id, { onDelete: 'cascade' }),
    tableId: uuid('table_id')
      .notNull()
      .references(() => pokerTables.id, { onDelete: 'cascade' }),
    pot: bigint('pot', { mode: 'number' }).notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    bigBlind: bigint('big_blind', { mode: 'number' }).notNull(),
    cap: bigint('cap', { mode: 'number' }).notNull(),
    capped: boolean('capped').notNull().default(false),
    sawFlop: boolean('saw_flop').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rake_entries_hand_idx').on(t.handId),
    index('rake_entries_created_idx').on(t.createdAt),
    index('rake_entries_table_idx').on(t.tableId, t.createdAt),
  ],
);

export const handPlayers = pgTable(
  'hand_players',
  {
    handId: uuid('hand_id')
      .notNull()
      .references(() => hands.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seatIndex: integer('seat_index').notNull(),
    net: bigint('net', { mode: 'number' }).notNull().default(0),
    holeCards: jsonb('hole_cards'),
    revealed: boolean('revealed').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.handId, t.userId] }),
    index('hand_players_user_idx').on(t.userId, t.handId),
  ],
);

export const tournaments = pgTable('tournaments', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  name: text('name').notNull(),
  status: text('status').notNull().default('draft'),
  buyin: bigint('buyin', { mode: 'number' }).notNull(),
  fee: bigint('fee', { mode: 'number' }).notNull().default(0),
  startingStack: bigint('starting_stack', { mode: 'number' }).notNull(),
  addonPrice: bigint('addon_price', { mode: 'number' }).notNull().default(0),
  addonStack: bigint('addon_stack', { mode: 'number' }).notNull().default(0),
  guarantee: bigint('guarantee', { mode: 'number' }).notNull().default(0),
  startsAt: ts('starts_at'),
  blindStructure: jsonb('blind_structure').notNull(),
  payoutStructure: jsonb('payout_structure').notNull(),
  lateRegUntilLevel: integer('late_reg_until_level').notNull().default(0),
  rebuysAllowed: integer('rebuys_allowed').notNull().default(0),
  rakePercent: integer('rake_percent').notNull().default(20),
  levelSeconds: integer('level_seconds').notNull().default(600),
  /** После какого уровня перерыв; 0 — без перерыва. */
  breakAfterLevel: integer('break_after_level').notNull().default(6),
  /** Длительность перерыва в секундах. */
  breakSeconds: integer('break_seconds').notNull().default(600),
  hidden: boolean('hidden').notNull().default(false),
  clockStartedAt: ts('clock_started_at'),
  maxEntries: integer('max_entries'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const tournamentEntries = pgTable(
  'tournament_entries',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    tournamentId: uuid('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reentries: integer('reentries').notNull().default(0),
    addons: integer('addons').notNull().default(0),
    stack: bigint('stack', { mode: 'number' }).notNull().default(0),
    status: text('status').notNull().default('registered'),
    place: integer('place'),
    prize: bigint('prize', { mode: 'number' }).notNull().default(0),
    eliminatedAt: ts('eliminated_at'),
    registeredAt: ts('registered_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('tournament_entries_user_idx').on(t.tournamentId, t.userId)],
);

export const tournamentSeats = pgTable(
  'tournament_seats',
  {
    tournamentId: uuid('tournament_id')
      .notNull()
      .references(() => tournaments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tableNo: integer('table_no').notNull(),
    seatNo: integer('seat_no').notNull(),
    assignedAt: ts('assigned_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tournamentId, t.userId] }),
    uniqueIndex('tournament_seats_position_idx').on(t.tournamentId, t.tableNo, t.seatNo),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    payload: jsonb('payload'),
    ip: text('ip'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('audit_log_created_idx').on(t.createdAt),
    index('audit_log_actor_idx').on(t.actorId),
  ],
);

export const tableWaitlist = pgTable(
  'table_waitlist',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tableId: uuid('table_id')
      .notNull()
      .references(() => pokerTables.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('table_waitlist_user_idx').on(t.tableId, t.userId),
    index('table_waitlist_order_idx').on(t.tableId, t.createdAt),
  ],
);

export const cupHolders = pgTable('cup_holders', {
  cup: text('cup').primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  since: ts('since').notNull().defaultNow(),
  prevUserId: uuid('prev_user_id').references(() => users.id, { onDelete: 'set null' }),
  prevSince: ts('prev_since'),
});

export const achievements = pgTable(
  'achievements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    tier: text('tier').notNull(),
    awardedAt: ts('awarded_at').notNull().defaultNow(),
    progress: integer('progress'),
    /** Показали ли игроку уведомление о достижении. */
    seen: boolean('seen').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.code] }),
    index('achievements_code_idx').on(t.code),
  ],
);

export const knockouts = pgTable(
  'knockouts',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    handId: uuid('hand_id')
      .notNull()
      .references(() => hands.id, { onDelete: 'cascade' }),
    winnerId: uuid('winner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    victimId: uuid('victim_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('knockouts_hand_pair_idx').on(t.handId, t.winnerId, t.victimId),
    index('knockouts_winner_idx').on(t.winnerId, t.createdAt),
    index('knockouts_victim_idx').on(t.victimId, t.createdAt),
    index('knockouts_created_idx').on(t.createdAt),
  ],
);

export const ratingAwards = pgTable(
  'rating_awards',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    weekNumber: integer('week_number').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title'),
    tickets: integer('tickets').notNull().default(0),
    chips: integer('chips').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rating_awards_once_idx').on(
      t.weekNumber,
      t.userId,
      t.kind,
      sql`coalesce(${t.title}, '')`,
    ),
    index('rating_awards_week_idx').on(t.weekNumber),
  ],
);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Wallet = typeof wallets.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type PokerTable = typeof pokerTables.$inferSelect;
export type Hand = typeof hands.$inferSelect;
export type Tournament = typeof tournaments.$inferSelect;

/**
 * Билеты активности: отдельная валюта события.
 * Баланс — сумма по журналу, сами записи не меняются.
 */
export const ticketEntries = pgTable(
  'ticket_entries',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    milestone: integer('milestone'),
    note: text('note'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ticket_entries_milestone_idx').on(t.userId, t.milestone),
    index('ticket_entries_user_idx').on(t.userId, t.createdAt),
  ],
);

/** Каталог магазина недели. Цена — источник правды на сервере. */
export const shopItems = pgTable('shop_items', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  price: integer('price').notNull(),
  kind: text('kind').notNull(),
  /** Валюта цены: билеты активности или фишки. */
  currency: text('currency').notNull().default('tickets'),
  /** Параметры 3D-сцены карточки: надписи и цвета. */
  scene: jsonb('scene'),
  amount: integer('amount'),
  payload: jsonb('payload'),
  limitPerWeek: integer('limit_per_week'),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** Покупки: что, когда и за сколько взял игрок. */
export const shopPurchases = pgTable(
  'shop_purchases',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    price: integer('price').notNull(),
    /** Номер экземпляра в серии: 1..N для коллекционных. */
    serial: integer('serial'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('shop_purchases_user_idx').on(t.userId, t.createdAt)],
);

/** Баланс фейковых фишек для игры против ИИ. */
export const botWallets = pgTable('bot_wallets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  balance: bigint('balance', { mode: 'number' }).notNull().default(500),
  lastClaimAt: ts('last_claim_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** Статистика игры против ИИ. */
export const botStats = pgTable('bot_stats', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  hands: integer('hands').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  net: bigint('net', { mode: 'number' }).notNull().default(0),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});
