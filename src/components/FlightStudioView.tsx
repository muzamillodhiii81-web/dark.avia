import { type FormEvent, useEffect, useState } from 'react';
import { Lock, ShieldCheck, Unlock, Wallet } from 'lucide-react';
import {
  ENGINE_ORDER,
  ENGINE_SETTINGS,
  formatCountdown,
  getEngineSnapshot,
  type EngineId,
} from '../lib/flightEngines';
import { SIGNAL_UNLOCK_COST, canAccessSignal } from '../lib/billing';
import type { UserProfile } from '../lib/firestoreStore';
import { FlightPerformanceChart } from './FlightPerformanceChart';

interface FlightStudioViewProps {
  selectedEngine: EngineId;
  onSelectEngine: (engine: EngineId) => void;
  crashOffset: number;
  oneWinOffset: number;
  isAuthenticated: boolean;
  profile: UserProfile | null;
  onOpenAuth: () => void;
  onOpenBilling: () => void;
  onUnlockRound: (roundKey: string, engineLabel: string, roundLabel: string) => Promise<void>;
  onSaveGamingId: (gamingId: string) => Promise<void>;
}

export function FlightStudioView({
  selectedEngine,
  onSelectEngine,
  crashOffset,
  oneWinOffset,
  isAuthenticated,
  profile,
  onOpenAuth,
  onOpenBilling,
  onUnlockRound,
  onSaveGamingId,
}: FlightStudioViewProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [nodeProgress, setNodeProgress] = useState(0);
  const [nodeConnecting, setNodeConnecting] = useState(false);
  const [nodeReady, setNodeReady] = useState(false);
  const [gamingIdInput, setGamingIdInput] = useState(profile?.gamingId || '');
  const [connectedGamingId, setConnectedGamingId] = useState(profile?.gamingId || '');
  const [idError, setIdError] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockFeedback, setUnlockFeedback] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 230);
    return () => window.clearInterval(id);
  }, []);

  const snapshot = getEngineSnapshot(selectedEngine, nowMs, crashOffset, oneWinOffset);

  useEffect(() => {
    if (profile?.gamingId) {
      setGamingIdInput(profile.gamingId);
      setConnectedGamingId(profile.gamingId);
      setNodeReady(true);
      setNodeProgress(100);
    }
  }, [profile?.gamingId]);

  useEffect(() => {
    if (!nodeConnecting) return;
    const timer = window.setInterval(() => {
      setNodeProgress((prev) => {
        const next = Math.min(100, prev + 4);
        if (next === 100) {
          window.clearInterval(timer);
          setNodeConnecting(false);
          setNodeReady(true);
        }
        return next;
      });
    }, 65);
    return () => window.clearInterval(timer);
  }, [nodeConnecting]);

  const setting = ENGINE_SETTINGS[selectedEngine];
  const r = snapshot.r;
  const endMs =
    snapshot.phase === 'WAITING'
      ? r.flightStart
      : snapshot.phase === 'FLYING'
        ? r.crash
        : r.end;
  const countdown = formatCountdown(endMs - snapshot.now);
  const roundKey = `${selectedEngine}:${snapshot.previewIndex}`;

  const signalUnlocked = canAccessSignal({
    isAuthenticated,
    subscriptionTier: profile?.subscriptionTier || 'free',
    subscriptionStatus: profile?.subscriptionStatus || 'inactive',
    unlockedRounds: profile?.unlockedRounds || [],
    roundKey,
  });

  const isElite = profile?.subscriptionStatus === 'active' && profile?.subscriptionTier === 'elite';
  const tokensBalance = profile?.tokensBalance ?? 0;

  const nodeStage = !nodeConnecting && !nodeReady
    ? 'Standby'
    : nodeConnecting
      ? nodeProgress < 35
        ? 'Initializing'
        : nodeProgress < 75
          ? 'Syncing'
          : 'Finalizing'
      : connectedGamingId
        ? 'Connected'
        : 'Ready';

  async function handleConnectSubmit(e: FormEvent) {
    e.preventDefault();
    setIdError('');
    if (!nodeReady) {
      if (!nodeConnecting) setNodeConnecting(true);
      return;
    }
    const clean = gamingIdInput.trim();
    if (!clean) {
      setIdError('Enter your Gaming ID to link the studio profile.');
      return;
    }
    setConnectedGamingId(clean);
    if (isAuthenticated) {
      await onSaveGamingId(clean);
    }
  }

  async function handleUnlockClick() {
    setUnlockFeedback('');
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    if (!isElite && tokensBalance < SIGNAL_UNLOCK_COST) {
      onOpenBilling();
      return;
    }
    setUnlockBusy(true);
    try {
      await onUnlockRound(
        roundKey,
        setting.name,
        `#${String(snapshot.previewIndex + 1).padStart(4, '0')}`,
      );
    } catch (err) {
      setUnlockFeedback(err instanceof Error ? err.message : 'Unable to unlock this signal.');
    } finally {
      setUnlockBusy(false);
    }
  }

  const recentHistory = snapshot.history.slice(0, 12);

  return (
    <div className="space-y-4">
      {/* Studio Connection Bar: Scotland Visual Node + Gaming ID */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div
          className="lg:col-span-6 rounded-2xl border border-white/12 bg-gradient-to-br from-[#1d2038]/80 to-[#111c2b]/80 px-5 py-3.5 flex items-center gap-4"
          aria-live="polite"
        >
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <p className="font-display text-sm font-bold text-white truncate">
                {connectedGamingId
                  ? `Scotland Visual Node · ${connectedGamingId}`
                  : nodeReady
                    ? 'Scotland Visual Node Ready'
                    : nodeConnecting
                      ? 'Connecting to Scotland Node'
                      : 'Scotland Visual Node'}
              </p>
              <span className="text-xs font-medium text-[#aca9c5] whitespace-nowrap shrink-0">
                {nodeStage} · {nodeProgress}%
              </span>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-2 flex-1 rounded-full bg-[#172037] border border-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#00beac] to-[#2be9b5] transition-all duration-150"
                  style={{ width: `${nodeProgress}%` }}
                />
              </div>
              <span className="text-xs text-[#aca9c5] whitespace-nowrap shrink-0">
                Local visual sync
              </span>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleConnectSubmit}
          className="lg:col-span-6 rounded-2xl border border-white/12 bg-[#141426]/85 px-5 py-3 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <label htmlFor="gamingIdInput" className="block text-xs font-semibold text-[#e5e1f1] mb-1">
              Gaming ID
            </label>
            <input
              id="gamingIdInput"
              type="text"
              maxLength={32}
              autoComplete="off"
              disabled={!nodeReady}
              value={gamingIdInput}
              onChange={(e) => {
                setGamingIdInput(e.target.value);
                if (idError) setIdError('');
              }}
              placeholder={nodeReady ? 'Enter your Gaming ID...' : 'Click Start to prepare node...'}
              className="w-full h-10 rounded-xl bg-[#1b1b2f] border border-white/18 px-3.5 text-sm text-white placeholder:text-[#88829e] focus:outline-none focus:border-[var(--accent)] disabled:opacity-55"
            />
            {idError && <p className="text-xs text-rose-300 mt-1">{idError}</p>}
          </div>
          <button
            type="submit"
            disabled={nodeConnecting}
            className="h-10 px-5 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {nodeConnecting
              ? 'Linking...'
              : !nodeReady
                ? 'Start'
                : connectedGamingId && connectedGamingId === gamingIdInput.trim()
                  ? 'Connected'
                  : 'Link Gaming ID'}
          </button>
        </form>
      </section>

      {/* Engine Tabs */}
      <nav
        className="grid grid-cols-2 md:grid-cols-4 gap-3"
        role="tablist"
        aria-label="Flight simulation engine"
      >
        {ENGINE_ORDER.map((id) => {
          const item = ENGINE_SETTINGS[id];
          const active = selectedEngine === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-engine={id}
              onClick={() => onSelectEngine(id)}
              style={{ ['--tab-accent' as string]: item.hex }}
              className={`h-12 rounded-2xl border font-display text-base sm:text-lg font-extrabold tracking-wide transition cursor-pointer whitespace-nowrap px-4 ${
                id !== 'onewin' ? 'italic' : ''
              } ${
                active
                  ? 'engine-tab-active'
                  : 'border-[#554a78]/70 bg-gradient-to-br from-[#1a1734] to-[#131529] text-[#afa8cc] hover:text-white hover:border-white/35'
              }`}
            >
              {item.name}
            </button>
          );
        })}
      </nav>

      {/* Top Two-Column Telemetry Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex-1">
            <FlightPerformanceChart engine={selectedEngine} snapshot={snapshot} />
          </div>
        </div>

        {/* Next Signal Hero Panel (Token & Subscription Gated) */}
        <section
          className="lg:col-span-5 rounded-2xl border signal-orbit p-5 flex flex-col justify-between gap-4 min-h-[260px]"
          aria-label="Next round signal panel"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold tracking-[0.22em] text-[var(--soft)] uppercase">
              Next Signal
            </span>
            <span className="text-xs font-mono tabular-nums text-[#c4b4c9]">
              {setting.name} · #{String(snapshot.previewIndex + 1).padStart(4, '0')}
            </span>
          </div>

          <div className="text-center py-2">
            {signalUnlocked ? (
              <>
                <div
                  data-testid="signal-value"
                  className="signal-readout text-6xl sm:text-7xl font-extrabold tracking-tight text-[#fff4f8] leading-none"
                >
                  {snapshot.preview.toFixed(2)}
                  <span className="text-4xl text-[var(--soft)] ml-1">×</span>
                </div>
                <p className="mt-3 text-xs font-medium text-emerald-300 flex items-center justify-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  {isElite ? 'Unlocked via Elite Desk Pass' : 'Unlocked for this round'}
                </p>
              </>
            ) : (
              <div className="space-y-3">
                <div
                  data-testid="signal-locked-display"
                  className="signal-readout text-5xl sm:text-6xl font-extrabold tracking-tight text-white/30 select-none leading-none"
                >
                  •••<span className="text-3xl ml-1">×</span>
                </div>
                <p className="text-xs text-[#c7bdd6] max-w-xs mx-auto leading-relaxed">
                  {!isAuthenticated
                    ? 'Sign in with Google to receive 5 starter tokens and unlock live round signals.'
                    : tokensBalance >= SIGNAL_UNLOCK_COST
                      ? `Spend ${SIGNAL_UNLOCK_COST} token to reveal Round #${String(snapshot.previewIndex + 1).padStart(4, '0')} or upgrade to Elite for unlimited unlocks.`
                      : 'No signal tokens left. Activate a subscription plan starting at $30/mo.'}
                </p>
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={handleUnlockClick}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white border border-[#ff5a89] bg-gradient-to-b from-[#e94477] to-[#970d38] hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {!isAuthenticated ? (
                      <>
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        Sign In to Unlock
                      </>
                    ) : tokensBalance >= SIGNAL_UNLOCK_COST ? (
                      <>
                        <Lock className="w-4 h-4" aria-hidden="true" />
                        {unlockBusy ? 'Unlocking...' : `Unlock Signal (${SIGNAL_UNLOCK_COST} Token)`}
                      </>
                    ) : (
                      <>
                        <Wallet className="w-4 h-4" aria-hidden="true" />
                        Choose Subscription Plan
                      </>
                    )}
                  </button>
                </div>
                {unlockFeedback && (
                  <p className="text-xs text-rose-300 mt-1">{unlockFeedback}</p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/14 bg-[#1d1424]/90 px-4 py-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">
                {snapshot.phase === 'CRASHED' ? 'Next round ready' : 'Signal locked to round'}
              </p>
              <p className="text-xs text-[#b6aabb] mt-0.5">
                {snapshot.phase === 'FLYING'
                  ? 'Until current flight ends'
                  : snapshot.phase === 'CRASHED'
                    ? 'Waiting for next takeoff'
                    : 'Before takeoff'}
              </p>
            </div>
            <div className="font-display text-2xl sm:text-3xl font-bold tabular-nums text-[#ffc281] pl-4 border-l border-white/15">
              {countdown}
            </div>
          </div>
        </section>
      </div>

      {/* Status Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[#766179]/40 bg-gradient-to-br from-[#30221f]/90 to-[#1f1a29]/95 px-5 py-4">
          <p className="text-xs font-semibold text-[#d9d2e8]">Round Status</p>
          <p className="font-display text-2xl font-extrabold text-[#ffc88b] mt-1.5">
            {snapshot.phase === 'WAITING'
              ? 'Preparing'
              : snapshot.phase === 'FLYING'
                ? 'Flying'
                : 'Crashed'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#7353a2]/45 bg-gradient-to-br from-[#2b163e]/90 to-[#1a1830]/95 px-5 py-4">
          <p className="text-xs font-semibold text-[#d9d2e8]">Round Timing</p>
          <p className="font-display text-2xl font-extrabold tabular-nums text-[#ede0ff] mt-1.5">
            {countdown}
          </p>
        </div>

        <div className="rounded-2xl border border-[#1c7778]/50 bg-gradient-to-br from-[#102f34]/90 to-[#091e29]/95 px-5 py-4">
          <p className="text-xs font-semibold text-[#d9d2e8]">Active Engine & Wallet</p>
          <p className="font-display text-lg font-bold text-[#bcfff1] mt-1">
            {setting.name} · Local Engine
          </p>
          <p className="text-xs text-[#92bcbc] mt-0.5 tabular-nums">
            {isAuthenticated
              ? `${tokensBalance.toLocaleString('en-US')} tokens available · Plan: ${(profile?.subscriptionTier || 'free').toUpperCase()}`
              : 'Sign in to track wallet tokens & active plan'}
          </p>
        </div>
      </div>

      {/* Recent Results History */}
      <section className="rounded-2xl border border-[#786189]/35 bg-gradient-to-br from-[#281a32]/75 to-[#151829]/90 px-5 py-4 flex flex-col lg:flex-row lg:items-center gap-4">
        <div className="lg:min-w-[205px]">
          <h3 className="font-display text-base font-bold text-white">Recent Results</h3>
          <p className="text-xs text-[#bab2c7] mt-0.5">
            Last {recentHistory.length} completed local rounds
          </p>
        </div>
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 flex-1"
          aria-label="Completed local game multiplier history"
        >
          {recentHistory.length === 0 ? (
            <span className="text-xs text-[#aaa5c8]">Waiting for completed rounds...</span>
          ) : (
            recentHistory.map((item) => (
              <span
                key={`${item.index}-${item.start}`}
                className={`shrink-0 min-w-[62px] text-center rounded-lg px-2.5 py-2 text-xs font-mono font-bold tabular-nums ${
                  item.target >= 4
                    ? 'bg-[#581d38] text-[#ffd3dc]'
                    : item.target >= 2
                      ? 'bg-[#093d46] text-[#48f5dc]'
                      : 'bg-[#22243d] text-[#b7c5de]'
                }`}
              >
                {item.target.toFixed(2)}×
              </span>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
