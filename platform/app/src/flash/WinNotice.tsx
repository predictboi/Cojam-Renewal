import { createPortal } from 'react-dom';
import { playWinFeedback } from './win-feedback';
import { Trophy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLang, t as translate } from '../i18n';
import { useUi } from '../state/ui';
import { fill, flashCopy } from './flash-copy';
import { fmtSigned } from './flash-format';
import { newWins } from './flash-state';
import type { FlashRound } from './flash-types';
import type { FlashGame } from './use-flash';
import './win-notice.css';

// Mounted only for the current chart or board, keyed by account and chart asset.
export function WinNotice({ game, asset }: { game: FlashGame; asset?: string }) {
  const { lang } = useLang();
  const t = flashCopy[lang];
  const covered = useUi(s => !!s.sheet);
  const { rounds, offset } = game;
  const open = useRef(new Set<string>());
  const since = useRef(Date.now() + offset.current);
  const [wins, setWins] = useState<FlashRound[]>([]);

  useEffect(() => {
    const reset = () => {
      open.current.clear();
      since.current = Date.now() + offset.current;
      setWins([]);
    };
    document.addEventListener('visibilitychange', reset);
    return () => document.removeEventListener('visibilitychange', reset);
  }, [offset]);

  useEffect(() => {
    if (document.hidden || covered) {
      open.current.clear();
      setWins(previous => previous.length ? [] : previous);
      return;
    }
    const watched = asset ? rounds.filter(r => r.asset === asset) : rounds;
    const hits = newWins(open.current, watched, since.current, Date.now() + offset.current);
    open.current = new Set(watched.filter(r => r.status === 'OPEN').map(r => r.id));
    if (hits.length) {
      if (!wins.length) playWinFeedback();
      setWins(previous => [...previous, ...hits]);
    }
  }, [rounds, asset, covered, offset, wins.length]);

  useEffect(() => {
    if (!wins.length) return;
    const timer = window.setTimeout(() => setWins([]), 5000);
    return () => clearTimeout(timer);
  }, [wins]);

  const last = wins.at(-1);
  const symbol = game.config?.assets.find(a => a.id === last?.asset)?.symbol.replace(/^.*:/, '');
  const net = wins.reduce((sum, r) => sum + r.payout - r.initialStake, 0);
  return createPortal(<div className="fm-celebrate" data-multi={!asset} role="status" aria-atomic="true">
    {last && <button type="button" className="fm-prize" key={last.id} onClick={() => setWins([])}>
      <span className="fm-cup" aria-hidden="true"><Trophy size={24} strokeWidth={2.4} /></span>
      <span className="fm-prize-text">
        <b>{wins.length === 1 ? `${symbol ?? last.assetName} · ${last.direction} ${t.sWON}!` : fill(t.wins, { n: wins.length })}</b>
        <span>{t.netProfit} <strong>{fmtSigned(lang, net)}P</strong></span>
      </span>
      <X className="fm-prize-close" size={15} strokeWidth={2.5} aria-hidden="true" />
      <span className="sr-only">{translate('common.close')}</span>
      <span className="fm-sparks" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/></span>
    </button>}
  </div>, document.body);
}
