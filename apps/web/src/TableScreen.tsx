import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  type ClientTableView,
  type PublicUser,
  type SeatView,
  type TournamentState,
  type TableStatePayload,
  type AchievementEarnedPayload,
} from './api';
import { formatChips } from './format';
import { TIMING, useAnimatedNumber, useBoardReveal } from './table-timing';
import { CardBack, CardSlot, PlayingCard } from './PlayingCard';
import { getSocket } from './socket';
import { useTableSounds, useTurnTicker } from './useTableSounds';
import { playSound, preloadSounds } from './sound';

const TURN_MS = 30_000;

/** Шесть позиций вокруг овала, отсчёт от своего места. */
const SEAT_POSITIONS = [
  { left: 50, top: 91 },
  { left: 8, top: 72 },
  { left: 8, top: 20 },
  { left: 50, top: 10 },
  { left: 92, top: 20 },
  { left: 92, top: 72 },
] as const;

const STAGE_LABEL: Record<string, string> = {
  preflop: 'PREFLOP',
  flop: 'FLOP',
  turn: 'TURN',
  river: 'RIVER',
  showdown: 'SHOWDOWN',
  settled: 'HAND OVER',
};

/** Девять мест по овалу в ландшафте: турнирный стол. */
const SEAT_POSITIONS_9 = [
  { left: 50, top: 80 },
  { left: 18, top: 78 },
  { left: 6, top: 58 },
  { left: 14, top: 28 },
  { left: 34, top: 12 },
  { left: 60, top: 10 },
  { left: 82, top: 20 },
  { left: 93, top: 46 },
  { left: 88, top: 78 },
] as const;

function positionsFor(maxSeats: number): ReadonlyArray<{ left: number; top: number }> {
  return maxSeats === 9 ? SEAT_POSITIONS_9 : SEAT_POSITIONS;
}

/** Куда встаёт фишка ставки перед игроком — та же формула, что у плашки. */
function betAnchor(
  seatIndex: number,
  seats: readonly SeatView[],
  seatOffset: number,
  maxSeats: number,
): { left: number; top: number } {
  const positions = positionsFor(maxSeats);
  const occupied = seats
    .filter((seat) => seat.userId !== null)
    .sort(
      (a, b) =>
        ((a.seatIndex - seatOffset + maxSeats) % maxSeats) -
        ((b.seatIndex - seatOffset + maxSeats) % maxSeats),
    );

  const index = occupied.findIndex((seat) => seat.seatIndex === seatIndex);
  const slot =
    occupied.length <= 1
      ? 0
      : Math.round((Math.max(0, index) * maxSeats) / occupied.length) % maxSeats;

  const base = positions[slot] ?? positions[0]!;
  const factor = maxSeats === 9 ? 0.42 : 0.34;
  return {
    left: base.left + (50 - base.left) * factor,
    top: base.top + (50 - base.top) * factor,
  };
}

/** Подпись последнего действия игрока — под ником, как в живом руме. */
function actionLabel(action: { type: string; amount: number | null } | null): string | null {
  if (!action) return null;
  const amount = action.amount;
  const withAmount = (title: string): string =>
    amount && amount > 0 ? `${title} ${formatChips(amount)}` : title;

  switch (action.type) {
    case 'fold':
      return 'FOLD';
    case 'check':
      return 'CHECK';
    case 'call':
      return withAmount('CALL');
    case 'bet':
      return withAmount('BET');
    case 'raise':
      return withAmount('RAISE');
    case 'all-in':
      return withAmount('ALL-IN');
    default:
      return action.type.toUpperCase();
  }
}

const RANK_LABEL: Record<string, string> = {
  'high-card': 'СТАРШАЯ КАРТА',
  pair: 'ПАРА',
  'two-pair': 'ДВЕ ПАРЫ',
  'three-of-a-kind': 'СЕТ',
  straight: 'СТРИТ',
  flush: 'ФЛЕШ',
  'full-house': 'ФУЛЛ-ХАУС',
  'four-of-a-kind': 'КАРЕ',
  'straight-flush': 'СТРИТ-ФЛЕШ',
  'royal-flush': 'РОЯЛ-ФЛЕШ',
};

interface TableScreenProps {
  user: PublicUser;
  tableId: string;
  onLeave: () => void;
  /** Ник за столом открывает публичный профиль игрока. */
  onOpenPublic: (nickname: string) => void;
  onOpenTournament?: (tournamentId: string) => void;
}

interface ActionAck {
  ok?: boolean;
  error?: string;
  message?: string;
}

