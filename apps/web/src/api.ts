export type Role = 'player' | 'dealer' | 'admin' | 'super_admin';
export type VerificationStatus = 'unverified' | 'verified' | 'rejected';

export interface PublicUser {
  id: string;
  nickname: string;
  role: Role;
  /** Порядковый номер регистрации в клубе. */
  registrationNumber: number | null;
  statusKind: string | null;
  statusText: string | null;
  goldChipNo: number | null;
  status: 'active' | 'blocked';
  verificationStatus: VerificationStatus;
  createdAt: string;
  consentAt: string | null;
  consentVersion: string | null;
  lastLoginAt: string | null;
}

export interface Wallet {
  userId: string;
  balance: number;
  version: number;
}

export interface LedgerEntry {
  id: number;
  delta: number;
  balanceAfter: number;
  reason: string;
  note: string | null;
  adminId: string | null;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  nickname: string;
  role: string;
  verificationStatus: string;
  balance: number;
  createdAt: string;
}

export interface HandSummary {
  id: string;
  handNumber: number;
  tableName: string;
  smallBlind: number;
  bigBlind: number;
  startedAt: string;
  pot: number;
  rake: number;
  board: { flop?: string[]; turn?: string; river?: string } | null;
  net: number;
  holeCards: string[] | null;
}

export interface HandStats {
  hands: number;
  net: number;
  wins: number;
  losses: number;
  biggestPot: number;
  totalRake: number;
}

export interface HandPlayerView {
  userId: string;
  nickname: string;
  seatIndex: number;
  net: number;
  isSelf: boolean;
  holeCards: string[] | null;
  revealed: boolean;
}

export interface HandActionView {
  index: number;
  actor: string | null;
  type: string | null;
  amount: number | null;
  contribution: number | null;
}

export interface HandDetailData {
  hand: {
    id: string;
    handNumber: number;
    tableName: string;
    smallBlind: number;
    bigBlind: number;
    startedAt: string;
    endedAt: string | null;
    pot: number;
    rake: number;
    board: { flop?: string[]; turn?: string; river?: string } | null;
  };
  players: HandPlayerView[];
  myNet: number;
  actions: HandActionView[];
}

export interface LiveWin {
  nickname: string;
  amount: number;
  table: string;
  ago: number;
}

export interface LiveMetrics {
  seated: number;
  online: number;
  tables: { open: number; active: number };
  handsToday: number;
  handsLastHour: number;
  rakeToday: number;
  biggestPot: { pot: number; nickname: string | null; table: string | null } | null;
  chipsInPlay: number;
  recentWins: LiveWin[];
}

export interface ShopScene {
  face: [string, string];
  back: string;
  rim: string;
  engraving: string;
  accent: string;
  velvet: string;
}

export interface ShopItem {
  id: string;
  title: string;
  description: string;
  price: number;
  basePrice: number;
  priceWeeks: number;
  series: string | null;
  metal: string | null;
  presets: Array<{ text: string; color: string }>;
  kind: string;
  currency: 'tickets' | 'chips';
  scene: ShopScene | null;
  amount: number | null;
  limitPerWeek: number | null;
  bought: number;
  /** Сколько всего в серии (коллекционные). */
  maxTotal: number | null;
  /** Сколько осталось в серии. */
  remaining: number | null;
  /** Уже куплено игроком. */
  owned: boolean;
  available: boolean;
  reason: string | null;
}

export interface ShopView {
  /** Витрина открыта или ещё «скоро». */
  mode: 'soon' | 'live';
  balance: number;
  chips: number;
  items: ShopItem[];
}

export interface RatingCup {
  key: 'gravity' | 'light_year' | 'pulsar';
  title: string;
  value: string;
  userId: string;
  nickname: string;
  /** С какого момента кубок у держателя. */
  since: string | null;
  previousNickname: string | null;
  previousSince: string | null;
}

export interface HallOfFameWeek {
  week: number;
  places: Array<{ place: number | null; nickname: string; chips: number; tickets: number }>;
  titles: Array<{ title: string; nickname: string }>;
}

