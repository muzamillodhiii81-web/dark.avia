export type EngineId = 'aviator' | 'jet' | 'crash' | 'onewin';
export type RoundPhase = 'WAITING' | 'FLYING' | 'CRASHED';

export interface FlightRecord {
  index: number;
  round?: number;
  start: number;
  flightStart: number;
  crash: number;
  end: number;
  target: number;
  flightMs: number;
  waitMs: number;
  endMs: number;
}

export interface EngineSnapshot {
  phase: RoundPhase;
  r: FlightRecord;
  now: number;
  mult: number | null;
  preview: number;
  previewIndex: number;
  history: FlightRecord[];
  launchMs: number;
}

export interface EngineSetting {
  id: EngineId;
  name: string;
  label: string;
  rgb: [number, number, number];
  hex: string;
}

export const ENGINE_SETTINGS: Record<EngineId, EngineSetting> = {
  aviator: { id: 'aviator', name: 'AVIATOR', label: 'AVIATOR MODE', rgb: [255, 75, 117], hex: '#ff4b75' },
  jet: { id: 'jet', name: 'LUCKYJET', label: 'LUCKYJET MODE', rgb: [178, 136, 255], hex: '#b388ff' },
  crash: { id: 'crash', name: 'CRASH', label: 'CRASH MODE', rgb: [23, 218, 195], hex: '#21d5c5' },
  onewin: { id: 'onewin', name: '1WIN CRASH', label: '1WIN CRASH MODE', rgb: [255, 160, 89], hex: '#ffab65' },
};

export const ENGINE_ORDER: EngineId[] = ['aviator', 'jet', 'crash', 'onewin'];

const DAY = 86400000;
const RATE = 0.065;
const MAX_HASH = 9007199254740992;

export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h1 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h2 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// Aviator UTC-day deterministic cyrb53 round engine
let avDay: number | null = null;
let avRecords: FlightRecord[] = [];

function aviatorRecord(day: number, i: number, start: number): FlightRecord {
  const h = cyrb53(`round-${day}-${i}-secret`) / Number.MAX_SAFE_INTEGER;
  let target = Math.max(1, Math.floor(100 / (1 - h)) / 100);
  if (target > 1000) target = 1000;
  if (h < 0.03) target = 1;
  const flightMs = (Math.log(target) / RATE) * 1000;
  return {
    index: i,
    start,
    flightStart: start + 5000,
    crash: start + 5000 + flightMs,
    end: start + 7000 + flightMs,
    target,
    flightMs,
    waitMs: 5000,
    endMs: 2000,
  };
}

export function getAviator(now: number): EngineSnapshot {
  const day = now - (now % DAY);
  if (avDay !== day) {
    avDay = day;
    avRecords = [];
  }
  let i = avRecords.length;
  let start = i ? avRecords[i - 1].end : day;
  while (start <= now && i < 25000) {
    const r = aviatorRecord(day, i, start);
    avRecords.push(r);
    start = r.end;
    i++;
  }
  let r = avRecords.find((x) => x.end > now) || avRecords[avRecords.length - 1];
  if (!r) {
    r = aviatorRecord(day, 0, day);
    avRecords = [r];
  }
  const phase: RoundPhase = now < r.flightStart ? 'WAITING' : now < r.crash ? 'FLYING' : 'CRASHED';
  const next = phase === 'CRASHED' ? aviatorRecord(day, r.index + 1, r.end) : r;
  const mult =
    phase === 'FLYING'
      ? Math.min(r.target, Math.exp((RATE * (now - r.flightStart)) / 1000))
      : phase === 'CRASHED'
        ? r.target
        : null;
  return {
    phase,
    r,
    now,
    mult,
    preview: next.target,
    previewIndex: next.index,
    history: avRecords.filter((v) => v.crash <= now).slice(-36).reverse(),
    launchMs: 0,
  };
}

// LuckyJet deterministic engine
const LJ_SEED = 'LUCKYJET-CYRB53-GLOBAL-DEMO-V1';
const LJ_EPOCH = Date.parse('2026-11-10T00:00:00.000Z');
const LJ_WAIT = 2650;
const LJ_END = 1650;
const LJ_LAUNCH = 1150;

function luckyUnit(round: number, part: string): number {
  return cyrb53(`${LJ_SEED}:${round}:${part}`) / MAX_HASH;
}

