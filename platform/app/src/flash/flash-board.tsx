import { ArrowDown, ArrowUp, Check, Minus, Plus, Repeat2 } from 'lucide-react';
import { useState } from 'react';

import type { Lang } from '../i18n/langs';

import type { FlashCopy } from './flash-copy';
import { fill } from './flash-copy';
import { fmtInt, fmtPct, fmtPrice } from './flash-format';
import { change, flipBlock, flipPreview, opposite, payoutFor, STAKE_CHIPS } from './flash-math';
import type { FlashAsset, FlashConfig, FlashDirection, FlashRound } from './flash-types';
import { AssetLogo } from './AssetLogo';
import type { FlashGame } from './use-flash';
import { useClock } from './use-flash-motion';

export function Movement({ asset, lang, graph = false }: { asset: FlashAsset; lang: Lang; graph?: boolean }) {
  const series = asset.series ?? [];
  const first = series[0];
  const last = series.at(-1);
  if (!first || !last || first.t === last.t || first.p <= 0) {
    return graph ? <span className="mx-spark" aria-hidden="true" /> : null;
  }
  const delta = change(first.p, last.p);
  const color = delta === 0 ? 'var(--flash-muted)' : delta > 0 ? 'var(--flash-live)' : 'var(--flash-down)';
  if (!graph) {
    return <span className="mx-move" style={{ color }}>{fmtPct(lang, delta, 3)}</span>;
  }
  const values = series.map(point => point.p);
  const lo = Math.min(...values);
  const range = Math.max(...values) - lo;
  const points = series.map(({ p, t }) => [100 * (t - first.t) / (last.t - first.t), range ? 27 - 24 * (p - lo) / range : 15].join(',')).join(' ');
  return (
    <svg className="mx-spark" viewBox="0 0 100 30" aria-hidden="true" preserveAspectRatio="none" style={{ color }}>
      <polygon points={`0,30 ${points} 100,30`} fill="currentColor" opacity=".08" />
      <polyline points={points} fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

type StakeProps = { config: FlashConfig; t: FlashCopy; value: number; setValue: (value: number) => void; busy: boolean; balance: number; multi?: boolean };

export function StakeField({ config, t, value, setValue, busy, balance, multi }: StakeProps) {
  const { minStake: min, maxStake: max } = config;
  const presets = Array.from(new Set([min, ...STAKE_CHIPS.filter(v => v > min && v < max).slice(0, 2), max]));
  const invalid = value < min || value > max;
  const label = multi ? t.perAsset : t.stake;
  const step = (by: number) => setValue(Math.max(min, Math.min(max, value + by)));
  return (
    <div className="mx-stake" role="group" aria-label={label}>
      <div className="mx-field">
        <button type="button" aria-label={t.less} disabled={busy || value <= min} onClick={() => step(-5)}><Minus size={16} /></button>
        <label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={label}
            aria-invalid={invalid}
            disabled={busy}
            value={value || ''}
            placeholder={String(min)}
            style={{ width: `${Math.max(2, String(value).length)}ch` }}
            onFocus={e => e.target.select()}
            onChange={(e) => {
              if (/^\d{0,7}$/.test(e.target.value)) {
                setValue(Number(e.target.value));
              }
            }}
          />
          P
        </label>
        <button type="button" aria-label={t.more} disabled={busy || value >= max} onClick={() => step(5)}><Plus size={16} /></button>
      </div>
      {invalid && <small role="alert">{fill(t.stakeRange, { min, max })}</small>}
      <div className="mx-presets">
        {presets.map(n => <button key={n} type="button" disabled={busy || n > balance} aria-pressed={value === n} onClick={() => setValue(n)}>{n}</button>)}
      </div>
    </div>
  );
}

type BoardProps = { game: FlashGame; t: FlashCopy; lang: Lang; openChart: (asset: string) => void };

export function ActivePick({ game, round, now, t, lang, openChart, inChart }: BoardProps & { inChart?: boolean; round: FlashRound; now: number }) {
  const [confirm, setConfirm] = useState(false);
  const block = flipBlock(round, now, 0);
  // A new pick can arrive between ticks. Never show more than its full duration.
  const seconds = (at: string) => fill(t.shortTime, { s: Math.max(0, Math.ceil((Date.parse(at) - Math.max(now, Date.parse(round.startAt))) / 1000)) });
  const preview = flipPreview(round.stake, round.changeFeeBps);
  const next = opposite(round.direction);
  if (confirm && !block) {
    return (
      <div className="mx-confirm">
        <b>{fill(t.flipConfirm, { dir: next })}</b>
        <p>{fill(t.flipCost, { fee: fmtInt(lang, preview.fee), stake: fmtInt(lang, preview.remaining) })}</p>
        {round.switchResetsPrice && <p>{t.flipReset}</p>}
        <div>
          <button type="button" disabled={!!game.busy} onClick={() => setConfirm(false)}>{t.cancel}</button>
          <button type="button" disabled={!!game.busy} onClick={() => void game.flip(round.asset).then(() => setConfirm(false))}>{fill(t.flipTo, { dir: next })}</button>
        </div>
      </div>
    );
  }
  return (
    <>
      <button className="mx-current" disabled={inChart || !!game.busy} type="button" onClick={() => openChart(round.asset)}>
        <span>
          <b data-dir={round.direction}>{round.direction}</b>
          {' '}
          ·
          {' '}
          {round.stake}
          {' '}
          P
        </span>
        <strong>{seconds(round.endAt)}</strong>
      </button>
      {Date.parse(round.endAt) <= now
        ? <button type="button" disabled={inChart} onClick={() => openChart(round.asset)}>{t.settling}</button>
        : (
            <button type="button" className="mx-flip" disabled={!!block || !!game.busy} onClick={() => setConfirm(true)}>
              {block
                ? block === 'tooSmall' ? t.flipSmall : block === 'maxChanges' ? t.flipMax : t.flipLocked
                : (
                    <>
                      {inChart && <Repeat2 size={14} />}
                      <span>{t.flip}</span>
                      <strong>{seconds(round.lockAt)}</strong>
                    </>
                  )}
            </button>
          )}
    </>
  );
}

export function FlashBoard(props: BoardProps) {
  const { game, t, lang, openChart } = props;
  const config = game.config!;
  const now = useClock(true, 500) + game.offset.current;
  const [value, setValue] = useState(() => Math.min(config.maxStake, Math.max(config.minStake, 25)));
  const [selection, select] = useState<Record<string, FlashDirection | undefined>>({});
  const [submitted, setSubmitted] = useState<{ ids: string[]; amount: number } | null>(null);
  const active = Object.values(game.views).filter(v => v.kind === 'active').length;
  const available = (a: FlashAsset) => a.open && !game.configError && (a.price ?? 0) > 0 && !!a.priceAt && now - Date.parse(a.priceAt) < 8000;
  const picks = config.assets.flatMap((a) => {
    const direction = selection[a.id];
    const status = game.views[a.id]?.kind;
    return direction && status !== 'active' && status !== 'result' ? [{ asset: a.id, direction }] : [];
  });
  const total = picks.length * value;
  const full = picks.length + active > config.maxConcurrentPerUser;
  const insufficient = game.balance !== null && total > game.balance;
  const stale = config.assets.some(a => picks.some(p => p.asset === a.id) && !available(a));
  const disabled = !!game.busy || !picks.length || full || stale || insufficient || game.balance === null || value < config.minStake || value > config.maxStake;
  const started = submitted?.ids.filter(id => ['active', 'result'].includes(game.views[id]?.kind ?? '')).length ?? 0;
  const start = () => {
    if (disabled) {
      return;
    }
    setSubmitted(null);
    void game.placeMany(picks, value).then(ok => {
      if (!ok) return;
      setSubmitted({ ids: picks.map(p => p.asset), amount: value });
      select({});
    });
  };
  return (
    <section className="mx-board">
      <header>
        <strong>{fill(t.multiTitle, { s: config.durationSec })}</strong>
        <span>{fill(t.ongoing, { n: active })}</span>
      </header>
      <div className="mx-rows">
        {config.assets.map((asset) => {
          const { id, symbol, price } = asset;
          const view = game.views[id];
          return (
            <div key={id} role="group" aria-label={asset.name} className="mx-row" data-choice={view?.round.direction ?? selection[id]}>
              <button type="button" className="mx-asset" onClick={() => openChart(id)} disabled={!!game.busy}>
                <strong>
                  <AssetLogo id={id} symbol={symbol} size={22} />
                  {symbol.replace(/^.*:/, '')}
                </strong>
                <Movement asset={asset} lang={lang} graph />
                <span>{fmtPrice(lang, price)}</span>
              </button>
              {view?.kind === 'active'
                ? <ActivePick key={view.round.id} {...props} round={view.round} now={now} />
                : view?.kind === 'result'
                  ? (
                      <>
                        <button type="button" className="mx-current" disabled={!!game.busy} onClick={() => openChart(id)}>
                          <b data-dir={view.round.direction}>{view.round.direction}</b>
                          {view.round.status === 'LOST' ? t.sLOST : view.round.status === 'REFUNDED' ? t.sREFUNDED : `+${fmtInt(lang, view.round.payout)} P`}
                        </button>
                        <button type="button" className="mx-flip" disabled={!!game.busy} onClick={() => game.dismiss(id)}>{t.again}</button>
                      </>
                    )
                  : !available(asset) && !selection[id]
                      ? <small className="mx-paused">{!asset.price ? t.priceLoading : asset.closedReason === 'schedule' ? t.closed : t.priceStale}</small>
                      : (['UP', 'DOWN'] as const).map((dir) => {
                          const pressed = selection[id] === dir;
                          const Icon = pressed ? Check : dir === 'UP' ? ArrowUp : ArrowDown;
                          return (
                            <button
                              type="button"
                              key={dir}
                              aria-pressed={pressed}
                              data-dir={dir}
                              disabled={!config.enabled || !!game.busy || (!available(asset) && !pressed)}
                              onClick={() => {
                                setSubmitted(null);
                                game.clearFailure();
                                select(old => ({ ...old, [id]: pressed ? undefined : dir }));
                              }}
                            >
                              <Icon size={14} strokeWidth={2.6} />
                              {dir}
                            </button>
                          );
                        })}
            </div>
          );
        })}
      </div>
      {config.enabled && <div className="mx-ticket">
        <div>
          <b>{t.perAsset}</b>
          {value >= config.minStake && value <= config.maxStake && <span>{fill(t.ifWin, { payout: fmtInt(lang, payoutFor(value, config.payoutMultiplierBps)) })}</span>}
        </div>
        <StakeField {...{ t, config, value, setValue }} busy={!!game.busy} balance={game.balance ?? 0} multi />
        {submitted && started === submitted.ids.length && <small role="status">{fill(t.started, { n: started, total: submitted.ids.length, amount: fmtInt(lang, started * submitted.amount) })}</small>}
        <button type="button" className="mx-start" disabled={disabled} onClick={start}>
          {game.busy === 'place' ? t.loadingBatch : full ? fill(t.limit, { n: config.maxConcurrentPerUser }) : stale ? t.priceStale : insufficient ? t.insufficient : picks.length ? fill(t.multiStart, { n: picks.length, total: fmtInt(lang, total) }) : t.multiHint}
        </button>
        <small>
          {t.multiRule}
          {' '}
          {t.noCash}
        </small>
      </div>}
    </section>
  );
}