export interface RatingRow {
  userId: string;
  nickname: string;
  role: string;
  hands: number;
  profit: number;
  /** Профит в больших блайндах — главная метрика. */
  profitBb: number;
  /** bb/100. */
  bbPer100: number;
  wins: number;
  winrate: number;
  knockoutsDealt: number;
  knockoutsReceived: number;
  place: number | null;
  tickets: number;
}

export interface RatingTitle {
  key: string;
  title: string;
  userId: string;
  nickname: string;
  value: string;
}

export interface RatingWeek {
  number: number;
  startsAt: string;
  endsAt: string;
  current: boolean;
}

export interface RatingPrizePlace {
  place: number;
  userId: string;
  nickname: string;
  chips: number;
  tickets: number;
}

export interface RatingResult {
  period: 'all' | number;
  from: string | null;
  to: string;
  minHands: number;
  rows: RatingRow[];
  titles: RatingTitle[];
  prize: { rake: number; pool: number; places: RatingPrizePlace[] } | null;
  weeks: RatingWeek[];
  cups: RatingCup[];
}

export interface BackupItem {
  name: string;
  bytes: number;
  createdAt: string;
}

export interface BackupRunResult {
  name: string;
  bytes: number;
  createdAt: string;
  verified: boolean;
  problems: string[];
  stats: {
    migrations: number;
    users: number;
    wallets: number;
    ledgerEntries: number;
    walletMismatches: number;
  } | null;
  removed: string[];
}

/** Профиль игрока: витрина, её видят другие участники клуба. */
export interface AchievementView {
  code: string;
  title: string;
  tier: 'comet' | 'planet' | 'star' | 'singularity';
  description: string;
  /** Легенда: как звучит подвиг. */
  legend: string;
  /** Человеческая цель. */
  goal: string;
  /** Что даёт достижение. */
  reward: string;
  threshold: number;
  awardedAt: string | null;
  /** Текущий прогресс. */
  progress: number;
  /** Цель прогресса. */
  target: number;
  /** Доля игроков клуба с этим достижением, %. */
  rarity: number | null;
}

export interface PublicProfile {
  nickname: string;
  role: Role;
  status: string;
  /** unverified | verified | rejected — синяя галочка в профиле. */
  verificationStatus: string;
  /** Купленный статус: custom или preset. */
  statusKind: string | null;
  /** Текст статуса вместо «Игрок». */
  statusText: string | null;
  /** Цвет статуса. */
  statusColor: string | null;
  /** Номер золотой фишки. */
  goldChipNo: number | null;
  /** Коллекционные фишки игрока. */
  collectibles: Array<{
    itemId: string;
    title: string;
    serial: number | null;
    createdAt: string;
  }>;
  age: number | null;
  about: string | null;
  bannerColor: string;
  createdAt: string;
  balance: number;
  /** Билеты активности: по ним видно, сколько игрок играл. */
  tickets: number;
  /** Купленные стенки профиля. */
  bannerUnlocks: string[];
  /** Купленная 3D-фишка профиля. */
  trophy: string | null;
  /** Сколько смен ника куплено и ещё не потрачено. */
  nicknameCredits: number;
  achievements: AchievementView[];
  stats: { hands: number; net: number; wins: number };
  isSelf: boolean;
  canSeeEconomy: boolean;
}

export interface AdminPlayerRow {
  id: string;
  nickname: string;
  role: Role;
  /** unverified | verified | rejected */
  verificationStatus: string;
  /** active | blocked */
  status: string;
  createdAt: string;
  balance: number;
  /** Билеты активности: видно, сколько у человека на руках. */
  tickets: number;
  seated: boolean;
}

export interface AdminAuditRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  payload: unknown;
  createdAt: string;
  actor: string | null;
}

export interface AdminReportRow {
  day: string;
  hands: number;
  pot: number;
  rake: number;
}