export function luckyTarget(index: number): number {
  const u = cyrb53(`${LJ_SEED}:${index}:flight-target`) / MAX_HASH;
  const shape = -Math.log(Math.max(1e-12, 1 - u));
  return Math.round(Math.max(1.1, Math.min(12.5, 1.03 + 1.7 * Math.pow(shape, 1.07))) * 100) / 100;
}

export function luckyFlightMs(index: number): number {
  const paceJitter = (luckyUnit(index, 'pace') - 0.5) * 550;
  return Math.round(Math.max(3500, Math.min(17000, 1650 + Math.log(luckyTarget(index)) * 6800 + paceJitter)));
}

export function luckyShownMultiplier(round: number, progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  const start = Math.min(0.48, LJ_LAUNCH / luckyFlightMs(round));
  if (p < start) return 1;
  const countProgress = Math.max(0, Math.min(1, (p - start) / (1 - start)));
  return 1.1 + (luckyTarget(round) - 1.1) * Math.pow(countProgress, 1.12);
}

const jetStarts: number[] = [LJ_EPOCH];
function ensureJetIndex(index: number): void {
  const safe = Math.max(0, Math.trunc(index));
  while (jetStarts.length <= safe) {
    const prev = jetStarts.length - 1;
    jetStarts.push(jetStarts[prev] + LJ_WAIT + luckyFlightMs(prev) + LJ_END);
  }
}

