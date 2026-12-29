import { WinNotice } from './WinNotice';
import { ArrowDown, ArrowUp, Check, CornerUpLeft, Ellipsis, Equal, Minus, Plus, Repeat2, X, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import type { Lang } from '../i18n/langs';

import type { FlashCopy } from './flash-copy';
import {inlineText} from '../i18n/inline';
import { fill } from './flash-copy';
import { fmtInt, fmtPct, fmtPrice, fmtSigned } from './flash-format';
import { change, flipBlock, flipPreview, opposite, payoutFor, STAKE_CHIPS } from './flash-math';
import type { FlashAsset, FlashRound } from './flash-types';
import { AssetLogo } from './AssetLogo';
import type { FlashGame } from './use-flash';
import { position, type Position } from './flash-state';
import { chartMinute, CHART_WINDOW_MS } from './flash-motion';
import { useClock } from './use-flash-motion';

export function Movement({ asset, lang, end, graph = false }: { asset: FlashAsset; lang: Lang; end: number; graph?: boolean }) {
  const series = chartMinute(asset.series ?? [], end);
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
  const x = (t: number) => 100 * (t - (end - CHART_WINDOW_MS)) / CHART_WINDOW_MS;
  const points = series.map(({ p, t }) => [x(t), range ? 27 - 24 * (p - lo) / range : 15].join(',')).join(' ');
  return (
    <svg className="mx-spark" viewBox="0 0 100 30" aria-hidden="true" preserveAspectRatio="none" style={{ color: `var(--pick-tone, ${color})` }}>
      <polygon points={`${x(first.t)},30 ${points} ${x(last.t)},30`} fill="currentColor" opacity=".08" />
      <polyline points={points} fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export type StakeChoice = { value: number; setValue: (value: number) => void };

type ActionProps = { game: FlashGame; value: number; asset: FlashAsset; ready: boolean };

function overCap(config:{dailyStakeCapPerUser:number;spentStake?:number},value:number){
  return config.dailyStakeCapPerUser>0 && (config.spentStake??0)+value>config.dailyStakeCapPerUser;
}
export function DirectionButtons({ game, value, asset, ready }: ActionProps) {
  const { enabled, minStake, maxStake } = game.config!;
  const pending = game.pending(asset.id);
  const valid = value >= minStake && value <= maxStake;
  const blocked = game.config!.paused || overCap(game.config!,value) || !ready || !enabled || !valid || game.full || !!pending ||
    !!game.views[asset.id] || value > (game.balance ?? 0);
  return <div className="fm-actions">
    {(['UP','DOWN'] as const).map(dir => {
      const Icon = dir === 'UP' ? ArrowUp : ArrowDown;
      const busy = pending?.direction === dir;
      return <button type="button" key={dir} className="flash-go" data-dir={dir}
        aria-label={asset.name+' '+dir+(valid?' '+value+'P':'')} aria-busy={busy}
        disabled={blocked} onClick={()=>void game.place(asset.id,dir,value)}>
        <b>{busy ? <Ellipsis aria-hidden="true"/> : <Icon aria-hidden="true"/>}{dir}</b>
      </button>;
    })}
  </div>;
}

type StakeProps = StakeChoice & { game: FlashGame; t: FlashCopy; lang: Lang; multi?: boolean };

function WinPreview({ t, lang, stake, multiplier, initial = stake }: {
  t: FlashCopy; lang: Lang; stake: number; multiplier: number; initial?: number;
}) {
  const total = payoutFor(stake, multiplier);
  return <div className="fm-win" aria-live="polite" aria-atomic="true">
    <span>{t.winCondition}</span>
    <div>{t.ifWin}<strong>{fmtInt(lang, total)}P</strong></div>
    <div>{t.netProfit}<strong>{fmtSigned(lang, total - initial)}P</strong></div>
  </div>;
}

export function StakeField({ game, t, lang, value, setValue, multi }: StakeProps) {
  const config = game.config!;
  const balance = game.balance ?? 0;
  const { minStake: min, maxStake: max } = config;
  const presets = Array.from(new Set([min, ...STAKE_CHIPS.filter(v => v > min && v < max).slice(0, 2), max]));
  const invalid = value < min || value > max;
  const label = t.stake;
  const ceiling = Math.max(min, Math.min(max, balance));
  const slider = Math.max(min, Math.min(ceiling, value));
  const tr=inlineText(lang);
  const message = config.paused ? tr('신규 참여 일시 중단','New picks paused','新規参加を一時停止中','Tạm ngừng nhận lượt mới')
    : overCap(config,value) ? tr('오늘 참여할 수 있는 한도를 넘었어요.','Over your daily limit','本日の参加上限を超えています。','Đã vượt giới hạn tham gia hôm nay.')
    : game.full ? fill(t.limit, { n: config.maxConcurrentPerUser }) : value > balance ? t.insufficient : '';

  const step = (by: number) => setValue(Math.max(min, Math.min(max, value + by)));
  const controls = <>
    <input className="mx-range" type="range" aria-label={label} aria-valuetext={slider + 'P'}
      min={min} max={ceiling} step={1} value={slider} disabled={ceiling === min}
      style={{ backgroundSize: ((slider - min) * 100 / Math.max(1, ceiling - min)) + '% 4px, 100% 4px' }}
      onChange={e => setValue(e.currentTarget.valueAsNumber)} />
    <div className="mx-field">
      <button type="button" aria-label={t.less} disabled={value <= min} onClick={() => step(-5)}><Minus size={16} /></button>
      <label>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          aria-invalid={invalid}
          value={value || ''}
          placeholder={String(min)}
          style={{ width: `${String(value || min).length}ch` }}
          onFocus={e => e.target.select()}
          onChange={(e) => {
            if (/^\d{0,7}$/.test(e.target.value)) {
              setValue(Number(e.target.value));
            }
          }}
        />
        P
      </label>
      <button type="button" aria-label={t.more} disabled={value >= max} onClick={() => step(5)}><Plus size={16} /></button>
    </div>
    <div className="mx-presets">
      {presets.map(n => <button key={n} type="button" disabled={n > balance} aria-pressed={value === n} onClick={() => setValue(n)}>{n}</button>)}
    </div>
  </>;
  return (
    <div className="mx-stake" role="group" aria-label={label}>
      {invalid || message
        ? <div className="fm-stake-label"><b>{label}</b><span role="alert">{invalid ? fill(t.stakeRange, { min, max }) : message}</span></div>
        : <WinPreview t={t} lang={lang} stake={value} multiplier={config.payoutMultiplierBps} />}
      {multi ? controls : <details className="fm-adjust" onToggle={e=>{
        if(e.currentTarget.open) e.currentTarget.scrollIntoView({block:'nearest'});
      }}>
        <summary>{tr('포인트 조절','Edit stake','ポイントを調整','Điều chỉnh số điểm')}</summary>
        <div className="fm-editor">{controls}</div>
      </details>}
      {multi && <small className="mx-hint">{t.multiHint} {t.noCash}</small>}
    </div>
  );
}

type BoardProps = { game: FlashGame; t: FlashCopy; lang: Lang; openChart: (asset: string) => void };

export function ActivePick({ game, round, now, t, lang, openChart, inChart }: BoardProps & { inChart?: boolean; round: FlashRound; now: number }) {
  const [confirm, setConfirm] = useState(false);
  const confirmation = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (confirm) confirmation.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [confirm]);
  const busy = !!game.pending(round.asset);
  const block = flipBlock(round, now, 0);
  // A second tap on the original direction must not open the newly mounted controls.
  const justStarted = !inChart && now - Date.parse(round.startAt) < 400;
  // A new pick can arrive between ticks. Never show more than its full duration.
  const seconds = (at: string) => fill(t.shortTime, { s: Math.max(0, Math.ceil((Date.parse(at) - Math.max(now, Date.parse(round.startAt))) / 1000)) });
  const preview = flipPreview(round.stake, round.changeFeeBps);
  const next = opposite(round.direction);
  if (confirm && !block) {
    return (
      <div className="mx-confirm" ref={confirmation}>
        <b>{fill(t.flipConfirm, { dir: next })}</b>
        <p>{fill(t.flipCost, { fee: fmtInt(lang, preview.fee), stake: fmtInt(lang, preview.remaining) })}</p>
        {round.switchResetsPrice && <p>{t.flipReset}</p>}
        <WinPreview t={t} lang={lang} stake={preview.remaining} initial={round.initialStake} multiplier={round.payoutMultiplierBps} />
        <div>
          <button type="button" disabled={busy} onClick={() => setConfirm(false)}>{t.cancel}</button>
          <button type="button" disabled={busy} onClick={() => void game.flip(round.asset).then(() => setConfirm(false))}>{fill(t.flipTo, { dir: next })}</button>
        </div>
      </div>
    );
  }
  return (
    <>
      {inChart && <WinPreview t={t} lang={lang} stake={round.stake} initial={round.initialStake} multiplier={round.payoutMultiplierBps} />}
      <button className="mx-current" disabled={inChart || justStarted || busy} type="button" onClick={() => openChart(round.asset)}>
        <span>
          <b data-dir={round.direction}>{round.direction}</b>
          {inChart ? ' · ' : ' '}{round.stake}P
        </span>
        <strong>{seconds(round.endAt)}</strong>
      </button>
      {Date.parse(round.endAt) <= now
        ? <button type="button" disabled={inChart} onClick={() => openChart(round.asset)}>{t.settling}</button>
        : (
            <button type="button" className="mx-flip" disabled={!!block || justStarted || busy} onClick={() => setConfirm(true)}>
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

const positionMarks: Record<Position, LucideIcon> = {
  ahead: Plus, behind: Minus, even: Equal, delayed: Ellipsis, settling: Ellipsis,
  won: Check, lost: X, refunded: CornerUpLeft, void: Minus,
};

export function FlashBoard(props: BoardProps & StakeChoice) {
  const { game, t, lang, openChart, value, setValue } = props;
  const config = game.config!;
  const now = useClock(true, 500) + game.offset.current;
  const end = Date.parse(config.serverNow);
  const available = (a: FlashAsset) => a.open && !game.configError && (a.price ?? 0) > 0 && !!a.priceAt && now - Date.parse(a.priceAt) < 8000;
  return (
    <section className="mx-board">
      <header>
        <WinNotice key={game.key} game={game} />
        <strong>{fill(t.multiTitle, { s: config.durationSec })}</strong>
        <span>{fill(t.ongoing, { n: game.activeCount })}</span>
      </header>
      <div className="mx-rows">
        {config.assets.map((asset) => {
          const { id, symbol, price } = asset;
          const view = game.views[id];
          const state = view && position(view.round,asset,now,game.configError);
          const Mark = state && positionMarks[state];
          const status = state && ({
            ahead:t.ahead, behind:t.behind, even:t.even, delayed:t.priceStale, settling:t.settling,
            won:t.sWON, lost:t.sLOST, refunded:t.sREFUNDED, void:t.sVOID,
          })[state];
          return (
            <div key={id} role="group" aria-label={asset.name} className="mx-row" data-position={state}>
              <button type="button" className="mx-asset" onClick={() => openChart(id)} disabled={!!game.pending(id)}>
                <strong>
                  <AssetLogo id={id} symbol={symbol} size={22} />
                  {symbol.replace(/^.*:/, '')}
                </strong>
                <Movement asset={asset} lang={lang} end={end} graph />
                <span className="mx-price">{fmtPrice(lang, price)}
                  {Mark && <span className="mx-mark" role="img" aria-label={status} title={status}>
                    <Mark size={14} strokeWidth={3.5} aria-hidden="true" />
                  </span>}
                </span>
              </button>
              {view?.kind === 'active'
                ? <ActivePick key={view.round.id} {...props} round={view.round} now={now} />
                : view?.kind === 'result'
                  ? (
                      <>
                        <button type="button" className="mx-current" disabled={!!game.pending(id)} onClick={() => openChart(id)}>
                          <b data-dir={view.round.direction}>{view.round.direction}</b>
                          {view.round.status === 'WON' ? `+${fmtInt(lang, view.round.payout)} P` : status}
                        </button>
                        <button type="button" className="btn btn-primary mx-again" disabled={!!game.pending(id)} onClick={() => game.dismiss(id)}>{t.again}</button>
                      </>
                    )
                  : !available(asset)
                      ? <small className="mx-paused">{!asset.price ? t.priceLoading : asset.closedReason === 'schedule' ? t.closed : t.priceStale}</small>
                      : <DirectionButtons asset={asset} game={game} value={value} ready />}
            </div>
          );
        })}
      </div>
      {config.enabled && <div className="fm-ticket fm-order mx-ticket">
        <StakeField {...{ game, t, lang, value, setValue }} multi />
      </div>}
    </section>
  );
}