export interface AdminEconomy {
  /** Фишки на кошельках игроков. */
  wallets: number;
  /** Фишки на столах в стеках. */
  onTables: number;
  /** Всего выпущено. */
  total: number;
  /** Контрольная сумма журнала проводок. */
  ledger: number;
  /** Билеты активности. */
  tickets: number;
}

export interface AdminReport {
  days: number;
  daily: AdminReportRow[];
  totals: { hands: number; pot: number; rake: number; players: number };
  economy: AdminEconomy;
  /** Эмиссия по дням: кошельки накопительно, создано и рейк за день. */
  emission: Array<{ day: string; wallets: number; created: number; rake: number }>;
  /** Топ игроков по фишкам. */
  topPlayers: Array<{
    userId: string;
    nickname: string;
    balance: number;
    stack: number;
    tableName: string | null;
    sittingMinutes: number;
    tickets: number;
    hands: number;
  }>;
  /** Билеты по источникам. */
  ticketsBySource: Array<{ reason: string; count: number; total: number }>;
}

export interface InviteRow {
  code: string;
  expiresAt: string | null;
  usedAt: string | null;
  usedBy: string | null;
  note: string | null;
}

export interface RakeDay {
  day: string;
  amount: number;
  hands: number;
}

export interface RakeEntryView {
  id: string;
  handId: string;
  tableName: string;
  pot: number;
  amount: number;
  capped: boolean;
  sawFlop: boolean;
  createdAt: string;
}

export interface RakeReport {
  days: number;
  range: { from: string; to: string };
  allTime: { amount: number; hands: number };
  totals: { amount: number; hands: number; capped: number; noFlop: number; pot: number };
  daily: RakeDay[];
  byTable: Array<{ tableId: string; name: string; amount: number; hands: number }>;
  recent: RakeEntryView[];
}

export interface TournamentSummary {
  id: string;
  name: string;
  status: 'draft' | 'announced' | 'registration' | 'running' | 'finished';
  buyin: number;
  startingStack: number;
  startsAt: string | null;
  levelSeconds: number;
  breakAfterLevel?: number;
  breakSeconds?: number;
  payoutStructure?: Array<{ place: number; percent: number }>;
  rebuysAllowed: number;
  rakePercent: number;
  lateRegUntilLevel: number;
  entries: number;
  startingBb: number;
  registered: boolean;
  /** Открыта ли поздняя регистрация в идущем турнире. */
  lateRegOpen: boolean;
}

export interface AdminTournamentRow {
  id: string;
  name: string;
  status: 'draft' | 'announced' | 'registration' | 'running' | 'finished';
  buyin: number;
  startingStack: number;
  startsAt: string | null;
  rebuysAllowed: number;
  rakePercent: number;
  levelSeconds: number;
  breakAfterLevel?: number;
  breakSeconds?: number;
  payoutStructure?: Array<{ place: number; percent: number }>;
  maxEntries: number | null;
  entries: number;
}

export interface TournamentState {
  status: string;
  level: {
    level: number;
    smallBlind: number;
    bigBlind: number;
    ante: number;
    onBreak: boolean;
    secondsLeft: number;
    finished: boolean;
  } | null;
  alive: number;
  total: number;
  averageStack: number;
  startingStack: number;
}

export interface TournamentOverview {
  tournament: {
    id: string;
    name: string;
    status: string;
    buyin: number;
    startingStack: number;
    levelSeconds: number;
    rebuysAllowed: number;
    rakePercent: number;
    startsAt: string | null;
    maxEntries: number | null;
  };
  level: {
    level: number;
    smallBlind: number;
    bigBlind: number;
    ante: number;
    onBreak: boolean;
    secondsLeft: number;
    finished: boolean;
  } | null;
  alive: number;
  total: number;
  averageStack: number;
  myPlace: number | null;
  myPrize: number;
  fund: number;
  rake: number;
  prizePool: number;
  prizes: Array<{ place: number; amount: number }>;
  players: Array<{
    nickname: string;
    status: string;
    stack: number;
    place: number | null;
    prize: number;
    reentries: number;
  }>;
  tables: Array<{ id: string; name: string; seated: number; maxSeats: number }>;
}

