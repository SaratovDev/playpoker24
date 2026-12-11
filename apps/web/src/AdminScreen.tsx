import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type AdminAuditRow,
  type AdminPlayerRow,
  type AdminReport,
  type InviteRow,
  type AdminTournamentRow,
  type CreateTournamentInput,
  type RakeReport,
  type PublicUser,
  type BackupItem,
  type TableSummary,
} from './api';
import { formatChips } from './format';
import { EconomyPanel } from './EconomyPanel';
import { ResetPanel } from './ResetPanel';
import { InviteQr } from './InviteQr';

interface AdminScreenProps {
  user: PublicUser;
  onBack: () => void;
}

type Tab = 'overview' | 'rake' | 'tournaments' | 'players' | 'invites' | 'audit' | 'backups' | 'awards' | 'tables' | 'economy' | 'reset';

const BASE_TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Обзор' },
  { id: 'rake', label: 'Рейк' },
  { id: 'tournaments', label: 'Турниры' },
  { id: 'players', label: 'Игроки' },
  { id: 'invites', label: 'Инвайты' },
  { id: 'audit', label: 'Аудит' },
  { id: 'backups', label: 'Бэкапы' },
  { id: 'awards', label: 'Награды' },
  { id: 'tables', label: 'Столы' },
  { id: 'economy', label: 'Экономика' },
  { id: 'reset', label: 'Сброс' },
];

const TABS = BASE_TABS;

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDay(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'short',
  });
}

/**
 * Админка клуба: оборот и рейк, игроки и касса, инвайты, журнал действий.
 * Всё, что раньше делалось из терминала, — здесь.
 */
const STANDARD_LEVELS: ReadonlyArray<readonly [number, number]> = [
  [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600],
  [400, 800], [500, 1000], [700, 1400], [1000, 2000], [1500, 3000],
  [2000, 4000], [3000, 6000], [4000, 8000], [5000, 10000], [7000, 14000],
  [10000, 20000], [15000, 30000],
];

function buildLevels(small: number, big: number) {
  const first: Array<readonly [number, number]> = [[small, big]];
  const rest = STANDARD_LEVELS.filter(([, bb]) => bb > big);
  const last = STANDARD_LEVELS[STANDARD_LEVELS.length - 1]!;
  const source = first.concat(rest.length > 0 ? rest : [last]);
  return source.slice(0, 18).map(([sb, bb], index) => ({
    level: index + 1,
    smallBlind: sb,
    bigBlind: bb,
    ante: 0,
  }));
}
export function AdminScreen({ user, onBack }: AdminScreenProps): React.JSX.Element {
  // Обычный админ видит только инвайты: деньги и карты — не его зона.
  const [tab, setTab] = useState<Tab>(() => (user.role === 'super_admin' ? 'overview' : 'invites'));
  const [report, setReport] = useState<AdminReport | null>(null);
  const [rake, setRake] = useState<RakeReport | null>(null);
  const [tournaments, setTournaments] = useState<AdminTournamentRow[] | null>(null);
  const [editing, setEditing] = useState<AdminTournamentRow | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editStatus, setEditStatus] = useState<string>('announced');
  const [editReason, setEditReason] = useState('');
  const [editBuyin, setEditBuyin] = useState('');
  const [editStack, setEditStack] = useState('');
  const [editRake, setEditRake] = useState('');
  const [editLevelMinutes, setEditLevelMinutes] = useState('10');
  const [editHidden, setEditHidden] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createName, setCreateName] = useState('Новый турнир');
  const [createBuyin, setCreateBuyin] = useState('250');
  const [createStack, setCreateStack] = useState('20000');
  const [createSb, setCreateSb] = useState('50');
  const [createBb, setCreateBb] = useState('100');
  const [createMinutes, setCreateMinutes] = useState('5');
  const [createRebuys, setCreateRebuys] = useState('1');
  const [createRake, setCreateRake] = useState('20');
  const [createStatus, setCreateStatus] = useState('registration');
  const [createStartsAt, setCreateStartsAt] = useState('');
  const [createMax, setCreateMax] = useState('');
  const [createBreakAfter, setCreateBreakAfter] = useState('6');
  const [createBreakMinutes, setCreateBreakMinutes] = useState('10');
  const [createPayout, setCreatePayout] = useState('50/30/20');
  const [players, setPlayers] = useState<AdminPlayerRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [invites, setInvites] = useState<InviteRow[] | null>(null);
const [audit, setAudit] = useState<AdminAuditRow[] | null>(null);
  const [backups, setBackups] = useState<BackupItem[] | null>(null);
  const [backupDir, setBackupDir] = useState<string>('');
  const [backupBusy, setBackupBusy] = useState(false);
const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<Array<{ number: number; current: boolean }>>([]);
  const [awardBusy, setAwardBusy] = useState<number | null>(null);
