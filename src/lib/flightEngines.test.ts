import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cyrb53,
  cyrb53Crash,
  formatCountdown,
  getAviator,
  getCrash,
  getEngineSnapshot,
  getLucky,
  getOneWin,
} from './flightEngines';

const SAMPLE_UTC = Date.UTC(2026, 11, 1, 14, 30, 0);

test('cyrb53 and cyrb53Crash produce deterministic hashes', () => {
  assert.equal(cyrb53('dark-avia-test'), cyrb53('dark-avia-test'));
  assert.equal(cyrb53Crash('dark-avia-test'), cyrb53Crash('dark-avia-test'));
  assert.notEqual(cyrb53('a'), cyrb53('b'));
});

test('All four flight engines return valid deterministic snapshots', () => {
  for (const engine of ['aviator', 'jet', 'crash', 'onewin'] as const) {
    const snapA = getEngineSnapshot(engine, SAMPLE_UTC);
    const snapB = getEngineSnapshot(engine, SAMPLE_UTC);
    assert.equal(snapA.preview, snapB.preview);
    assert.equal(snapA.previewIndex, snapB.previewIndex);
    assert.ok(snapA.preview >= 1, `${engine} preview must be >= 1`);
    assert.ok(['WAITING', 'FLYING', 'CRASHED'].includes(snapA.phase));
    assert.ok(Array.isArray(snapA.history));
  }
});

test('Aviator, LuckyJet, Crash, and 1Win Crash preserve positive flight durations', () => {
  assert.ok(getAviator(SAMPLE_UTC).r.flightMs >= 0);
  assert.ok(getLucky(SAMPLE_UTC).r.flightMs >= 3500);
  assert.ok(getCrash(SAMPLE_UTC).r.flightMs > 0);
  assert.ok(getOneWin(SAMPLE_UTC).r.flightMs > 0);
});

test('Countdown formatter formats milliseconds into MM:SS', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(5000), '00:05');
  assert.equal(formatCountdown(65000), '01:05');
});