export function TableScreen({
  user,
  tableId,
  onLeave,
  onOpenPublic,
  onOpenTournament,
}: TableScreenProps): React.JSX.Element {
  const [state, setState] = useState<TableStatePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [betAmount, setBetAmount] = useState(0);
  const [godOn, setGodOn] = useState(false);
const [sittingOut, setSittingOut] = useState(false);
  /** Подтверждение выхода: случайное нажатие не должно выкидывать из-за стола. */
  const [confirmLeave, setConfirmLeave] = useState(false);

  /** Панель закупки: посадка наблюдателя и докупка после обнуления. */
  const [buyinOpen, setBuyinOpen] = useState(false);
  const [buyinSeat, setBuyinSeat] = useState<number | null>(null);
  const [buyinAmount, setBuyinAmount] = useState('');
  const [buyinBalance, setBuyinBalance] = useState<number | null>(null);
  const [buyinBusy, setBuyinBusy] = useState(false);
  const [buyinError, setBuyinError] = useState<string | null>(null);
const [rebuyLeft, setRebuyLeft] = useState(0);
  const [buyinMode, setBuyinMode] = useState<'sit' | 'rebuy'>('sit');
  const [flights, setFlights] = useState<
    Array<{ id: string; left: number; top: number; dx: number; dy: number; delay: number }>
  >([]);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const prevContrib = useRef<Map<string, number>>(new Map());
  const [now, setNow] = useState(() => Date.now());

  const stateRef = useRef<TableStatePayload | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;

    void api
      .getTable(tableId)
      .then(({ view }) => {
        if (cancelled) return;
        setState((current) =>
          current ?? {
            tableId,
            view,
            presence: [],
            deadline: null,
            serverTime: Date.now(),
            lastHand: null,
          },
        );
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить стол');
      });

    const socket = getSocket();

    const onState = (payload: TableStatePayload): void => {
      if (payload.tableId !== tableId) return;
      stateRef.current = payload;
      setState(payload);
      setError(null);
    };
    const onConnect = (): void => {
      socket.emit('table:subscribe', { tableId });
    };
    const onConnectError = (cause: Error): void => setError(cause.message);

    const onAchievement = (payload: AchievementEarnedPayload): void => {
      if (payload.tableId !== tableId) return;
      const first = payload.achievements[0];
      if (!first) return;

      if (payload.userId === user.id) {
        // Своё достижение показываем модалкой на пять секунд.
        playSound('achievement');
        setMyAchievement(first);
        window.setTimeout(() => setMyAchievement(null), 5_000);
        return;
      }

      playSound('message');

      // Чужое — короткой строкой за столом.
      const id = `ach-${payload.handId}-${payload.userId}-${first.code}`;
      setTableMentions((current) => [
        ...current.filter((item) => item.id !== id),
        { id, text: `${payload.nickname}: ${first.title}` },
      ]);
      window.setTimeout(() => {
        setTableMentions((current) => current.filter((item) => item.id !== id));
      }, 4_000);
    };

    socket.on('table:state', onState);
    socket.on('achievement:earned', onAchievement);
    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);

    if (socket.connected) socket.emit('table:subscribe', { tableId });

    return () => {
      cancelled = true;
      socket.off('table:state', onState);
      socket.off('achievement:earned', onAchievement);
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.emit('table:leave', { tableId });
    };
  }, [tableId]);

  const view = state?.view ?? null;

  useEffect(() => {
    preloadSounds();
  }, []);

  useTableSounds({ state, userId: user.id });
  useTurnTicker({ state, userId: user.id });
  const mySeat = view?.seats.find((seat) => seat.isSelf) ?? null;
  const isMyTurn = Boolean(view && mySeat && view.actor === user.id);
  const seatSittingOut = mySeat?.isSittingOut ?? false;
  const isLandscape = view?.table.maxSeats === 9;
  const [portrait, setPortrait] = useState(false);
  const [tournamentState, setTournamentState] = useState<TournamentState | null>(null);
  const [myAchievement, setMyAchievement] = useState<{
    title: string;
    tier: string;
    legend: string;
  } | null>(null);
  const [tableMentions, setTableMentions] = useState<Array<{ id: string; text: string }>>([]);

  const [finishedResult, setFinishedResult] = useState<{
    place: number | null;
    prize: number;
  } | null>(null);
  const seatedCount = view?.seats.filter((seat) => seat.userId !== null).length ?? 0;
  const bigBlind = view?.table.bigBlind ?? 10;

  const localDeadline = useMemo(() => {
    if (!state?.deadline) return null;
    return Date.now() + (state.deadline - state.serverTime);
  }, [state]);

  const remainingMs = localDeadline ? Math.max(0, localDeadline - now) : 0;
  const timerProgress = localDeadline ? Math.min(1, remainingMs / TURN_MS) : 0;

  const actorNickname =
    view?.seats.find((seat) => seat.userId === view.actor)?.nickname ?? '—';

  useEffect(() => {
    const tournamentId = view?.table.tournamentId ?? null;
    if (!tournamentId) return;

    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const state = await api.getTournamentState(tournamentId);
        if (!cancelled) setTournamentState(state);

        if (state.status === 'finished') {
          const overview = await api.getTournamentOverview(tournamentId);
          if (!cancelled) {
            setFinishedResult({ place: overview.myPlace, prize: overview.myPrize });
          }
        }
      } catch {
        // Часы ещё не запущены или турнир не идёт.
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [view?.table.tournamentId]);
  useEffect(() => {
    if (!isLandscape) return;

    const check = (): void => setPortrait(window.innerHeight > window.innerWidth);
    check();
    window.addEventListener('resize', check);

    // На Android поворот можно заблокировать; на iOS — только подсказать.
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (value: string) => Promise<void>;
    };
    void orientation?.lock?.('landscape').catch(() => undefined);

    return () => window.removeEventListener('resize', check);
  }, [isLandscape]);

  const send = useCallback(
    (action: { type: string; amount?: number }): void => {
      const current = stateRef.current;
      if (!current || busy) return;
      setBusy(true);
      setError(null);

      getSocket().emit(
        'table:action',
        { tableId, action, expectedVersion: current.view.version },
        (response: ActionAck) => {
          setBusy(false);
          if (response?.ok) return;
          if (response?.error === 'not_your_turn' || response?.error === 'stale_state') {
            return;
          }
          setError(response?.message ?? 'Действие не принято');
        },
      );
    },
    [busy, tableId],
  );


  async function toggleSitOut(): Promise<void> {
    const next = sittingOut ? false : true;
    setSittingOut(next);
    try {
      const result = await api.setSittingOut(tableId, next);
      setSittingOut(result.sittingOut);
    } catch (cause) {
      setSittingOut(!next);
      setError(cause instanceof Error ? cause.message : 'Сидаут недоступен');
    }
  }

  async function toggleGod(): Promise<void> {
    const next = !godOn;
    try {
      const result = await api.setGodMode(tableId, next);
      setGodOn(result.enabled);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Режим бога недоступен');
    }
  }

  /** Открыть панель закупки: наблюдатель выбирает место, обнулившийся докупается. */
  async function openBuyin(seatIndex: number | null = null): Promise<void> {
    const min = view?.table.minBuyin ?? 0;
    const max = view?.table.maxBuyin ?? 0;
    const bb = view?.table.bigBlind ?? 10;
    // После таймаута возвращаемся ровно с тем стеком, что был.
    const preferred =
      view?.timeoutReturn ??
      Math.max(min, Math.min(max || min, bb * 100));

    setBuyinMode('sit');
    setBuyinSeat(seatIndex);
    setBuyinAmount(String(preferred));
    setBuyinError(null);
    setBuyinOpen(true);

    try {
      const response = await api.getWallet();
      setBuyinBalance(response.wallet.balance);
    } catch {
      setBuyinBalance(null);
    }
  }

  async function submitBuyin(amount: number): Promise<void> {
    if (buyinBusy) return;
    setBuyinBusy(true);
    setBuyinError(null);

    try {
      if (view?.rebuy) {
        await api.rebuy(tableId, amount);
      } else {
        await api.sit(tableId, amount, buyinSeat ?? undefined);
      }
      setBuyinOpen(false);
    } catch (cause) {
      setBuyinError(cause instanceof Error ? cause.message : 'Не удалось сесть за стол');
    } finally {
      setBuyinBusy(false);
    }
  }

  /** Обнулился — сразу показываем докупку и ведём отсчёт. */
  useEffect(() => {
    if (!view?.rebuy) {
      setRebuyLeft(0);
      return;
    }

    setBuyinMode('rebuy');
    setBuyinOpen(true);
    setBuyinError(null);
    setBuyinAmount((current) => {
      const numeric = Number(current);
      return numeric >= view.rebuy!.minBuyin && numeric <= view.rebuy!.maxBuyin
        ? current
        : String(view.rebuy!.minBuyin);
    });
    void api
      .getWallet()
      .then((response) => setBuyinBalance(response.wallet.balance))
      .catch(() => setBuyinBalance(null));
  }, [view?.rebuy?.minBuyin, view?.rebuy?.maxBuyin]);

  // Окно докупки закрылось (докупился или время вышло) — убираем панель.
  useEffect(() => {
    if (!view?.rebuy && buyinMode === 'rebuy') {
      setBuyinOpen(false);
      setBuyinMode('sit');
    }
  }, [view?.rebuy, buyinMode]);

  useEffect(() => {
    if (!view?.rebuy) {
      setRebuyLeft(0);
      return;
    }

    setRebuyLeft(view.rebuy.secondsLeft);
    const timer = setInterval(() => {
      setRebuyLeft((value) => Math.max(0, value - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [view?.rebuy?.secondsLeft]);

  /**
   * Выход из-за стола. Сервер либо сразу снимает место и возвращает стек,
   * либо (если идёт раздача) фолдит игрока и снимает место после неё.
   * Экран в любом случае уходит в лобби сразу — ждать конца раздачи не нужно.
   */
  async function leave(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setConfirmLeave(false);
    try {
      await api.leave(tableId);
    } catch {
      // Выход принудительный: уходим в любом случае.
    }
    onLeave();
  }

  const foldOption = view?.actions.find((option) => option.type === 'fold');
  const checkOption = view?.actions.find((option) => option.type === 'check');
  const callOption = view?.actions.find((option) => option.type === 'call');
  const raiseOption = view?.actions.find(
    (option) => option.type === 'raise' || option.type === 'bet',
  );
  const allInOption = view?.actions.find((option) => option.type === 'all-in');

  const raiseMin = raiseOption?.min ?? 0;
  const raiseMax = raiseOption?.max ?? 0;
  const canRaise = Boolean(raiseOption) && isMyTurn && raiseMax >= raiseMin;

  useEffect(() => {
    if (!raiseOption) {
      setBetAmount(0);
      return;
    }
    const threeBb = Math.max(raiseMin, Math.min(raiseMax, Math.round(bigBlind * 3)));
    setBetAmount((current) =>
      current >= raiseMin && current <= raiseMax ? current : threeBb,
    );
  }, [raiseOption, raiseMin, raiseMax]);

  /** Держим ставку в допустимых границах движка. */
  function clampBet(value: number): number {
    return Math.max(raiseMin, Math.min(raiseMax, Math.round(value)));
  }

  /** Шаг на один большой блайнд: так удобнее подбирать размер. */
  function nudge(delta: number): void {
    setBetAmount(clampBet(betAmount + delta));
  }

  function preset(value: number): void {
    setBetAmount(clampBet(value));
  }

  const boardCards = view
    ? [
        ...(view.board.flop ?? []),
        ...(view.board.turn ? [view.board.turn] : []),
        ...(view.board.river ? [view.board.river] : []),
      ]
    : [];

  // Улица приходит целиком, но показываем карты по одной: так флоп «собирается»
  // перед глазами, и игрок успевает связать его со своей рукой.
  const revealedBoardCount = useBoardReveal(boardCards);
  const visibleBoard = boardCards.slice(0, revealedBoardCount);

  const seatOffset = mySeat?.seatIndex ?? 0;

  /**
   * Конец улицы: фишки перед игроками уезжают в плашку банка, а не исчезают.
   * Считаем смещение в пикселях один раз при вылете, дальше работает transform.
   */
  useEffect(() => {
    if (!view) return;

    const rect = tableRef.current?.getBoundingClientRect();
    const spawned: Array<{
      id: string;
      left: number;
      top: number;
      dx: number;
      dy: number;
      delay: number;
    }> = [];

    for (const seat of view.seats) {
      if (!seat.userId) continue;
      const before = prevContrib.current.get(seat.userId) ?? 0;
      if (before <= 0 || seat.contribution > 0) continue;

      const anchor = betAnchor(seat.seatIndex, view.seats, seatOffset, view.table.maxSeats);
      const dx = rect ? ((50 - anchor.left) / 100) * rect.width : 0;
      const dy = rect ? ((18 - anchor.top) / 100) * rect.height : 0;

      spawned.push({
        id: `${seat.userId}-${Date.now()}-${spawned.length}`,
        left: anchor.left,
        top: anchor.top,
        dx,
        dy,
        delay: spawned.length * 45,
      });
    }

    const next = new Map<string, number>();
    for (const seat of view.seats) {
      if (seat.userId) next.set(seat.userId, seat.contribution);
    }
    prevContrib.current = next;

    if (spawned.length === 0) return;

    setFlights((current) => [...current, ...spawned]);
    const ids = new Set(spawned.map((flight) => flight.id));
    window.setTimeout(() => {
      setFlights((current) => current.filter((flight) => !ids.has(flight.id)));
    }, 900);
  }, [view?.stage, view?.potTotal, seatOffset]);

  useEffect(() => {
    if (mySeat) setSittingOut(mySeat.isSittingOut);
  }, [mySeat?.isSittingOut]);

  /**
   * Банк едет к победителю. Отдельный полёт от «фишки в банк»: здесь фишки
   * идут из центра к панели выигравшего, и это единственный момент, когда
   * деньги меняют владельца на экране.
   */
  useEffect(() => {
    if (!view || view.inHand || !state?.lastHand) return;

    const rect = tableRef.current?.getBoundingClientRect();
    const payouts = state.lastHand.payouts ?? [];
    if (payouts.length === 0) return;

    const spawned: Array<{
      id: string;
      left: number;
      top: number;
      dx: number;
      dy: number;
      delay: number;
    }> = [];

    for (const payout of payouts) {
      const seat = view.seats.find((entry) => entry.userId === payout.playerId);
      if (!seat) continue;

      const anchor = betAnchor(seat.seatIndex, view.seats, seatOffset, view.table.maxSeats);
      const dx = rect ? ((anchor.left - 50) / 100) * rect.width : 0;
      const dy = rect ? ((anchor.top - 18) / 100) * rect.height : 0;

      spawned.push({
        id: `pot-${payout.playerId}-${Date.now()}`,
        left: 50,
        top: 18,
        dx,
        dy,
        delay: spawned.length * 60,
      });
    }

    if (spawned.length === 0) return;

    setFlights((current) => [...current, ...spawned]);
    const ids = new Set(spawned.map((flight) => flight.id));
    const timer = window.setTimeout(() => {
      setFlights((current) => current.filter((flight) => !ids.has(flight.id)));
    }, 900);

    return () => window.clearTimeout(timer);
  }, [state?.lastHand?.handId, view?.inHand, seatOffset]);

  const showResults = Boolean(view && !view.inHand && state?.lastHand);
  const winners = useMemo(() => {
    const map = new Map<string, number>();
    if (!showResults || !state?.lastHand) return map;
    for (const payout of state.lastHand.payouts) {
      map.set(payout.playerId, (map.get(payout.playerId) ?? 0) + payout.amount);
    }
    return map;
  }, [showResults, state]);

  const revealed = view?.revealed ?? {};
  const handRanks = view?.handRanks ?? {};

  /**
   * Победная комбинация крупным планом. Показываем только на шоудауне и
   * пока итоги раздачи на экране: сервер держит паузу четыре секунды.
   */
  const showdownBanner = useMemo(() => {
    if (!showResults || !state?.lastHand?.showdown) return null;
    const winner = state.lastHand.winners?.[0];
    if (!winner) return null;
    const rank = state.lastHand.ranks?.[winner.userId];
    return {
      nickname: winner.nickname,
      amount: winner.amount,
      label: rank ? (RANK_LABEL[rank.rankClass] ?? rank.rankClass) : null,
      cards: rank?.bestFive ?? [],
    };
  }, [showResults, state]);

  const winnerText = useMemo(() => {
    if (!showResults || !state?.lastHand || !view) return null;
    const parts = [...winners.entries()].map(([playerId, amount]) => {
      const seat = view.seats.find((entry) => entry.userId === playerId);
      return `${seat?.nickname ?? '—'} +${formatChips(amount)}`;
    });
    return parts.length > 0 ? parts.join(', ') : null;
  }, [showResults, state, view, winners]);

const pot = view?.potTotal ?? 0;
  // Банк догоняет новое значение плавно: скачок числа читается как сбой.
  const shownPot = useAnimatedNumber(showResults && state?.lastHand ? state.lastHand.pot : pot);

    const potTotal = pot;

  return (
    <div className={isLandscape ? "table-page is-landscape" : "table-page"}>
      {isLandscape && portrait && (
        <div className="rotate-overlay">
          <span className="rotate-icon" aria-hidden="true">⟳</span>
          <p>Поверните телефон горизонтально</p>
        </div>
      )}

      {myAchievement && (
        <div className="table-achievement" role="status" aria-live="polite">
          <div className="table-achievement-glow" aria-hidden="true" />
          <span className="table-achievement-kicker">Новое достижение</span>
          <span className="table-achievement-title">{myAchievement.title}</span>
          <span className="table-achievement-legend">{myAchievement.legend}</span>
        </div>
      )}

      {tableMentions.length > 0 && (
        <div className="table-mentions" aria-live="polite">
          {tableMentions.map((mention) => (
            <span key={mention.id} className="table-mention">
              {mention.text}
            </span>
          ))}
        </div>
      )}

      {view?.timeoutReturn && !mySeat && (
        <div className="timeout-return" role="status">
          <span className="timeout-return-text">
            Вы вышли из-за стола по таймауту. Стек сохранён.
          </span>
          <button
            type="button"
            className="brutal-button is-primary timeout-return-action"
            onClick={() => void openBuyin(null)}
          >
            Вернуться с {formatChips(view.timeoutReturn)}
          </button>
        </div>
      )}

      {finishedResult && (
        <div className="tournament-finish-overlay">
          <div className="tournament-finish-card">
            <p className="tournament-finish-kicker">Турнир завершён</p>
            <p className="tournament-finish-place">
              {finishedResult.place ? `${finishedResult.place} место` : 'Вне зачёта'}
            </p>
            <p className="tournament-finish-prize">
              {finishedResult.prize > 0
                ? `Приз ${formatChips(finishedResult.prize)} зачислен на баланс`
                : 'Призовое место не оплачивается'}
            </p>
            <button
              type="button"
              className="btn btn-call"
              onClick={() => {
                const tournamentId = view?.table.tournamentId;
                if (tournamentId && onOpenTournament) onOpenTournament(tournamentId);
                else onLeave();
              }}
            >
              Турнирная таблица
            </button>
          </div>
        </div>
      )}
      {buyinOpen && view && (
        <TableBuyinModal
          title={buyinMode === 'rebuy' ? 'Докупить фишки?' : 'Сесть за стол'}
          hint={
            buyinMode === 'rebuy'
              ? 'Обнулился стек. Докупитесь из баланса, иначе место освободится и вы останетесь наблюдать.'
              : 'Выберите место и сумму закупки. Фишки спишутся с баланса.'
          }
          min={buyinMode === 'rebuy' ? (view.rebuy?.minBuyin ?? view.table.minBuyin) : view.table.minBuyin}
          max={buyinMode === 'rebuy' ? (view.rebuy?.maxBuyin ?? view.table.maxBuyin) : view.table.maxBuyin}
          bigBlind={view.table.bigBlind}
          balance={buyinBalance}
          amount={buyinAmount}
          onAmount={setBuyinAmount}
          freeSeats={
            buyinMode === 'rebuy'
              ? null
              : view.seats.filter((seat) => seat.userId === null).map((seat) => seat.seatIndex)
          }
          seatIndex={buyinSeat}
          onSeat={setBuyinSeat}
          countdown={buyinMode === 'rebuy' ? rebuyLeft : null}
          busy={buyinBusy}
          error={buyinError}
          confirmLabel={buyinMode === 'rebuy' ? 'Докупить' : 'Сесть'}
          cancelLabel={buyinMode === 'rebuy' ? 'В наблюдатели' : 'Отмена'}
          onConfirm={() => void submitBuyin(Number(buyinAmount))}
          onCancel={() => setBuyinOpen(false)}
        />
      )}

      {confirmLeave && (
        <div className="table-modal-overlay" role="dialog" aria-modal="true">
          <div className="table-modal">
            <p className="table-modal-kicker">Выход</p>
            <h3 className="table-modal-title">Выйти из-за стола?</h3>
            <p className="table-modal-text">
              Стек {formatChips(mySeat?.stack ?? 0)} вернётся в кошелёк.
              {view?.inHand
                ? ' Идёт раздача: вы сфолдите и выйдете сразу после неё.'
                : ' Место освободится сразу.'}
            </p>
            <div className="table-modal-actions">
              <button
                type="button"
                className="btn btn-fold"
                onClick={() => void leave()}
                disabled={busy}
              >
                Выйти
              </button>
              <button
                type="button"
                className="btn btn-call"
                onClick={() => setConfirmLeave(false)}
              >
                Остаться
              </button>
            </div>
          </div>
        </div>
      )}

      {sittingOut && mySeat && (
        <div className="sitout-banner">
          <span className="sitout-banner-text">
            Сидаут · вы наблюдаете. Раздачи не начинаются, место сохранено.
          </span>
          <button
            type="button"
            className="sitout-banner-button"
            onClick={() => void toggleSitOut()}
          >
            Вернуться в игру
          </button>
        </div>
      )}

      <header className="table-top">
        <div className="table-meta">
          <span className="table-name">{view?.table.name ?? 'Стол'}</span>
          {tournamentState?.level ? (
            <span className="table-blinds">
              LVL {tournamentState.level.level} ·{' '}
              {view?.handBlinds?.smallBlind ?? tournamentState.level.smallBlind}/
              {view?.handBlinds?.bigBlind ?? tournamentState.level.bigBlind} ·{' '}
              {tournamentState.level.onBreak
                ? `перерыв ${Math.floor(tournamentState.level.secondsLeft / 60)}:${String(tournamentState.level.secondsLeft % 60).padStart(2, '0')}`
                : `${Math.floor(tournamentState.level.secondsLeft / 60)}:${String(tournamentState.level.secondsLeft % 60).padStart(2, '0')} · в игре ${tournamentState.alive}`}
            </span>
          ) : (
            <span className="table-blinds">
              {view ? `${view.table.smallBlind}/${view.table.bigBlind}` : ''} · {seatedCount}/
              {view?.table.maxSeats ?? 6}
            </span>
          )}
        </div>
        <div className="table-top-actions">
          {!mySeat && view && (
            <button type="button" className="table-seat" onClick={() => void openBuyin()}>
              Сесть за стол
            </button>
          )}
          {mySeat && (
            <button
              type="button"
              className={sittingOut ? 'god-button is-on' : 'god-button'}
              onClick={() => void toggleSitOut()}
            >
              {sittingOut ? 'Вернуться' : 'Сидаут'}
            </button>
          )}
          {user.role === 'super_admin' && (
            <button
              type="button"
              className={godOn ? 'god-button is-on' : 'god-button'}
              onClick={() => void toggleGod()}
              title="Показать карты соперников"
            >
              👁 Карты
            </button>
          )}
          <button
            type="button"
            className="table-exit"
            onClick={() => setConfirmLeave(true)}
            disabled={busy}
          >
            Выйти в лобби
          </button>
        </div>
      </header>

      <div className="table-area">
        <div className="poker-table" ref={tableRef}>
          <div className="pot-container">
            <span className="pot-label">Общий банк</span>
            <span className="pot-amount">{formatChips(shownPot)}</span>
          </div>

<div className="board" data-revealed={revealedBoardCount} data-total={boardCards.length}>
            {boardCards.length === 0 ? (
              <span className="board-hint">
                {view?.inHand
                  ? STAGE_LABEL[view.stage ?? 'preflop']
                  : seatedCount > 0
                    ? 'Ожидание раздачи'
                    : 'Стол свободен'}
              </span>
            ) : (
              <>
                {visibleBoard.map((card) => (
                  <PlayingCard key={card} card={card} dealt />
                ))}
                {Array.from({ length: 5 - visibleBoard.length }).map((_, index) => (
                  <CardSlot key={`slot-${index}`} />
                ))}
              </>
            )}
          </div>

          <div className="center-text">
            {winnerText ? <span className="center-win">Банк: {winnerText}</span> : null}
          </div>

          {showdownBanner && (
            <div className="showdown-banner" aria-live="polite">
              <span className="showdown-kicker">Шоудаун</span>
              {showdownBanner.label && (
                <span className="showdown-rank">{showdownBanner.label}</span>
              )}
              <span className="showdown-winner">
                {showdownBanner.nickname} +{formatChips(showdownBanner.amount)}
              </span>
              {showdownBanner.cards.length > 0 && (
                <div className="showdown-cards">
                  {showdownBanner.cards.map((card) => (
                    <PlayingCard key={card} card={card} size="big" />
                  ))}
                </div>
              )}
            </div>
          )}

          {view &&
            (() => {
              const maxSeats = view.table.maxSeats;
              const occupied = view.seats
                .filter((seat) => seat.userId !== null)
                .sort(
                  (a, b) =>
                    ((a.seatIndex - seatOffset + maxSeats) % maxSeats) -
                    ((b.seatIndex - seatOffset + maxSeats) % maxSeats),
                );

              return occupied.map((seat, index) => {
                const slot =
                  occupied.length <= 1
                    ? 0
                    : Math.round((index * maxSeats) / occupied.length) % maxSeats;
                const positions = positionsFor(view.table.maxSeats);
                const position = positions[slot] ?? positions[0]!;
                const godCards = view.godCards ?? {};
                const cards = seat.userId
                  ? (godCards[seat.userId] ?? revealed[seat.userId])
                  : undefined;

                return (
                  <SeatBox
                    key={seat.seatIndex}
                    seat={seat}
                    position={position}
                    isActor={seat.isActor}
                    isDealer={view.dealerSeat === seat.seatIndex}
                    isSmallBlind={seat.userId !== null && view.smallBlindPlayerId === seat.userId}
                    isBigBlind={seat.userId !== null && view.bigBlindPlayerId === seat.userId}
                    progress={seat.isActor ? timerProgress : 0}
                    revealedCards={cards ?? null}
                    ownCards={seat.isSelf ? view.holeCards : null}
                    winAmount={seat.userId ? (winners.get(seat.userId) ?? 0) : 0}
                    rankLabel={
                      seat.userId && handRanks[seat.userId]
                        ? (RANK_LABEL[handRanks[seat.userId]!.rankClass] ??
                          handRanks[seat.userId]!.rankClass)
                        : null
                    }
                    inHand={view.inHand}
                    dealDelay={index * TIMING.dealCard}
                    onOpenNickname={onOpenPublic}
                  />
                );
              });
            })()}

          {/* Ставки — на сукне перед игроком */}
          {view &&
            (() => {
              const maxSeats = view.table.maxSeats;
              const occupied = view.seats
                .filter((seat) => seat.userId !== null)
                .sort(
                  (a, b) =>
                    ((a.seatIndex - seatOffset + maxSeats) % maxSeats) -
                    ((b.seatIndex - seatOffset + maxSeats) % maxSeats),
                );

              return occupied.map((seat, index) => {
                if (seat.contribution <= 0) return null;
                const slot =
                  occupied.length <= 1
                    ? 0
                    : Math.round((index * maxSeats) / occupied.length) % maxSeats;
                const anchor = seat.isSelf
                  ? { left: 24, top: 74 }
                  : (() => {
                      const positions = positionsFor(maxSeats);
                      const base = positions[slot] ?? positions[0]!;
                      const factor = maxSeats === 9 ? 0.42 : 0.34;
                      return {
                        left: base.left + (50 - base.left) * factor,
                        top: base.top + (50 - base.top) * factor,
                      };
                    })();

                return (
                  <span
                    key={`bet-${seat.seatIndex}`}
                    className="table-bet"
                    style={{ left: `${anchor.left}%`, top: `${anchor.top}%` }}
                  >
                    <i className="chip-icon" aria-hidden="true" />
                    {formatChips(seat.contribution)}
                  </span>
                );
              });
            })()}

          {flights.map((flight) => (
            <span
              key={flight.id}
              className="chip-flight"
              style={{
                left: `${flight.left}%`,
                top: `${flight.top}%`,
                ['--dx' as string]: `${flight.dx}px`,
                ['--dy' as string]: `${flight.dy}px`,
                ['--delay' as string]: `${flight.delay}ms`,
              }}
            />
          ))}

        </div>
      </div>

      {error && (
        <p className="form-note error table-error" role="alert">
          {error}
        </p>
      )}

      <footer className="actions">
        <div className="actions-inner">
          <div className="action-status">
            <span className="status-text">
              {view?.inHand ? (isMyTurn ? 'Ваш ход' : `Ход: ${actorNickname}`) : 'Раздача не идёт'}
            </span>

            {!mySeat && <span className="muted small">Вы наблюдаете</span>}
          </div>

          {canRaise && (
            <>
              <div className="bet-row">
                <button
                  type="button"
                  className="bet-step"
                  onClick={() => nudge(-bigBlind)}
                  aria-label="Уменьшить на большой блайнд"
                >
                  −
                </button>
                <input
                  className="raise-slider"
                  type="range"
                  min={raiseMin}
                  max={raiseMax}
                  step={1}
                  value={betAmount}
                  onChange={(event) => setBetAmount(Number(event.target.value))}
                  aria-label="Размер ставки"
                />
                <button
                  type="button"
                  className="bet-step"
                  onClick={() => nudge(bigBlind)}
                  aria-label="Увеличить на большой блайнд"
                >
                  +
                </button>
                <span className="bet-value">{formatChips(betAmount)}</span>
              </div>
              <div className="bet-quick">
                <button
                  type="button"
                  className="bet-quick-item"
                  onClick={() => setBetAmount(clampBet(potTotal * 0.5))}
                >
                  ½ Pot
                </button>
                <button
                  type="button"
                  className="bet-quick-item"
                  onClick={() => setBetAmount(clampBet(potTotal))}
                >
                  Pot
                </button>
              </div>
            </>
          )}

          <div className="action-row">
            <button
              type="button"
              className="btn btn-fold"
              onClick={() => send({ type: 'fold' })}
              disabled={busy || !isMyTurn || !foldOption}
            >
              Fold
            </button>

            <button
              type="button"
              className="btn btn-call"
              onClick={() => {
                if (checkOption) send({ type: 'check' });
                else if (callOption) send({ type: 'call', amount: callOption.amount ?? 0 });
                else if (allInOption) send({ type: 'all-in', amount: allInOption.amount ?? 0 });
              }}
              disabled={busy || !isMyTurn || (!checkOption && !callOption && !allInOption)}
            >
              {checkOption
                ? 'Check'
                : callOption
                  ? `Call ${formatChips(callOption.amount ?? 0)}`
                  : allInOption
                    ? `Call all-in ${formatChips(allInOption.amount ?? 0)}`
                    : 'Check'}
            </button>

            <button
              type="button"
              className="btn btn-raise"
              onClick={() => {
                if (raiseOption) send({ type: raiseOption.type, amount: betAmount });
              }}
              disabled={busy || !canRaise}
            >
              {raiseOption?.type === 'bet' ? 'Bet' : 'Raise'} {canRaise ? formatChips(betAmount) : ''}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

interface TableBuyinModalProps {
  title: string;
  hint: string;
  min: number;
  max: number;
  bigBlind: number;
  balance: number | null;
  amount: string;
  onAmount: (value: string) => void;
  /** null — выбор места не нужен (докупка сохраняет место). */
  freeSeats: number[] | null;
  seatIndex: number | null;
  onSeat: (index: number) => void;
  /** Секунды до перевода в наблюдатели: показываем только при докупке. */
  countdown: number | null;
  busy: boolean;
  error: string | null;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

function TableBuyinModal({
  title,
  hint,
  min,
  max,
  bigBlind,
  balance,
  amount,
  onAmount,
  freeSeats,
  seatIndex,
  onSeat,
  countdown,
  busy,
  error,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: TableBuyinModalProps): React.JSX.Element {
  const numeric = Number(amount) || 0;
  const enoughMoney = balance === null || numeric <= balance;
  const valid = numeric >= min && numeric <= max && enoughMoney;

  const presets = [25, 50, 75, 100, 150].map((bb) => bigBlind * bb);

  return (
    <div className="table-modal-overlay" role="dialog" aria-modal="true">
      <div className="table-modal">
        <p className="table-modal-kicker">
          {countdown === null ? 'Посадка' : 'Стек обнулился'}
        </p>
        <h3 className="table-modal-title">{title}</h3>

        {countdown !== null && (
          <p className="rebuy-timer">
            <span className="rebuy-seconds">{countdown}</span>
            <span className="rebuy-caption">
              {countdown > 0 ? 'секунд на решение' : 'время вышло — вы в наблюдателях'}
            </span>
          </p>
        )}

        <p className="table-modal-text">{hint}</p>

        {freeSeats && freeSeats.length > 0 && (
          <div className="seat-picker">
            <span className="seat-picker-label">Свободные места</span>
            <div className="seat-picker-row">
              {freeSeats.map((index) => (
                <button
                  key={index}
                  type="button"
                  className={seatIndex === index ? 'seat-chip is-active' : 'seat-chip'}
                  onClick={() => onSeat(index)}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="buyin-field">
          <label className="buyin-label" htmlFor="table-buyin">
            Закупка, фишек
          </label>
          <input
            id="table-buyin"
            className="buyin-input"
            type="number"
            inputMode="numeric"
            value={amount}
            min={min}
            max={max}
            onChange={(event) => onAmount(event.target.value)}
          />
        </div>

        <div className="buyin-presets">
          {presets.map((value) => (
            <button
              key={value}
              type="button"
              className={numeric === value ? 'buyin-preset is-active' : 'buyin-preset'}
              onClick={() => onAmount(String(value))}
              disabled={value < min || value > max}
            >
              {Math.round(value / bigBlind)} ББ
            </button>
          ))}
        </div>

        <p className="buyin-hint">
          Допустимо {min}–{max} фишек
          {balance !== null ? ` · на балансе ${balance}` : ''}
        </p>
        {!enoughMoney && <p className="buyin-error">На балансе не хватает фишек</p>}
        {error && <p className="buyin-error">{error}</p>}

        <div className="table-modal-actions">
          <button
            type="button"
            className="btn btn-raise"
            onClick={onConfirm}
            disabled={busy || !valid}
          >
            {busy ? 'Отправляю…' : confirmLabel}
          </button>
          <button type="button" className="btn btn-call" onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface SeatBoxProps {
  seat: SeatView;
  position: { left: number; top: number };
  isActor: boolean;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  progress: number;
  revealedCards: readonly string[] | null;
  ownCards: readonly string[] | null;
  winAmount: number;
  rankLabel: string | null;
  inHand: boolean;
  /** Задержка появления карт: раздача идёт волной по кругу стола. */
  dealDelay: number;
  /** Клик по нику: переход в публичный профиль. */
  onOpenNickname: (nickname: string) => void;
}

function SeatBox({
  seat,
  position,
  isActor,
  isDealer,
  isSmallBlind,
  isBigBlind,
  progress,
  revealedCards,
  ownCards,
  winAmount,
  rankLabel,
  inHand,
  dealDelay,
  onOpenNickname,
}: SeatBoxProps): React.JSX.Element {
  const isWinner = winAmount > 0;

  return (
    <div
      className={[
        'player',
        seat.isSelf ? 'is-hero' : '',
        isActor ? 'is-active' : '',
        seat.isFolded ? 'is-folded' : '',
        isWinner ? 'is-winner' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          left: `${position.left}%`,
          top: `${position.top}%`,
          ['--deal-delay' as string]: `${dealDelay}ms`,
        } as React.CSSProperties
      }
    >
      {seat.isSelf && ownCards && ownCards.length > 0 && (
        <div className="hero-cards">
          {ownCards.map((card) => (
            <PlayingCard key={card} card={card} size="big" dim={seat.isFolded} />
          ))}
        </div>
      )}

      <div className="avatar-container">
        {isActor && (
          <span
            className="seat-timer"
            style={{ ['--p' as string]: `${Math.round(progress * 100)}%` }}
            aria-hidden="true"
          />
        )}
        <span className="avatar-emoji" aria-hidden="true">
          {seat.nickname?.slice(0, 1).toUpperCase() ?? '?'}
        </span>
        {isDealer && <span className="vip-badge is-dealer">D</span>}

      </div>

      <div className="player-info">
        {(isSmallBlind || isBigBlind) && (
          <span className="seat-pos">{isSmallBlind ? 'SB' : 'BB'}</span>
        )}
        <button
          type="button"
          className="player-name nick-link"
          onClick={() => seat.nickname && onOpenNickname(seat.nickname)}
        >
          {seat.nickname}
        </button>
        {(seat.role === 'admin' || seat.role === 'super_admin') && (
          <span className="role-badge is-admin">admin</span>
        )}
        {seat.role === 'dealer' && <span className="role-badge is-dealer">dealer</span>}
        <div className="player-chips">{formatChips(seat.stack)}</div>
      </div>

      {!seat.isSelf && (revealedCards || (inHand && !seat.isFolded)) && (
        <div className="seat-cards">
          {revealedCards
            ? revealedCards.map((card) => <PlayingCard key={card} card={card} flip />)
            : [0, 1].map((index) => <CardBack key={index} />)}
        </div>
      )}

      {isWinner && (
        <>
          <span className="coin-fly" aria-hidden="true" />
          <span className="seat-win">+{formatChips(winAmount)}</span>
        </>
      )}
      {rankLabel && <span className="seat-combo">{rankLabel}</span>}
      {actionLabel(seat.lastAction) && (
        <span className="seat-action">{actionLabel(seat.lastAction)}</span>
      )}
    </div>
  );
}
