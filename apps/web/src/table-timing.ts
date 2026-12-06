import { useEffect, useRef, useState } from 'react';

/**
 * Темп раздачи.
 *
 * Одно правило: анимация не задерживает игру, а делает состояние стола
 * читаемым. Все паузы привязаны к информационной задаче — увидеть блайнды,
 * прочитать две карты, собрать флоп, осознать ривер.
 *
 * Значения собраны в одном месте, чтобы клиент и сервер не расходились:
 * сервер держит паузу перед торговлей, клиент за это же время доигрывает
 * появление карт.
 */
export const TIMING = {
  /** Микро-взаимодействия: кнопки, переключение хода, числа. */
  micro: 240,
  /** Кнопка дилера переезжает к следующему игроку. */
  dealerMove: 220,
  /** Между картами одному игроку при раздаче. */
  dealCard: 120,
  /** Пауза после раздачи, прежде чем включится торговля. */
  dealSettle: 350,
  /** Между картами новой улицы. */
  boardCard: 160,
  /** Пауза после улицы: флоп, тёрн, ривер. */
  flopPause: 620,
  turnPause: 450,
  riverPause: 550,
  /** Вскрытие: между открытиями карт разных игроков. */
  showdownCard: 260,
  /** Молчание перед объявлением победителя: даём увидеть комбинацию. */
  showdownHold: 300,
  /** Фишки банка едут к победителю. */
  potTravel: 420,
  /** Пауза перед подготовкой следующей раздачи. */
  nextHand: 900,
  /** Олл-ин runout: ускоренно, но с паузой на каждую улицу. */
  runoutStreet: 360,
} as const;

/**
 * Показ общих карт по одной.
 *
 * Сервер отдаёт всю улицу сразу, но «вывалившиеся» три карты не читаются:
 * глаз не успевает связать их с рукой. Хук отдаёт число карт, которые можно
 * рисовать сейчас, и добавляет остальные по одной.
 *
 * Очередь не сбрасывается при быстрых обновлениях: если тёрн пришёл раньше,
 * чем доиграл флоп, карты просто доедут в том же темпе, а не появятся разом.
 */
export function useBoardReveal(cards: readonly string[]): number {
  const total = cards.length;
  const [visible, setVisible] = useState(total);
  const shownRef = useRef(total);
  const targetRef = useRef(total);

  useEffect(() => {
    targetRef.current = total;

    // Новая раздача: доска пустая.
    if (total === 0) {
      shownRef.current = 0;
      setVisible(0);
      return;
    }

    // Доска не выросла (переподключение, лишний рендер) — показываем всё сразу.
    if (total <= shownRef.current) {
      shownRef.current = total;
      setVisible(total);
    }
  }, [total]);

  // Один постоянный шаг: одна карта за интервал, пока не догоним состояние.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (shownRef.current >= targetRef.current) return;
      shownRef.current += 1;
      setVisible(shownRef.current);
    }, TIMING.boardCard);

    return () => window.clearInterval(timer);
  }, []);

  return visible;
}


/** Уважение к системной настройке «уменьшить движение». */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * ������� ���� �����: ���� � ����� �� ��������, � �������� ����� ��������.
 * �������� �� ����� ��������� ����� � �������� ������ �������������,
 * ������� ���� �� ����������� � ������ �� �� ���� �� �������.
 */
export function useAnimatedNumber(value: number, duration: number = TIMING.micro): number {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const frameRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return;

    if (prefersReducedMotion()) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }

    const startedAt = performance.now();

    const tick = (now: number): void => {
      const progress = Math.min(1, (now - startedAt) / duration);
      // ease-out: ������ ��������, ����� ���������������.
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(Math.round(from + (value - from) * eased));

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
        return;
      }

      fromRef.current = value;
      setDisplay(value);
    };

    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [value, duration]);

  return display;
}