export interface TournamentLevelInput {
  level: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

export interface CreateTournamentInput {
  name: string;
  buyin: number;
  startingStack: number;
  levelSeconds: number;
  breakAfterLevel?: number;
  breakSeconds?: number;
  payoutStructure?: Array<{ place: number; percent: number }>;
  rebuysAllowed: number;
  rakePercent: number;
  lateRegUntilLevel: number;
  maxEntries: number | null;
  startsAt?: string | null;
  status?: string;
  levels: TournamentLevelInput[];
}

export interface TicketSummary {
  balance: number;
  handsPlayed: number;
  toNext: number;
  nextMilestone: number;
  entries: Array<{
    id: string;
    amount: number;
    reason: string;
    note: string | null;
    createdAt: string;
  }>;
}

export interface ShopItem {
  id: string;
  title: string;
  description: string;
  price: number;
  kind: string;
  amount: number | null;
  limitPerWeek: number | null;
  bought: number;
  available: boolean;
  reason: string | null;
}

export interface ShopView {
  balance: number;
  items: ShopItem[];
}



export interface ProfileHand {
  id: string;
  handNumber: number;
  tableName: string;
  bigBlind: number;
  startedAt: string;
  pot: number;
  board: unknown;
  net: number;
  holeCards: string[] | null;
}

export interface EconomyEntry {
  id: number;
  amount: number;
  balanceAfter: number;
  reason: string;
  note: string | null;
  createdAt: string;
}

export interface AuthConfig {
  registrationMode: 'invite' | 'open';
  consentVersion: string;
}

export interface MyTableSummary {
  tableId: string;
  name: string;
  stack: number;
  sittingOut: boolean;
  kind: string;
  tournamentId: string | null;
}

export interface TableSummary {
  id: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  minBuyin: number;
  maxBuyin: number;
  maxSeats: number;
  /** Стол против ИИ: играют на фейковые фишки. */
  isBotTable: boolean;
  seated: number;
  waitlist: number;
  myWaitlistPosition: number | null;
  players: Array<{ userId: string; nickname: string; stack: number; role: string }>;
}

export interface TablesResponse {
  tables: TableSummary[];
  myTable: { tableId: string; stack: number } | null;
  myTables: MyTableSummary[];
}

export interface ActionOption {
  type: string;
  amount?: number;
  min?: number;
  max?: number;
}

export interface SeatView {
  seatIndex: number;
  userId: string | null;
  nickname: string | null;
  /** Роль в клубе: плашки [admin] и [dealer]. */
  role: string;
  stack: number;
  isActor: boolean;
  isFolded: boolean;
  isAllIn: boolean;
  isSelf: boolean;
  isBot: boolean;
  /** Игрок на сидауте: место занято, новые руки не играет. */
  isSittingOut: boolean;
  /** Последнее действие в руке. */
  lastAction: { type: string; amount: number | null } | null;
  contribution: number;
}

export interface ClientTableView {
  table: {
    id: string;
    name: string;
    smallBlind: number;
    bigBlind: number;
    minBuyin: number;
    maxBuyin: number;
    maxSeats: number;
    kind: string;
    tournamentId: string | null;
  };
  seats: SeatView[];
  dealerSeat: number | null;
  smallBlindPlayerId: string | null;
  bigBlindPlayerId: string | null;
  stage: string | null;
  potTotal: number;
  board: {
    flop: readonly string[] | null;
    turn: string | null;
    river: string | null;
  };
  holeCards: readonly string[] | null;
  revealed: Record<string, readonly string[]>;
  handRanks: Record<string, { rankClass: string; bestFive: readonly string[] }>;
  /** Блайнды текущей руки. */
  handBlinds: { smallBlind: number; bigBlind: number } | null;
  /** Карты соперников: приходят только супер-админу в режиме бога. */
  godCards: Record<string, readonly string[]>;
  actor: string | null;
  version: number;
  seq: number;
  actions: readonly ActionOption[];
  inHand: boolean;
  /** Окно докупки: игрок только что обнулился и решает, играть дальше или нет. */
  rebuy: { secondsLeft: number; minBuyin: number; maxBuyin: number } | null;
  /** Стол ждёт чьего-то решения о докупке. */
  waitingForRebuy: boolean;
  /** Стек, с которым игрок вышел по таймауту: подсказка для возврата. */
  timeoutReturn: number | null;
}

export interface PresenceEntry {
  userId: string;
  nickname: string;
  stack: number;
  online: boolean;
}

export interface AchievementEarnedPayload {
  tableId: string;
  handId: string;
  userId: string;
  nickname: string;
  achievements: Array<{ code: string; title: string; tier: string; legend: string }>;
}

export interface TableStatePayload {
  tableId: string;
  view: ClientTableView;
  presence: PresenceEntry[];
  deadline: number | null;
  serverTime: number;
  lastHand: {
    handId: string;
    handNumber: number;
    pot: number;
    rake: number;
    sawFlop: boolean;
    showdown: boolean;
    payouts: readonly { playerId: string; amount: number }[];
    revealed: Record<string, readonly string[]>;
    /** Оценённые комбинации: по ним показываем победную руку крупно. */
    ranks: Record<string, { rankClass: string; bestFive: readonly string[] }>;
    /** Кто забрал банк. */
    winners: readonly { userId: string; nickname: string; amount: number }[];
  } | null;
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface ErrorBody {
  error?: string;
  message?: string;
  details?: unknown;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  const response = await fetch(path, { ...init, credentials: 'include', headers });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }

  if (!response.ok) {
    const body = (data ?? {}) as ErrorBody;
    throw new ApiClientError(
      body.error ?? 'http_error',
      response.status,
      body.message ?? `Ошибка ${response.status}`,
      body.details,
    );
  }

  return data as T;
}

export const api = {
  getConfig: () => request<AuthConfig>('/api/auth/config'),

  me: () => request<{ user: PublicUser }>('/api/auth/me'),

  login: (nickname: string, password: string) =>
    request<{ user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ nickname, password }),
    }),

  register: (input: {
    nickname: string;
    password: string;
    inviteCode?: string;
    consent: boolean;
  }) =>
    request<{ user: PublicUser; startBalance: number }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),

  getWallet: () => request<{ wallet: Wallet }>('/api/wallet'),

  getLedger: () => request<{ entries: LedgerEntry[] }>('/api/wallet/ledger'),

  searchUsers: (query: string) =>
    request<{ users: AdminUser[] }>(`/api/admin/users?query=${encodeURIComponent(query)}`),

  credit: (input: { userId: string; amount: number; note?: string }) =>
    request<{ wallet: Wallet; user: { id: string; nickname: string } }>(
      '/api/admin/wallet/credit',
      { method: 'POST', body: JSON.stringify(input) },
    ),

  debit: (input: { userId: string; amount: number; note?: string }) =>
    request<{ wallet: Wallet; user: { id: string; nickname: string } }>(
      '/api/admin/wallet/debit',
      { method: 'POST', body: JSON.stringify(input) },
    ),

  getLive: () => request<LiveMetrics>('/api/live'),

  getTables: () => request<TablesResponse>('/api/tables'),

  getTable: (tableId: string) => request<{ view: ClientTableView }>(`/api/tables/${tableId}`),

  sit: (tableId: string, amount: number, seatIndex?: number) =>
    request<{ stack: number; seatIndex: number }>(`/api/tables/${tableId}/sit`, {
      method: 'POST',
      body: JSON.stringify({ amount, seatIndex }),
    }),

  rebuy: (tableId: string, amount: number) =>
    request<{ stack: number }>(`/api/tables/${tableId}/rebuy`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),

  stand: (tableId: string) =>
    request<{ returned: number }>(`/api/tables/${tableId}/stand`, { method: 'POST' }),

  leave: (tableId: string) =>
    request<{ immediate: boolean }>(`/api/tables/${tableId}/leave`, { method: 'POST' }),

  /** Админка: игроки, аудит, отчёт, инвайты, роли. */
  getAdminPlayers: (search: string) =>
    request<{ players: AdminPlayerRow[] }>(
      `/api/admin/players?search=${encodeURIComponent(search)}`,
    ),

  /** Новые достижения: показываем всплывашку один раз. */
  getUnseenAchievements: () =>
    request<{ items: Array<{ code: string; title: string; tier: string }> }>(
      '/api/achievements/unseen',
    ),

  markAchievementsSeen: () =>
    request<{ ok: boolean }>('/api/achievements/seen', { method: 'POST' }),

  getBotWallet: () =>
    request<{ wallet: BotWallet; stats: BotStats }>('/api/bot/wallet'),

  claimBotChips: () =>
    request<{ wallet: BotWallet; stats: BotStats }>('/api/bot/claim', { method: 'POST' }),

  getBotLeaderboard: () =>
    request<{ rows: BotLeaderRow[]; me: BotArenaMe }>('/api/bot/leaderboard'),

  getRating: (period: 'all' | number = 'all') =>
    request<RatingResult>(`/api/rating?period=${period}`),

  getHallOfFame: () => request<{ weeks: HallOfFameWeek[] }>('/api/rating/history'),

  awardRatingWeek: (week: number) =>
    request<{
      week: number;
      chips: number;
      tickets: number;
      awarded: Array<{ nickname: string; chips: number; tickets: number; title?: string }>;
    }>('/api/admin/rating/award', {
      method: 'POST',
      body: JSON.stringify({ week }),
    }),

  /** Только фонд текущей недели: опрашивается раз в секунду. */
  getRatingPrize: () =>
    request<{ week: number; rake: number; pool: number }>('/api/rating/prize'),


  setStatus: (text: string, color?: string) =>
    request<{ statusText: string }>('/api/profile/status', {
      method: 'PATCH',
      body: JSON.stringify({ text, color }),
    }),

  changeNickname: (nickname: string) =>
    request<{ ok: boolean; nickname: string }>('/api/profile/nickname', {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    }),

  getBackups: () => request<{ dir: string; items: BackupItem[] }>('/api/admin/backups'),

  /** Сброс демонстрационных данных: только супер-админ и только с «СБРОС». */
  resetWallets: (input: { confirm: string }) =>
    request<{ users: number; writtenOff: number }>('/api/admin/reset/wallets', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  resetAchievements: (input: { confirm: string }) =>
    request<{ removed: number }>('/api/admin/reset/achievements', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  resetHands: (input: { confirm: string }) =>
    request<{ hands: number; rake: number }>('/api/admin/reset/hands', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  resetEverything: (input: { confirm: string }) =>
    request<{ removedUsers: number; hands: number; achievements: number; tickets: number }>(
      '/api/admin/reset/everything',
      { method: 'POST', body: JSON.stringify(input) },
    ),

  runBackup: () => request<BackupRunResult>('/api/admin/backup', { method: 'POST' }),

  getAdminAudit: () => request<{ entries: AdminAuditRow[] }>('/api/admin/audit?limit=60'),

  /** Создать турнир с полными настройками. */
  createTournament: (input: CreateTournamentInput) =>
    request<{ tournament: { id: string; name: string } }>('/api/admin/tournaments', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  /** Админка: турниры и правка с обязательной причиной. */
  getAdminTournaments: () =>
    request<{ tournaments: AdminTournamentRow[] }>('/api/admin/tournaments'),

  updateTournament: (
    tournamentId: string,
    patch: {
      reason: string;
      startsAt?: string | null;
      status?: string;
      hidden?: boolean;
      buyin?: number;
      startingStack?: number;
      levelSeconds?: number;
      rebuysAllowed?: number;
      rakePercent?: number;
    },
  ) =>
    request<{ id: string; updated: string[] }>(`/api/admin/tournaments/${tournamentId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  /** Полный лог рейка для супер-админа. */
  getRake: (params: { days?: number; from?: string; to?: string }) => {
    const search = new URLSearchParams();
    if (params.days) search.set('days', String(params.days));
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    return request<RakeReport>(`/api/admin/rake?${search.toString()}&limit=40`);
  },
  getAdminReport: (days: number) =>
    request<AdminReport>(`/api/admin/report?days=${days}`),

  getInvites: () => request<{ invites: InviteRow[] }>('/api/admin/invites'),

  createInvites: (count: number, expiresInDays: number | null) =>
    request<{ invites: InviteRow[] }>('/api/admin/invites', {
      method: 'POST',
      body: JSON.stringify({ count, expiresInDays }),
    }),

  createTable: (input: { name: string; smallBlind: number; bigBlind: number; maxSeats: number }) =>
    request<{ table: { id: string } }>('/api/admin/tables', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  setTableStatus: (tableId: string, status: 'open' | 'paused' | 'closed') =>
    request<{ id: string; status: string }>(`/api/admin/tables/${tableId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  clearTable: (tableId: string) =>
    request<{ removed: number; refunded: number }>('/api/admin/tables/clear', {
      method: 'POST',
      body: JSON.stringify({ tableId }),
    }),

  setVerification: (userId: string, status: 'verified' | 'unverified') =>
    request<{ userId: string; status: string }>(`/api/admin/users/${userId}/verification`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  deletePlayer: (userId: string) =>
    request<{ ok: boolean; nickname: string }>(`/api/admin/users/${userId}`, {
      method: 'DELETE',
    }),

  setUserStatus: (userId: string, status: 'active' | 'blocked') =>
    request<{ userId: string; status: string }>(`/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  grantTickets: (userId: string, amount: number, note?: string) =>
    request<{ ok: boolean; amount: number }>('/api/admin/tickets/grant', {
      method: 'POST',
      body: JSON.stringify({ userId, amount, note }),
    }),

  setUserRole: (userId: string, role: 'player' | 'dealer' | 'admin' | 'super_admin') =>
    request<{ userId: string; role: string }>(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  /** Публичный профиль по нику (регистр и кириллица допустимы). */
  getProfile: (nickname: string) =>
    request<{ profile: PublicProfile }>(`/api/profile/${encodeURIComponent(nickname)}`),

  /** Последние раздачи игрока для публичного профиля. */
  getProfileHands: (nickname: string, limit = 20) =>
    request<{ hands: ProfileHand[] }>(
      `/api/profile/${encodeURIComponent(nickname)}/hands?limit=${limit}`,
    ),

  /** История экономики: сервер отдаёт только админам. */
  getProfileLedger: (nickname: string) =>
    request<{ entries: EconomyEntry[] }>(
      `/api/profile/${encodeURIComponent(nickname)}/ledger`,
    ),

  /** Правка своего профиля: возраст и «о себе». */
  updateProfile: (input: {
    age?: number | null;
    about?: string | null;
    bannerColor?: string;
  }) =>
    request<{ ok: boolean }>('/api/profile/me', {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  /** Витрина магазина: товары, цены и баланс билетов. */
  getShop: () => request<ShopView>('/api/shop'),

  getStartBalance: () => request<{ amount: number }>('/api/admin/settings/start-balance'),

  setStartBalance: (amount: number) =>
    request<{ ok: boolean; amount: number }>('/api/admin/settings/start-balance', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),

  setShopMode: (mode: 'soon' | 'live') =>
    request<{ ok: boolean; mode: string }>('/api/admin/shop/mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),

  /** Покупка: цена проверяется на сервере. */
  buyShopItem: (itemId: string) =>
    request<{ ok: boolean; balance: number; item?: { title: string } }>('/api/shop/buy', {
      method: 'POST',
      body: JSON.stringify({ itemId }),
    }),
  /** Билеты активности: баланс и прогресс до следующего. */
  getTickets: () => request<TicketSummary>('/api/tickets'),
  /** Полная картина турнира для страницы турнира. */
  getTournamentOverview: (tournamentId: string) =>
    request<TournamentOverview>(`/api/tournaments/${tournamentId}/overview`),
  /** Состояние турнира: уровень, блайнды, остаток времени. */
  getTournamentState: (tournamentId: string) =>
    request<TournamentState>(`/api/tournaments/${tournamentId}/state`),

  reentryTournament: (tournamentId: string) =>
    request<{ ok: boolean; reentries: number; stack: number }>(
      `/api/tournaments/${tournamentId}/reentry`,
      { method: 'POST' },
    ),
  /** Запустить турнир вручную (рассадка + часы). */
  startTournament: (tournamentId: string) =>
    request<{ started: boolean; tables: number }>(
      `/api/admin/tournaments/${tournamentId}/start`,
      { method: 'POST' },
    ),
  /** Регистрация на турнир: списание бай-ина. */
  registerTournament: (tournamentId: string) =>
    request<{ ok: boolean; buyin: number }>(`/api/tournaments/${tournamentId}/register`, {
      method: 'POST',
    }),

  unregisterTournament: (tournamentId: string) =>
    request<{ ok: boolean; refunded: number }>(`/api/tournaments/${tournamentId}/unregister`, {
      method: 'POST',
    }),

  getTournamentPlayers: (tournamentId: string) =>
    request<{
      players: Array<{
        userId: string;
        nickname: string;
        status: string;
        stack: number;
        registeredAt: string;
      }>;
    }>(`/api/tournaments/${tournamentId}/players`),
  /** Анонсы турниров для лобби. */
  getTournaments: () => request<{ tournaments: TournamentSummary[] }>('/api/tournaments'),
  /** История рук: список и разбор одной руки. */
  getHands: (params: { limit?: number; offset?: number; result?: 'all' | 'win' | 'lose' }) => {
    const search = new URLSearchParams();
    if (params.limit) search.set('limit', String(params.limit));
    if (params.offset) search.set('offset', String(params.offset));
    if (params.result) search.set('result', params.result);
    return request<{ hands: HandSummary[]; stats: HandStats; paging: { limit: number; offset: number } }>(
      `/api/hands?${search.toString()}`,
    );
  },

  getHand: (handId: string) => request<HandDetailData>(`/api/hands/${handId}`),
  /** Лист ожидания: встать в очередь или выйти из неё. */
  setWaitlist: (tableId: string, join: boolean) =>
    request<{ waitlist: number }>(`/api/tables/${tableId}/waitlist`, {
      method: 'POST',
      body: JSON.stringify({ join }),
    }),

  /** Сидаут: сохранить место, но не получать новые раздачи. */
  setSittingOut: (tableId: string, sittingOut: boolean) =>
    request<{ sittingOut: boolean }>(`/api/tables/${tableId}/sit-out`, {
      method: 'POST',
      body: JSON.stringify({ sittingOut }),
    }),

  /** Режим бога: карты соперников, только для супер-админа. */
  setGodMode: (tableId: string, enabled: boolean) =>
    request<{ enabled: boolean }>(`/api/tables/${tableId}/god`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  startHand: (tableId: string) =>
    request<{ ok: boolean }>(`/api/tables/${tableId}/start`, { method: 'POST' }),
};


/** Фейковые фишки для игры против ИИ. */
export interface BotWallet {
  balance: number;
  lastClaimAt: string;
  canClaim: boolean;
}

export interface BotStats {
  hands: number;
  wins: number;
  net: number;
}

export interface BotLeaderRow {
  userId: string;
  nickname: string;
  hands: number;
  wins: number;
  net: number;
}

export interface BotArenaMe {
  nickname: string;
  hands: number;
  wins: number;
  net: number;
  balance: number;
  canClaim: boolean;
  rank: number | null;
}