const [awardNotice, setAwardNotice] = useState<string | null>(null);
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [tableBlinds, setTableBlinds] = useState('5/10');
  const [tableSeats, setTableSeats] = useState('6');
  const [tableName, setTableName] = useState('');
  const [days, setDays] = useState(7);
  const [period, setPeriod] = useState<'day' | 'week' | 'month' | 'custom'>('week');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [allTimeRake, setAllTimeRake] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadReport = useCallback(async (period: number): Promise<void> => {
    try {
      setReport(await api.getAdminReport(period));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить отчёт');
    }
  }, []);

  const loadRake = useCallback(
    async (params: { days?: number; from?: string; to?: string }): Promise<void> => {
    try {
      const response = await api.getRake(params);
      setRake(response);
      setAllTimeRake(response.allTime.amount);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить рейк');
    }
  }, []);

  const loadTournaments = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getAdminTournaments();
      setTournaments(response.tournaments);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить турниры');
    }
  }, []);

  const loadPlayers = useCallback(async (query: string): Promise<void> => {
    try {
      const response = await api.getAdminPlayers(query);
      setPlayers(response.players);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить игроков');
    }
  }, []);

  const loadInvites = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getInvites();
      setInvites(response.invites);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить инвайты');
    }
  }, []);

  const loadAudit = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getAdminAudit();
      setAudit(response.entries);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить журнал');
    }
  }, []);

  /** Выдать или снять роль дилера: статус и иконка, без прав и без фишек. */
  const setDealerRole = useCallback(
    async (
      userId: string,
      role: 'player' | 'dealer' | 'admin' | 'super_admin',
    ): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        await api.setUserRole(userId, role);
        await loadPlayers(search);
        const labels: Record<string, string> = {
          player: 'Игрок',
          dealer: 'Дилер',
          admin: 'Админ',
          super_admin: 'Супер-админ',
        };
        setNotice(`Роль обновлена: ${labels[role] ?? role}`);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось сменить роль');
      } finally {
        setBusy(false);
      }
    },
    [search, loadPlayers],
  );

  /** Недели и ручная выдача наград: награды — деньги, поэтому только явно. */
  const loadWeeks = useCallback(async (): Promise<void> => {
    try {
      const rating = await api.getRating('all');
      setWeeks(rating.weeks.map((week) => ({ number: week.number, current: week.current })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить недели');
    }
  }, []);

  const awardWeek = useCallback(
    async (week: number): Promise<void> => {
      setAwardBusy(week);
      setAwardNotice(null);
      try {
        const result = await api.awardRatingWeek(week);
        setAwardNotice(
          result.awarded.length === 0
            ? `Week #${week}: выдавать нечего — награды уже выданы`
            : `Week #${week}: выдано ${result.awarded.length} наград, ${result.chips} фишек и ${result.tickets} билетов`,
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось выдать награды');
      } finally {
        setAwardBusy(null);
      }
    },
    [],
  );

  const loadTables = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getTables();
      setTables(response.tables);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить столы');
    }
  }, []);

  /** Освободить стол: все встают, стеки возвращаются в кошельки. */
  const clearTable = useCallback(async (tableId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await api.clearTable(tableId);
      await loadTables();
      setNotice('Стол освобождён');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось освободить стол');
    } finally {
      setBusy(false);
    }
  }, [loadTables]);

  /** Пауза или закрытие стола: стеки остаются, стол уходит из лобби. */
  const setTableStatus = useCallback(
    async (tableId: string, status: 'open' | 'paused' | 'closed'): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        await api.setTableStatus(tableId, status);
        await loadTables();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось сменить статус');
      } finally {
        setBusy(false);
      }
    },
    [loadTables],
  );

  const createTable = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const [small, big] = tableBlinds.split('/').map((value) => Number(value.trim()));
      if (!small || !big) throw new Error('Блайнды в формате 5/10');
      await api.createTable({
        name: tableName.trim() || ("Стол " + tableBlinds),
        smallBlind: small,
        bigBlind: big,
        maxSeats: Number(tableSeats),
      });
      setTableName('');
      await loadTables();
      setNotice('Стол создан');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать стол');
    } finally {
      setBusy(false);
    }
  }, [tableBlinds, tableSeats, tableName, loadTables]);

  /** Выдать билеты: бонус за активность или тест магазина. */
  const grantTickets = useCallback(
    async (player: AdminPlayerRow): Promise<void> => {
      const raw = window.prompt(`Сколько билетов выдать ${player.nickname}?`, '10');
      const amount = Number(raw);
      if (!raw || !Number.isFinite(amount) || amount <= 0) return;

      setBusy(true);
      setError(null);
      try {
        await api.grantTickets(player.id, Math.round(amount), 'выдача в админке');
        await loadPlayers(search);
        setNotice(`Выдано ${Math.round(amount)} билетов: ${player.nickname}`);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось выдать билеты');
      } finally {
        setBusy(false);
      }
    },
    [search, loadPlayers],
  );

  /** Блокировка: доступ закрывается, история и баланс остаются. */
  const toggleStatus = useCallback(
    async (player: AdminPlayerRow): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        const next = player.status === 'blocked' ? 'active' : 'blocked';
        await api.setUserStatus(player.id, next);
        await loadPlayers(search);
        setNotice(next === 'blocked' ? `Заблокирован: ${player.nickname}` : `Разблокирован: ${player.nickname}`);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось сменить статус');
      } finally {
        setBusy(false);
      }
    },
    [search, loadPlayers],
  );

  /** Синяя галочка: подтверждение аккаунта супер-админом. */
  const toggleVerification = useCallback(
    async (player: AdminPlayerRow): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        const next = player.verificationStatus === 'verified' ? 'unverified' : 'verified';
        await api.setVerification(player.id, next);
        await loadPlayers(search);
        setNotice(
          next === 'verified'
            ? `Верифицирован: ${player.nickname}`
            : `Верификация снята: ${player.nickname}`,
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось изменить верификацию');
      } finally {
        setBusy(false);
      }
    },
    [search, loadPlayers],
  );

  /** Удаление профиля: необратимо, поэтому просим ник для подтверждения. */
  const removePlayer = useCallback(
    async (player: AdminPlayerRow): Promise<void> => {
      const typed = window.prompt(
        `Удалить профиль ${player.nickname}? Введите ник для подтверждения`,
      );
      if (typed?.trim().toLowerCase() !== player.nickname.toLowerCase()) return;

      setBusy(true);
      setError(null);
      try {
        await api.deletePlayer(player.id);
        await loadPlayers(search);
        setNotice(`Профиль удалён: ${player.nickname}`);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось удалить профиль');
      } finally {
        setBusy(false);
      }
    },
    [search, loadPlayers],
  );

  const loadBackups = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getBackups();
      setBackups(response.items);
      setBackupDir(response.dir);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить копии');
    }
  }, []);

  /**
   * Копия снимается внутри сервера: только так можно безопасно забрать
   * файл базы, пока клуб работает.
   */
  const makeBackup = useCallback(async (): Promise<void> => {
    setBackupBusy(true);
    setBackupNotice(null);
    try {
      const result = await api.runBackup();
      const size = `${(result.bytes / (1024 * 1024)).toFixed(1)} МБ`;
      if (result.verified) {
        setBackupNotice(
          `Копия ${result.name} (${size}) проверена: игроков ${result.stats?.users ?? '?'}, проводок ${result.stats?.ledgerEntries ?? '?'}`,
        );
      } else {
        setBackupNotice(`Копия ${result.name} НЕ прошла проверку: ${result.problems.join('; ')}`);
      }
      await loadBackups();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Копия не снята');
    } finally {
      setBackupBusy(false);
    }
  }, [loadBackups]);

  useEffect(() => {
    void loadReport(days);
  }, [days, loadReport]);

  useEffect(() => {
    if (tab !== 'rake') return;

    if (period === 'custom') {
      if (customFrom && customTo) void loadRake({ from: customFrom, to: customTo });
      return;
    }

    // Пресеты считаем календарными днями, а не скользящими 24 часами:
    // «День» — это сегодня с полуночи, так понятнее в клубе.
    const today = new Date();
    const iso = (date: Date): string => date.toISOString().slice(0, 10);
    const span = period === 'day' ? 0 : period === 'week' ? 6 : 29;
    const fromDate = new Date(today.getTime() - span * 24 * 60 * 60 * 1000);

    void loadRake({ from: iso(fromDate), to: iso(today) });
  }, [tab, period, customFrom, customTo, loadRake]);

  useEffect(() => {
    if (allTimeRake === null) void loadRake({ days: 3650 });
  }, [allTimeRake, loadRake]);

  useEffect(() => {
    if (tab === 'tournaments' && tournaments === null) void loadTournaments();
    if (tab === 'players' && players === null) void loadPlayers('');
    if (tab === 'invites' && invites === null) void loadInvites();
  if (tab === 'audit' && audit === null) void loadAudit();
  if (tab === 'backups' && backups === null) void loadBackups();
  if (tab === 'awards' && weeks.length === 0) void loadWeeks();
  if (tab === 'tables' && tables === null) void loadTables();
  if (tab === 'economy' && report === null) void loadReport(30);
  }, [tab, players, invites, audit, tournaments, loadPlayers, loadInvites, loadAudit, loadTournaments]);

  async function createInvites(): Promise<void> {
    setBusy(true);
    setNotice(null);
    try {
      const response = await api.createInvites(5, 7);
      setNotice(`Создано кодов: ${response.invites.length}`);
      await loadInvites();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать инвайты');
    } finally {
      setBusy(false);
    }
  }

  async function creditPlayer(player: AdminPlayerRow): Promise<void> {
    const raw = window.prompt(`Сколько фишек начислить игроку ${player.nickname}?`, '1000');
    if (!raw) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) return;

    setBusy(true);
    try {
      await api.credit({ userId: player.id, amount: Math.round(amount), note: 'пополнение в клубе' });
      setNotice(`${player.nickname}: +${formatChips(Math.round(amount))}`);
      await loadPlayers(search);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось начислить');
    } finally {
      setBusy(false);
    }
  }

                function startEditTournament(row: AdminTournamentRow): void {
    setEditing(row);
    setEditDate(row.startsAt ? new Date(row.startsAt).toISOString().slice(0, 16) : '');
    setEditStatus(row.status);
    setEditBuyin(String(row.buyin));
    setEditStack(String(row.startingStack));
    setEditRake(String(row.rakePercent));
    setEditLevelMinutes(String(Math.round((row.levelSeconds ?? 600) / 60)));
    setEditHidden(false);
    setEditReason('');
    setNotice(null);
  }

  async function launchTournament(row: AdminTournamentRow): Promise<void> {
    if (!window.confirm(`Запустить турнир «${row.name}»? Участники будут рассажены, регистрация закроется.`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.startTournament(row.id);
      setNotice(`Турнир «${row.name}» запущен`);
      await loadTournaments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось запустить турнир');
    } finally {
      setBusy(false);
    }
  }
  async function saveTournament(): Promise<void> {
    if (!editing || editReason.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateTournament(editing.id, {
        reason: editReason.trim(),
        startsAt: editDate ? new Date(editDate).toISOString() : null,
        status: editStatus,
        hidden: editHidden,
        ...(user.role === 'super_admin'
          ? {
              buyin: Number(editBuyin) || editing.buyin,
              startingStack: Number(editStack) || editing.startingStack,
              rakePercent: Number(editRake) || editing.rakePercent,
              levelSeconds: (Number(editLevelMinutes) || 10) * 60,
            }
          : {}),
      });
      setNotice('Турнир обновлён, причина записана в аудит');
      setEditing(null);
      await loadTournaments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить турнир');
    } finally {
      setBusy(false);
    }
  }

  async function submitCreateTournament(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const input: CreateTournamentInput = {
        name: createName.trim() || 'Новый турнир',
        buyin: Number(createBuyin) || 250,
        startingStack: Number(createStack) || 20000,
        levelSeconds: (Number(createMinutes) || 5) * 60,
        breakAfterLevel: Number(createBreakAfter) || 0,
        breakSeconds: (Number(createBreakMinutes) || 0) * 60,
        payoutStructure: createPayout
          .split('/')
          .map((part) => Number(part.trim()))
          .filter((percent) => Number.isFinite(percent) && percent > 0)
          .map((percent, index) => ({ place: index + 1, percent })),
        rebuysAllowed: Number(createRebuys) || 0,
        rakePercent: Number(createRake) || 20,
        lateRegUntilLevel: 0,
        maxEntries: createMax ? Number(createMax) : null,
        startsAt: createStartsAt ? new Date(createStartsAt).toISOString() : null,
      status: createStatus,
        levels: buildLevels(Number(createSb) || 50, Number(createBb) || 100),
      };
      await api.createTournament(input);
      setNotice('Турнир создан');
      setCreating(false);
      await loadTournaments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать турнир');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="page admin-page">
      <header className="ultra-header">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">♠</span>
          <span className="ultra-brand-text">POKER <b>CLUB</b></span>
        </div>
        <div className="ultra-header-actions">
          <button type="button" className="link-button" onClick={onBack}>
            В лобби
          </button>
        </div>
      </header>

      <section className="admin-hero">
        <p className="lobby-hero-label">Admin</p>
        <h1 className="admin-hero-title">Управление клубом</h1>
        <p className="admin-hero-sub">{user.nickname}</p>
      </section>

      <div className="filter-row" role="tablist" aria-label="Разделы админки">
        {TABS.filter((entry) => {
            if (entry.id === 'reset') return user.role === 'super_admin';
            if (user.role === 'super_admin') return true;
            return entry.id === 'invites';
          }).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={tab === entry.id ? 'filter-chip is-active' : 'filter-chip'}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}
      {notice && <p className="form-note">{notice}</p>}

      {tab === 'overview' && (
        <>
          <section className="kpi-grid admin-kpi">
            <article className="ultra-card kpi">
              <span className="stat-label">Rake</span>
              <span className="stat-value">{report ? formatChips(report.totals.rake) : '—'}</span>
            </article>
            <article className="ultra-card kpi">
              <span className="stat-label">Оборот</span>
              <span className="stat-value">{report ? formatChips(report.totals.pot) : '—'}</span>
            </article>
            <article className="ultra-card kpi">
              <span className="stat-label">Рук</span>
              <span className="stat-value">{report?.totals.hands ?? '—'}</span>
            </article>
            <article className="ultra-card kpi">
              <span className="stat-label">Игроков</span>
              <span className="stat-value">{report?.totals.players ?? '—'}</span>
            </article>
          </section>

          <section className="admin-economy">
            <h3 className="card-title">Экономика клуба</h3>
            <div className="kpi-grid admin-kpi">
              <article className="ultra-card kpi">
                <span className="stat-label">На кошельках</span>
                <span className="stat-value">
                  {report ? formatChips(report.economy.wallets) : '—'}
                </span>
              </article>
              <article className="ultra-card kpi">
                <span className="stat-label">На столах</span>
                <span className="stat-value">
                  {report ? formatChips(report.economy.onTables) : '—'}
                </span>
              </article>
              <article className="ultra-card kpi">
                <span className="stat-label">Всего в системе</span>
                <span className="stat-value">
                  {report ? formatChips(report.economy.total) : '—'}
                </span>
              </article>
              <article className="ultra-card kpi">
                <span className="stat-label">Билеты</span>
                <span className="stat-value">
                  {report ? formatChips(report.economy.tickets) : '—'}
                </span>
              </article>
            </div>
            {report && report.economy.ledger !== report.economy.wallets && (
              <p className="admin-economy-warning">
                Журнал проводок расходится с кошельками: {formatChips(report.economy.ledger)}{' '}
                против {formatChips(report.economy.wallets)}. Запустите сверку кошельков.
              </p>
            )}
          </section>

          <p className="rake-alltime">
            Всего рейка за всё время: <b>{allTimeRake === null ? '…' : formatChips(allTimeRake)}</b>
          </p>

          <div className="filter-row">
            {[1, 7, 30].map((value) => (
              <button
                key={value}
                type="button"
                className={days === value ? 'filter-chip is-active' : 'filter-chip'}
                onClick={() => setDays(value)}
              >
                {value === 1 ? 'День' : value === 7 ? 'Неделя' : 'Месяц'}
              </button>
            ))}
          </div>

          <ul className="admin-report">
            {report?.daily.map((row) => (
              <li key={row.day} className="admin-report-row">
                <span className="admin-report-day">{formatDay(row.day)}</span>
                <span className="admin-report-hands">{row.hands} рук</span>
                <span className="admin-report-pot">оборот {formatChips(row.pot)}</span>
                <span className="admin-report-rake">рейк {formatChips(row.rake)}</span>
              </li>
            ))}
            {report && report.daily.length === 0 && (
              <li className="muted small">За период нет сыгранных рук.</li>
            )}
          </ul>
        </>
      )}

      {tab === 'rake' && (
        <>
          <div className="filter-row">
            <button
              type="button"
              className={period === 'day' ? 'filter-chip is-active' : 'filter-chip'}
              onClick={() => {
                setPeriod('day');
                setDays(1);
              }}
            >
              День
            </button>
            <button
              type="button"
              className={period === 'week' ? 'filter-chip is-active' : 'filter-chip'}
              onClick={() => {
                setPeriod('week');
                setDays(7);
              }}
            >
              Неделя
            </button>
            <button
              type="button"
              className={period === 'month' ? 'filter-chip is-active' : 'filter-chip'}
              onClick={() => {
                setPeriod('month');
                setDays(30);
              }}
            >
              Месяц
            </button>
            <button
              type="button"
              className={period === 'custom' ? 'filter-chip is-active' : 'filter-chip'}
              onClick={() => {
                setPeriod('custom');
                if (!customFrom) {
                  const now = new Date();
                  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
                  setCustomFrom(weekAgo.toISOString().slice(0, 10));
                  setCustomTo(now.toISOString().slice(0, 10));
                }
              }}
            >
              Период
            </button>
          </div>

          {period === 'custom' && (
            <div className="range-row">
              <input
                type="date"
                className="input"
                value={customFrom}
                max={customTo || undefined}
                onChange={(event) => setCustomFrom(event.target.value)}
                aria-label="Начало периода"
              />
              <span className="range-dash">—</span>
              <input
                type="date"
                className="input"
                value={customTo}
                min={customFrom || undefined}
                onChange={(event) => setCustomTo(event.target.value)}
                aria-label="Конец периода"
              />
            </div>
          )}

          <section className="ultra-card rake-hero">
            <p className="ultra-card-title">
              Rake за период
              {rake ? ` · ${new Date(rake.range.from).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })} — ${new Date(rake.range.to).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}` : ''}
            </p>
            <p className="rake-total">{rake ? formatChips(rake.totals.amount) : '—'}</p>
            <div className="rake-metrics">
              <span>
                <b>{rake?.totals.hands ?? '—'}</b> рук
              </span>
              <span>
                <b>{rake ? formatChips(Math.round(rake.totals.amount / Math.max(1, rake.totals.hands))) : '—'}</b> в среднем
              </span>
              <span>
                <b>{rake?.totals.capped ?? '—'}</b> у кэпа
              </span>
              <span>
                <b>{rake?.totals.noFlop ?? '—'}</b> без флопа
              </span>
            </div>
          </section>

          <section className="ultra-card chart-card">
            <p className="ultra-card-title">По дням</p>
            <div className="mini-chart rake-chart">
              {(rake?.daily ?? []).map((row) => {
                const max = Math.max(1, ...(rake?.daily ?? []).map((entry) => entry.amount));
  return (
                  <span
                    key={row.day}
                    className="mini-bar is-rake"
                    style={{ height: `${Math.max(6, Math.round((row.amount / max) * 100))}%` }}
                    title={`${row.day}: ${formatChips(row.amount)}`}
                  />
                );
              })}
              {rake && rake.daily.length === 0 && <span className="muted small">Нет данных</span>}
            </div>
          </section>

          {rake && rake.byTable.length > 0 && (
            <section className="ultra-card">
              <p className="ultra-card-title">По столам</p>
              <ul className="rake-tables">
                {rake.byTable.map((row) => (
                  <li key={row.tableId}>
                    <span>{row.name}</span>
                    <span className="rake-table-hands">{row.hands} рук</span>
                    <span className="rake-table-amount">{formatChips(row.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="ultra-card">
            <p className="ultra-card-title">Журнал списаний</p>
            <ul className="rake-log">
              {(rake?.recent ?? []).map((entry) => (
                <li key={entry.id}>
                  <span className="rake-log-main">
                    <span className="rake-log-table">{entry.tableName}</span>
                    <span className="rake-log-meta">
                      {formatDate(entry.createdAt)} · банк {formatChips(entry.pot)}
                    </span>
                  </span>
                  <span className="rake-log-amount">
                    {formatChips(entry.amount)}
                    {entry.capped ? <i className="rake-cap">cap</i> : null}
                  </span>
                </li>
              ))}
              {rake?.recent.length === 0 && <li className="muted small">Списаний пока нет.</li>}
            </ul>
          </section>
        </>
      )}
      {tab === 'tournaments' && (
        <>
          <button
            type="button"
            className="btn btn-call admin-wide"
            onClick={() => {
              setCreating(true);
              setNotice(null);
            }}
          >
            + Создать турнир
          </button>

          {creating && (
            <section className="ultra-card admin-editor">
              <p className="ultra-card-title">Новый турнир</p>

              <label className="field">
                <span className="field-label">Название</span>
                <input
                  className="input"
                  value={createName}
                  onChange={(event) => setCreateName(event.target.value)}
                />
              </label>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">Бай-ин</span>
                  <input
                    type="number"
                    className="input"
                    value={createBuyin}
                    onChange={(event) => setCreateBuyin(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Стартовый стек</span>
                  <input
                    type="number"
                    className="input"
                    value={createStack}
                    onChange={(event) => setCreateStack(event.target.value)}
                  />
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">Блайнд SB</span>
                  <input
                    type="number"
                    className="input"
                    value={createSb}
                    onChange={(event) => setCreateSb(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Блайнд BB</span>
                  <input
                    type="number"
                    className="input"
                    value={createBb}
                    onChange={(event) => setCreateBb(event.target.value)}
                  />
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">Раунд, минут</span>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    className="input"
                    value={createMinutes}
                    onChange={(event) => setCreateMinutes(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Ре-энтри</span>
                  <input
                    type="number"
                    min="0"
                    className="input"
                    value={createRebuys}
                    onChange={(event) => setCreateRebuys(event.target.value)}
                  />
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">Рейк, %</span>
                  <input
                    type="number"
                    className="input"
                    value={createRake}
                    onChange={(event) => setCreateRake(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Максимум участников</span>
                  <input
                    type="number"
                    className="input"
                    placeholder="без лимита"
                    value={createMax}
                    onChange={(event) => setCreateMax(event.target.value)}
                  />
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">Перерыв после уровня</span>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    className="input"
                    value={createBreakAfter}
                    onChange={(event) => setCreateBreakAfter(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Перерыв, минут</span>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    className="input"
                    value={createBreakMinutes}
                    onChange={(event) => setCreateBreakMinutes(event.target.value)}
                  />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Выплаты, % через /</span>
                <input
                  className="input"
                  placeholder="50/30/20"
                  value={createPayout}
                  onChange={(event) => setCreatePayout(event.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Статус</span>
                <select
                  className="input"
                  value={createStatus}
                  onChange={(event) => setCreateStatus(event.target.value)}
                >
                  <option value="announced">Анонс</option>
                  <option value="registration">Регистрация</option>
                </select>
              </label>

              <label className="field">
                <span className="field-label">Дата и время (необязательно)</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={createStartsAt}
                  onChange={(event) => setCreateStartsAt(event.target.value)}
                />
              </label>

              <button
                type="button"
                className="btn btn-call admin-wide"
                onClick={() => void submitCreateTournament()}
                disabled={busy || createName.trim().length < 2}
              >
                Создать
              </button>
              <button type="button" className="link-button" onClick={() => setCreating(false)}>
                Отмена
              </button>
            </section>
          )}

          <ul className="admin-list">
            {tournaments?.map((row) => (
              <li key={row.id} className="admin-row">
                <span className="admin-row-main">
                  <span className="admin-name">{row.name}</span>
                  <span className="admin-meta">
                    {row.status} ·{' '}
                    {row.startsAt
                      ? new Date(row.startsAt).toLocaleString('ru-RU', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'дата не назначена'}{' '}
                    · записалось {row.entries}
                  </span>
                </span>
                {row.status !== 'running' && row.status !== 'finished' && (
                  <button
                    type="button"
                    className="admin-action"
                    onClick={() => void launchTournament(row)}
                    disabled={busy}
                  >
                    Запустить
                  </button>
                )}
                <button
                  type="button"
                  className="admin-action"
                  onClick={() => startEditTournament(row)}
                >
                  Изменить
                </button>
              </li>
            ))}
            {tournaments === null && <li className="muted small">Загрузка…</li>}
          </ul>

          {editing && (
            <section className="ultra-card admin-editor">
              <p className="ultra-card-title">Правка · {editing.name}</p>

              <label className="field">
                <span className="field-label">Дата и время старта</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={editDate}
                  onChange={(event) => setEditDate(event.target.value)}
                />
              </label>

              <label className="field">
                <span className="field-label">Статус</span>
                <select
                  className="input"
                  value={editStatus}
                  onChange={(event) => setEditStatus(event.target.value)}
                >
                  <option value="draft">Черновик</option>
                  <option value="announced">Анонс</option>
                  <option value="registration">Регистрация</option>
                  <option value="running">Идёт</option>
                  <option value="finished">Завершён</option>
                </select>
              </label>

              {user.role === 'super_admin' && (
                <>
                  <label className="field">
                    <span className="field-label">Бай-ин</span>
                    <input
                      type="number"
                      className="input"
                      value={editBuyin}
                      onChange={(event) => setEditBuyin(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Стартовый стек</span>
                    <input
                      type="number"
                      className="input"
                      value={editStack}
                      onChange={(event) => setEditStack(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Длительность уровня, минуты</span>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      className="input"
                      value={editLevelMinutes}
                      onChange={(event) => setEditLevelMinutes(event.target.value)}
                    />
                  </label>

<label className="field">
                    <span className="field-label">Рейк, %</span>
                    <input
                      type="number"
                      className="input"
                      value={editRake}
                      onChange={(event) => setEditRake(event.target.value)}
                    />
                  </label>
                </>
              )}

              <label className="field admin-checkbox">
                <input
                  type="checkbox"
                  checked={editHidden}
                  onChange={(event) => setEditHidden(event.target.checked)}
                />
                <span>Скрыть из лобби</span>
              </label>

              <label className="field">
                <span className="field-label">Причина изменения (обязательно)</span>
                <input
                  className="input"
                  placeholder="Например: перенос на 21 декабря"
                  value={editReason}
                  onChange={(event) => setEditReason(event.target.value)}
                />
              </label>

              <button
                type="button"
                className="btn btn-call admin-wide"
                onClick={() => void saveTournament()}
                disabled={busy || editReason.trim().length < 3}
              >
                Сохранить
              </button>
              <button type="button" className="link-button" onClick={() => setEditing(null)}>
                Отмена
              </button>
            </section>
          )}
        </>
      )}
      {tab === 'players' && (
        <>
          <div className="admin-search">
            <input
              className="input"
              placeholder="Поиск по нику"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void loadPlayers(search);
              }}
            />
            <button
              type="button"
              className="btn btn-call"
              onClick={() => void loadPlayers(search)}
              disabled={busy}
            >
              Найти
            </button>
          </div>

          <ul className="admin-list">
            {players?.map((player) => (
              <li key={player.id} className="admin-row">
                <span className="admin-row-main">
                  <span className="admin-name">{player.nickname}</span>
                  <span className="admin-meta">
                    {player.role} · {player.tickets} бил. ·{' '}
                    {player.verificationStatus === 'verified' ? '✓ верифицирован' : 'без верификации'} ·{' '}
                    {player.status === 'blocked' ? 'заблокирован' : player.seated ? 'за столом' : 'в лобби'}
                  </span>
                </span>
                <span className="admin-balance">{formatChips(player.balance)}</span>
                {user.role === 'super_admin' && (
                  <button
                    type="button"
                    className={
                      player.verificationStatus === 'verified'
                        ? 'admin-action is-verified'
                        : 'admin-action'
                    }
                    onClick={() => void toggleVerification(player)}
                    disabled={busy}
                  >
                    {player.verificationStatus === 'verified' ? '✓ Верифицирован' : 'Верифицировать'}
                  </button>
                )}
                {user.role === 'super_admin' && (
                  <button
                    type="button"
                    className="admin-action"
                    onClick={() => void grantTickets(player)}
                    disabled={busy}
                  >
                    + билеты
                  </button>
                )}
                {user.role === 'super_admin' && player.id !== user.id && (
                  <button
                    type="button"
                    className="admin-action is-danger"
                    onClick={() => void removePlayer(player)}
                    disabled={busy}
                  >
                    Удалить
                  </button>
                )}
                {user.role === 'super_admin' && (
                  <button
                    type="button"
                    className="admin-action"
                    onClick={() => void toggleStatus(player)}
                    disabled={busy}
                  >
                    {player.status === 'blocked' ? 'Разблок' : 'Блок'}
                  </button>
                )}
                {user.role === 'super_admin' && player.id !== user.id && (
                  <select
                    className="admin-role-select"
                    value={player.role}
                    onChange={(event) => void setDealerRole(player.id, event.target.value as 'player' | 'dealer' | 'admin' | 'super_admin')}
                  >
                    <option value="player">Игрок</option>
                    <option value="dealer">Дилер</option>
                    <option value="admin">Админ</option>
                    <option value="super_admin">Супер-админ</option>
                  </select>
                )}
                <button
                  type="button"
                  className="admin-action"
                  onClick={() => void creditPlayer(player)}
                  disabled={busy}
                >
                  + фишки
                </button>
              </li>
            ))}
            {players?.length === 0 && <li className="muted small">Никого не нашли.</li>}
          </ul>
        </>
      )}

      {tab === 'invites' && (
        <>
          <button
            type="button"
            className="btn btn-call admin-wide"
            onClick={() => void createInvites()}
            disabled={busy}
          >
            Создать 5 кодов на 7 дней
          </button>

          <div className="invite-grid">
            {invites?.map((invite) => (
              <div key={invite.code} className="invite-item">
                {invite.usedAt ? (
                  <div className="invite-card is-used">
                    <span className="invite-code">{invite.code}</span>
                    <span className="invite-hint">использован {formatDate(invite.usedAt)}</span>
                  </div>
                ) : (
                  <InviteQr code={invite.code} />
                )}
                {invite.expiresAt && (
                  <span className="invite-meta">до {formatDate(invite.expiresAt)}</span>
                )}
              </div>
            ))}
            {invites?.length === 0 && <p className="muted small">Кодов пока нет.</p>}
          </div>
        </>
      )}

      {tab === 'backups' && (
        <section className="ultra-card">
          <div className="card-head">
            <h3 className="card-title">Резервные копии</h3>
            <button
              type="button"
              className="brutal-button is-primary"
              onClick={() => void makeBackup()}
              disabled={backupBusy}
            >
              {backupBusy ? 'Снимаю…' : 'Снять копию'}
            </button>
          </div>
          <p className="admin-meta">
            Каждая копия сразу проверяется восстановлением. Каталог: {backupDir || '—'}
          </p>
          {backupNotice && <p className="admin-notice">{backupNotice}</p>}
          <ul className="admin-list">
            {backups?.map((item) => (
              <li key={item.name} className="admin-row">
                <span className="admin-row-main">
                  <span className="admin-name">{item.name}</span>
                  <span className="admin-meta">
                    {(item.bytes / (1024 * 1024)).toFixed(1)} МБ · {formatDate(item.createdAt)}
                  </span>
                </span>
              </li>
            ))}
            {backups?.length === 0 && <li className="muted small">Копий пока нет.</li>}
          </ul>
        </section>
      )}

      {tab === 'tables' && (
        <>
          <section className="ultra-card">
            <div className="card-head">
              <h3 className="card-title">Создать стол</h3>
            </div>
            <div className="field-row">
              <label className="field">
                <span className="field-label">Название</span>
                <input
                  className="input"
                  value={tableName}
                  placeholder="Стол 5/10"
                  onChange={(event) => setTableName(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Блайнды</span>
                <input
                  className="input"
                  value={tableBlinds}
                  placeholder="5/10"
                  onChange={(event) => setTableBlinds(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Мест</span>
                <select
                  className="input"
                  value={tableSeats}
                  onChange={(event) => setTableSeats(event.target.value)}
                >
                  <option value="2">2 (Heads-Up)</option>
                  <option value="6">6-max</option>
                  <option value="9">9-max</option>
                </select>
              </label>
              <button
                type="button"
                className="brutal-button is-primary"
                onClick={() => void createTable()}
                disabled={busy}
              >
                Создать
              </button>
            </div>
          </section>

          <ul className="admin-list">
            {tables?.map((table) => (
              <li key={table.id} className="admin-row">
                <span className="admin-row-main">
                  <span className="admin-name">{table.name}</span>
                  <span className="admin-meta">
                    {table.smallBlind}/{table.bigBlind} ·{' '}
                    {table.maxSeats === 2 ? 'Heads-Up' : `${table.maxSeats}-max`} ·{' '}
                    {table.seated}/{table.maxSeats}
                  </span>
                  {table.players.length > 0 && (
                    <span className="admin-meta">
                      {table.players.map((player) => `${player.nickname} ${player.stack}`).join(' · ')}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="admin-action"
                  onClick={() => void clearTable(table.id)}
                  disabled={busy}
                >
                  Освободить
                </button>
                <button
                  type="button"
                  className="admin-action"
                  onClick={() => void setTableStatus(table.id, 'paused')}
                  disabled={busy}
                >
                  Пауза
                </button>
                <button
                  type="button"
                  className="admin-action"
                  onClick={() => void setTableStatus(table.id, 'open')}
                  disabled={busy}
                >
                  Открыть
                </button>
              </li>
            ))}
            {tables?.length === 0 && <li className="muted small">Столов нет.</li>}
          </ul>
        </>
      )}

      {tab === 'economy' && <EconomyPanel report={report} />}

      {tab === 'reset' && user.role === 'super_admin' && <ResetPanel />}

      {tab === 'awards' && (
        <section className="ultra-card">
          <div className="card-head">
            <h3 className="card-title">Награды недель</h3>
          </div>
          <p className="admin-meta">
            Фишки топ-3, билеты по местам и титулы. Повторная выдача ничего не дублирует.
          </p>
          {awardNotice && <p className="admin-notice">{awardNotice}</p>}
          <ul className="admin-list">
            {weeks.map((week) => (
              <li key={week.number} className="admin-row">
                <span className="admin-row-main">
                  <span className="admin-name">Week #{week.number}</span>
                  {week.current && <span className="admin-meta">идёт сейчас</span>}
                </span>
                <button
                  type="button"
                  className="admin-action"
                  disabled={awardBusy !== null}
                  onClick={() => void awardWeek(week.number)}
                >
                  {awardBusy === week.number ? 'Выдаю…' : 'Выдать награды'}
                </button>
              </li>
            ))}
            {weeks.length === 0 && <li className="muted small">Недели появятся после первых раздач.</li>}
          </ul>
        </section>
      )}

      {tab === 'audit' && (
        <ul className="admin-list">
          {audit?.map((entry) => (
            <li key={entry.id} className="admin-row">
              <span className="admin-row-main">
                <span className="admin-name">{entry.action}</span>
                <span className="admin-meta">
                  {entry.actor ?? 'система'} · {formatDate(entry.createdAt)}
                </span>
              </span>
            </li>
          ))}
          {audit?.length === 0 && <li className="muted small">Журнал пуст.</li>}
        </ul>
      )}
    </main>
  );
}
