import type { SoundName } from './sound-events';

export type { SoundName };

/**
 * Звук клуба.
 *
 * Файлы лежат в `public/sounds` и грузятся по требованию. Если файла ещё нет,
 * событие не молчит: играем синтезированный вариант на WebAudio. Так звук
 * работает даже с неполным набором ассетов, а замена семпла — просто файл
 * в папке, без правок кода.
 *
 * Мобильные браузеры не дают звук до первого касания, поэтому контекст
 * «разблокируется» на первом pointerdown/keydown.
 */

const FILES: Partial<Record<SoundName, string>> = {
  'card-deal': '/sounds/card-deal.mp3',
  'chip-bet': '/sounds/chip-bet.mp3',
  check: '/sounds/check.mp3',
  fold: '/sounds/fold.mp3',
  raise: '/sounds/raise.mp3',
  'all-in': '/sounds/all-in.mp3',
};

/** Множитель громкости: победа не должна бить по ушам. */
const GAIN: Partial<Record<SoundName, number>> = {
  'win-hand': 0.45,
  'lose-hand': 0.5,
  achievement: 0.5,
  'chip-collect': 0.6,
  'all-in': 0.85,
};

/** Синтез оставляем только там, где он уместен. */
const SYNTH_ALLOWED = new Set<SoundName>(['timer-tick', 'achievement', 'chip-collect', 'rebuy']);

const STORAGE_ENABLED = 'club.sound.enabled';
const STORAGE_VOLUME = 'club.sound.volume';

let enabled = true;
let volume = 0.7;
let context: AudioContext | null = null;
let unlocked = false;

const cache = new Map<SoundName, HTMLAudioElement>();
/** Звук, который играет прямо сейчас: новый его глушит, чтобы не было каши. */
let activeAudio: HTMLAudioElement | null = null;
const lastPlayed = new Map<SoundName | '__any', number>();

function readSettings(): void {
  try {
    const storedEnabled = window.localStorage.getItem(STORAGE_ENABLED);
    if (storedEnabled !== null) enabled = storedEnabled === '1';

    const storedVolume = window.localStorage.getItem(STORAGE_VOLUME);
    if (storedVolume !== null) {
      const parsed = Number(storedVolume);
      if (Number.isFinite(parsed)) volume = Math.max(0, Math.min(1, parsed));
    }
  } catch {
    // приватный режим — играем со значениями по умолчанию
  }
}

if (typeof window !== 'undefined') readSettings();

export function isSoundEnabled(): boolean {
  return enabled;
}

export function soundVolume(): number {
  return volume;
}

export function setSoundEnabled(next: boolean): void {
  enabled = next;
  try {
    window.localStorage.setItem(STORAGE_ENABLED, next ? '1' : '0');
  } catch {
    // ignore
  }
}

export function setSoundVolume(next: number): void {
  volume = Math.max(0, Math.min(1, next));
  try {
    window.localStorage.setItem(STORAGE_VOLUME, String(volume));
  } catch {
    // ignore
  }
}

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!context) {
    const Ctor = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
  }
  return context;
}

/** Разблокировка после первого касания: браузер требует жест. */
export function unlockSound(): void {
  if (unlocked) return;
  const ctx = audioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') void ctx.resume();

  // Пустой буфер на 1 мс — этого достаточно, чтобы контекст ожил.
  const buffer = ctx.createBuffer(1, 1, 22050);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
  unlocked = true;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockSound, { once: true, passive: true });
  window.addEventListener('keydown', unlockSound, { once: true });
  window.addEventListener('touchstart', unlockSound, { once: true, passive: true });
}

