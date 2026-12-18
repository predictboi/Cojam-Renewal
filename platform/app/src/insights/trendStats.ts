import type { Today, Market } from '../api/types';
import { splitView } from '../lib/dataLine';

export function readyForTrends(day?: Today): day is Today {
  return !!day?.completed && day.state==='open' && day.markets.length===5 &&
    day.markets.every(m=>m.choice.chain===1 || m.choice.chain===2);
}

export function trendRows(markets: Market[]) {
  const rows = markets.map(m=>{
    const view=m.split && splitView(m.split);
    const right=view && view.kind!=='counting' ? m.split!.rightShare : null;
    const gap=right===null ? null : Math.abs(100-2*right);
    const match=view?.kind==='side' ? (view.side==='r')===(m.choice.chain===2) : null;
    return {m, right, gap, match};
  });
  const known=rows.filter(row=>row.right!==null);
  const closest=Math.min(...known.map(row=>row.gap!));
  const ties=known.filter(row=>row.gap===0).length;
  const same=known.filter(row=>row.match).length;
  const tight=known.filter(row=>row.gap===closest).map(row=>row.m.n);
  return {rows, same, ties, decided:known.length-ties, tight};
}