function jetIndexAt(now: number): number {
  const t = Math.max(now, LJ_EPOCH);
  while (jetStarts[jetStarts.length - 1] <= t) {
    const i = jetStarts.length - 1;
    jetStarts.push(jetStarts[i] + LJ_WAIT + luckyFlightMs(i) + LJ_END);
  }
  let lo = 0;
  let hi = jetStarts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (jetStarts[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

function luckyRecord(index: number): FlightRecord {
  ensureJetIndex(index);
  const start = jetStarts[index];
  const flightMs = luckyFlightMs(index);
  return {
    index,
    start,
    flightStart: start + LJ_WAIT,
    crash: start + LJ_WAIT + flightMs,
    end: start + LJ_WAIT + flightMs + LJ_END,
    target: luckyTarget(index),
    flightMs,
    waitMs: LJ_WAIT,
    endMs: LJ_END,
  };
}

export function getLucky(now: number): EngineSnapshot {
  const index = jetIndexAt(now);
  const r = luckyRecord(index);
  const phase: RoundPhase = now < r.flightStart ? 'WAITING' : now < r.crash ? 'FLYING' : 'CRASHED';
  const next = phase === 'CRASHED' ? luckyRecord(index + 1) : r;
  const flightElapsed = Math.max(0, now - r.flightStart);
  const mult =
    phase === 'FLYING'
      ? flightElapsed < LJ_LAUNCH
        ? null
        : luckyShownMultiplier(index, flightElapsed / r.flightMs)
      : phase === 'CRASHED'
        ? r.target
        : null;
  const history: FlightRecord[] = [];
  for (let x = index; x >= 0 && history.length < 36; x--) {
    const v = luckyRecord(x);
    if (v.crash <= now) history.push(v);
  }
  return {
    phase,
    r,
    now,
    mult,
    preview: next.target,
    previewIndex: next.index,
    history,
    launchMs: LJ_LAUNCH,
  };
}

// CRASH FlightArcade V9 deterministic engine
const C_WORLD = 'FLIGHT-ARCADE-UTC-CYRB53-V9';
const C_WAIT = 7000;
const C_PRE = 360;
const C_CRASHED = 2800;
const C_CLEAR = 900;

export function cyrb53Crash(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h1 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h2 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export const crashGrowth = (t: number): number => Math.exp(0.173 * t - 0.16 * (1 - Math.exp(-t / 1.2)));

function crashSeconds(mult: number): number {
  let low = 0;
  let high = 35;
  for (let i = 0; i < 34; i++) {
    const mid = (low + high) / 2;
    if (crashGrowth(mid) < mult) low = mid;
    else high = mid;
  }
  return Math.max(0.13, (low + high) / 2);
}

let cDay: number | null = null;
let cRecords: FlightRecord[] = [];

function crashDay(day: number): FlightRecord[] {
  if (cDay === day) return cRecords;
  cDay = day;
  cRecords = [];
  let cursor = 0;
  const key = new Date(day).toISOString().slice(0, 10);
  while (cursor < 86400) {
    const index = cRecords.length;
    const u = cyrb53Crash(`${C_WORLD}|${key}-${index}:crash`) / MAX_HASH;
    const target = Math.min(16, Math.max(1.01, Math.floor(97 / (1 - u)) / 100));
    const flightMs = crashSeconds(target) * 1000;
    const start = day + cursor * 1000;
    const r: FlightRecord = {
      index,
      start,
      flightStart: start + C_WAIT + C_PRE,
      crash: start + C_WAIT + C_PRE + flightMs,
      end: start + C_WAIT + C_PRE + flightMs + C_CRASHED + C_CLEAR,
      target,
      flightMs,
      waitMs: C_WAIT + C_PRE,
      endMs: C_CRASHED + C_CLEAR,
    };
    cRecords.push(r);
    cursor += (C_WAIT + C_PRE + flightMs + C_CRASHED + C_CLEAR) / 1000;
  }
  return cRecords;
}

export function getCrash(now: number): EngineSnapshot {
  const day = now - (now % DAY);
  const rs = crashDay(day);
  let lo = 0;
  let hi = rs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rs[mid].end <= now) lo = mid + 1;
    else hi = mid;
  }
  const r = rs[lo];
  const phase: RoundPhase = now < r.flightStart ? 'WAITING' : now < r.crash ? 'FLYING' : 'CRASHED';
  let next = r;
  if (phase === 'CRASHED') {
    next = rs[lo + 1] || crashDay(day + DAY)[0];
    if (next !== r && cDay !== day) crashDay(day);
  }
  const flightElapsed = Math.max(0, now - r.flightStart) / 1000;
  const mult =
    phase === 'FLYING'
      ? Math.min(r.target, crashGrowth(flightElapsed))
      : phase === 'CRASHED'
        ? r.target
        : null;
  const history: FlightRecord[] = [];
  for (let x = lo; x >= 0 && history.length < 36; x--) {
    if (rs[x].crash <= now) history.push(rs[x]);
  }
  return {
    phase,
    r,
    now,
    mult,
    preview: next.target,
    previewIndex: next.index,
    history,
    launchMs: 0,
  };
}

// 1WIN CRASH deterministic engine
const oneWinEngine = (() => {
  const RNG_NAMESPACE = 'blue-crash-arcade-cyrb53-v1';
  const SYNC_ANCHOR_UTC = Date.UTC(2026, 10, 16, 0, 0, 0);
  const SYNC_PERIOD_ROUNDS = 16384;
  const SYNC_WAIT_MS = 5300;
  const SYNC_ENDED_MS = 2300;
  const SYNC_GROWTH_PER_SECOND = 0.083;

  function roundHashIndex(roundNumber: number): number {
    return ((((Math.floor(roundNumber) - 1) % SYNC_PERIOD_ROUNDS) + SYNC_PERIOD_ROUNDS) % SYNC_PERIOD_ROUNDS) + 1;
  }

  function roundCrashValue(roundNumber: number): number {
    const u = (cyrb53Crash(`${RNG_NAMESPACE}:round:${roundHashIndex(roundNumber)}`, 53) + 0.5) / MAX_HASH;
    const base = Math.max(1.1, 0.99 / (1 - u));
    const tempered = base < 25 ? base : 25 + Math.pow(base - 25, 0.78);
    return Math.round(Math.min(1000, tempered) * 100) / 100;
  }

  const SYNC_START_MS = new Float64Array(SYNC_PERIOD_ROUNDS + 1);
  const SYNC_MULTIPLIERS = new Float64Array(SYNC_PERIOD_ROUNDS);
  for (let i = 0; i < SYNC_PERIOD_ROUNDS; i++) {
    const value = roundCrashValue(i + 1);
    SYNC_MULTIPLIERS[i] = value;
    SYNC_START_MS[i + 1] =
      SYNC_START_MS[i] + SYNC_WAIT_MS + (Math.log(value) / SYNC_GROWTH_PER_SECOND) * 1000 + SYNC_ENDED_MS;
  }
  const SYNC_PATTERN_MS = SYNC_START_MS[SYNC_PERIOD_ROUNDS];

  function sharedSnapshot(utcMillis: number) {
    const absolute = utcMillis - SYNC_ANCHOR_UTC;
    const period = Math.floor(absolute / SYNC_PATTERN_MS);
    const within = absolute - period * SYNC_PATTERN_MS;
    let low = 0;
    let high = SYNC_PERIOD_ROUNDS;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (SYNC_START_MS[middle + 1] <= within) low = middle + 1;
      else high = middle;
    }
    const slot = Math.min(SYNC_PERIOD_ROUNDS - 1, low);
    const roundStart = SYNC_START_MS[slot];
    const into = within - roundStart;
    const activeMs = (Math.log(SYNC_MULTIPLIERS[slot]) / SYNC_GROWTH_PER_SECOND) * 1000;
    const round = period * SYNC_PERIOD_ROUNDS + slot + 1;
    if (into < SYNC_WAIT_MS) return { round, phase: 'waiting' as const, elapsed: into, crashValue: SYNC_MULTIPLIERS[slot] };
    if (into < SYNC_WAIT_MS + activeMs)
      return { round, phase: 'active' as const, elapsed: into - SYNC_WAIT_MS, crashValue: SYNC_MULTIPLIERS[slot] };
    return { round, phase: 'ended' as const, elapsed: into - SYNC_WAIT_MS - activeMs, crashValue: SYNC_MULTIPLIERS[slot] };
  }

  function recordForRound(round: number): FlightRecord {
    const absoluteIndex = round - 1;
    const period = Math.floor(absoluteIndex / SYNC_PERIOD_ROUNDS);
    const slot = ((absoluteIndex % SYNC_PERIOD_ROUNDS) + SYNC_PERIOD_ROUNDS) % SYNC_PERIOD_ROUNDS;
    const start = SYNC_ANCHOR_UTC + period * SYNC_PATTERN_MS + SYNC_START_MS[slot];
    const target = SYNC_MULTIPLIERS[slot];
    const flightMs = (Math.log(target) / SYNC_GROWTH_PER_SECOND) * 1000;
    return {
      index: slot,
      round,
      start,
      flightStart: start + SYNC_WAIT_MS,
      crash: start + SYNC_WAIT_MS + flightMs,
      end: start + SYNC_WAIT_MS + flightMs + SYNC_ENDED_MS,
      target,
      flightMs,
      waitMs: SYNC_WAIT_MS,
      endMs: SYNC_ENDED_MS,
    };
  }

  function get(now: number): EngineSnapshot {
    const snap = sharedSnapshot(now);
    const r = recordForRound(snap.round);
    const phase: RoundPhase = snap.phase === 'waiting' ? 'WAITING' : snap.phase === 'active' ? 'FLYING' : 'CRASHED';
    const next = phase === 'CRASHED' ? recordForRound(snap.round + 1) : r;
    const mult =
      phase === 'FLYING'
        ? Math.min(r.target, Math.exp((snap.elapsed / 1000) * SYNC_GROWTH_PER_SECOND))
        : phase === 'CRASHED'
          ? r.target
          : null;
    const history: FlightRecord[] = [];
    for (let n = phase === 'CRASHED' ? snap.round : snap.round - 1; history.length < 36; n--) {
      history.push(recordForRound(n));
    }
    return {
      phase,
      r,
      now,
      mult,
      preview: next.target,
      previewIndex: next.index,
      history,
      launchMs: 0,
    };
  }

  return { get };
})();

export const getOneWin = oneWinEngine.get;

export function getEngineSnapshot(engine: EngineId, now: number, crashOffset = 0, oneWinOffset = 0): EngineSnapshot {
  if (engine === 'aviator') return getAviator(now);
  if (engine === 'jet') return getLucky(now);
  if (engine === 'crash') return getCrash(now + crashOffset);
  return getOneWin(now + oneWinOffset);
}

export function getCurveMultiplierAt(engine: EngineId, record: FlightRecord, elapsedSec: number, durationSec: number): number {
  if (engine === 'aviator') return Math.min(record.target, Math.exp(RATE * elapsedSec));
  if (engine === 'jet') return luckyShownMultiplier(record.index, elapsedSec / durationSec);
  if (engine === 'onewin') return Math.min(record.target, Math.exp(0.083 * elapsedSec));
  return Math.min(record.target, crashGrowth(elapsedSec));
}

export function formatCountdown(ms: number): string {
  const n = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