/** Синтез на случай, если файла ещё нет (или он не загрузился). */
function synth(name: SoundName): void {
  if (!SYNTH_ALLOWED.has(name)) return;

  const ctx = audioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  gain.gain.value = 0;
  void gain;

  const tone = (
    frequency: number,
    start: number,
    duration: number,
    type: OscillatorType = 'sine',
    peak = 0.18,
  ): void => {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now + start);
    envelope.gain.setValueAtTime(0, now + start);
    envelope.gain.linearRampToValueAtTime(peak, now + start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0008, now + start + duration);
    oscillator.connect(envelope);
    envelope.connect(ctx.destination);
    oscillator.start(now + start);
    oscillator.stop(now + start + duration + 0.02);
  };

  const noise = (start: number, duration: number, peak = 0.16): void => {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < frames; index += 1) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / frames);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3200;
    const envelope = ctx.createGain();
    envelope.gain.value = peak;
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(ctx.destination);
    source.start(now + start);
  };

  switch (name) {
    case 'card-deal':
      noise(0, 0.09);
      break;
    case 'chip-bet':
      tone(2100, 0, 0.05, 'triangle', 0.12);
      tone(2600, 0.02, 0.06, 'triangle', 0.1);
      break;
    case 'chip-collect':
      for (let index = 0; index < 5; index += 1) {
        tone(2200 + index * 180, index * 0.045, 0.06, 'triangle', 0.09);
      }
      break;
    case 'check':
      tone(180, 0, 0.05, 'square', 0.08);
      tone(170, 0.12, 0.05, 'square', 0.07);
      break;
    case 'fold':
      noise(0, 0.12, 0.1);
      break;
    case 'win-hand':
      [523.25, 659.25, 783.99].forEach((frequency, index) => {
        tone(frequency, index * 0.09, 0.22, 'sine', 0.16);
      });
      break;
    case 'lose-hand':
      [392, 329.63].forEach((frequency, index) => {
        tone(frequency, index * 0.12, 0.25, 'sine', 0.12);
      });
      break;
    case 'your-turn':
      tone(880, 0, 0.1, 'sine', 0.12);
      tone(1174.66, 0.12, 0.12, 'sine', 0.1);
      break;
    case 'timer-tick':
      tone(1500, 0, 0.03, 'square', 0.07);
      break;
    case 'achievement':
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        tone(frequency, index * 0.12, 0.5, 'sine', 0.14);
      });
      break;
    case 'all-in':
      tone(110, 0, 0.4, 'sawtooth', 0.14);
      tone(220, 0.05, 0.3, 'triangle', 0.1);
      break;
    case 'raise':
      tone(700, 0, 0.06, 'triangle', 0.12);
      tone(1050, 0.05, 0.08, 'triangle', 0.1);
      break;
    case 'join-table':
      tone(659.25, 0, 0.12, 'sine', 0.1);
      break;
    case 'leave-table':
      tone(392, 0, 0.14, 'sine', 0.09);
      break;
    case 'ui-click':
      tone(1200, 0, 0.02, 'square', 0.05);
      break;
    case 'rebuy':
      tone(880, 0, 0.06, 'triangle', 0.1);
      tone(1320, 0.05, 0.08, 'triangle', 0.09);
      break;
    case 'message':
      tone(1046.5, 0, 0.1, 'sine', 0.1);
      break;
    default:
      break;
  }

  void gain;
}

/** Проигрывает звук. Без файла — синтез, без включённого звука — тишина. */
export function playSound(name: SoundName): void {
  if (!enabled || volume <= 0) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  const now = Date.now();

  // Два звука одновременно — это шум. Любой новый звук отменяет предыдущий.
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }

  const previous = lastPlayed.get(name) ?? 0;
  // Глобальная пауза между звуками: события не должны слипаться.
  const lastAny = lastPlayed.get('__any');
  if (lastAny && now - lastAny < 90) return;
  if (now - previous < 120) return;

  lastPlayed.set(name, now);
  lastPlayed.set('__any', now);

  unlockSound();

  const file = FILES[name];
  if (!file) {
    synth(name);
    return;
  }

  let audio = cache.get(name);
  if (!audio) {
    audio = new Audio(file);
    audio.preload = 'auto';
    audio.volume = volume;
    cache.set(name, audio);
  }

  audio.volume = volume * (GAIN[name] ?? 1);
  activeAudio = audio;
  try {
    // У недогруженного файла currentTime бросает ошибку — это не повод молчать.
    audio.currentTime = 0;
  } catch {
    // просто играем с начала, как получится
  }

  const promise = audio.play();
  if (promise) {
    promise.catch(() => {
      // Файл не найден или автоплей запрещён — подстрахуемся синтезом.
      synth(name);
    });
  }
}

/** Предзагрузка обязательных звуков, чтобы первый клик не ждал. */
export function preloadSounds(names: readonly SoundName[] = Object.keys(FILES) as SoundName[]): void {
  for (const name of names) {
    const file = FILES[name];
    if (!file || cache.has(name)) continue;
    const audio = new Audio(file);
    audio.preload = 'auto';
    cache.set(name, audio);
  }
}
