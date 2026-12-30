import type { Lang, Market, ResultDay, Today } from '../api/types';

type Topic = Pick<Market, 'marketId' | 'category' | 'text' | 'resolvesAt'>;

// A player can read the published rules before picking. Never infer an answer from
// the elapsed time, the crowd split, or even an unconfirmed answer on a pending row.
export function briefingTopics(today: Today | undefined, days: ResultDay[], lang: Lang) {
  const rows = days.flatMap(d => d.rows);
  const finished = new Set(rows.filter(r => !['wait','none'].includes(r.outcome)).map(r => r.marketId));
  const waiting = rows.filter(r => r.outcome === 'wait' && r.choice);
  const picks = new Map(waiting.map(r => [r.marketId, r.choice]));
  const topics: Topic[] = today && today.state !== 'empty' ? today.markets : [];
  const published = new Set(topics.map(m => m.marketId));
  const queue = [...topics, ...waiting.filter(r => !published.has(r.marketId))
    .map(r => ({ ...r, resolvesAt: r.expectedAt }))];
  return queue.filter(m => !finished.has(m.marketId)).flatMap(m => {
    const text = m.text[lang] || m.text.en;
    if (!text?.title?.trim() || !text.rule?.trim()) return [];
    const choice = picks.get(m.marketId);
    return [{
      id: m.marketId, category: m.category, title: text.title, rule: text.rule,
      at: m.resolvesAt && Number.isFinite(m.resolvesAt) ? m.resolvesAt : undefined,
      picked: picks.has(m.marketId),
      ...(choice ? {pick: choice === 'l' ? text.left : text.right} : {}),
    }];
  }).sort((a,b) => (a.at ?? Infinity) - (b.at ?? Infinity)).slice(0,5);
}

// Visiting via a hidden tab, flashing the skeleton or immediately navigating away
// is not a read. The server owns uniqueness per player, mission and day.
export function onBriefingRead(page: Document, record: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const stop = () => {
    clearTimeout(timer);
    page.removeEventListener('visibilitychange', schedule);
  };
  function schedule() {
    clearTimeout(timer);
    if (page.visibilityState === 'visible') {
      timer = setTimeout(() => {
        stop();
        if (page.visibilityState === 'visible') record();
      }, 1000);
    }
  }
  page.addEventListener('visibilitychange', schedule);
  schedule();
  return stop;
}
