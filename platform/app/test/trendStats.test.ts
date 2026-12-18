import {describe,it,expect} from 'vitest';
import type {Market,Today} from '../src/api/types';
import {readyForTrends,trendRows} from '../src/insights/trendStats';

const markets=[47,57,50,43,50].map((rightShare,i)=>({
  n:i+1,choice:{chain:i%2?2:1},split:{players:30,rightShare,topRightShare:null}
})) as Market[];
const day={state:'open',completed:true,markets} as Today;

describe('five-pick trend summary',()=>{
  it('does not show before the fifth saved pick, after close or during undo',()=>{
    expect(readyForTrends(day)).toBe(true);
    expect(readyForTrends({...day,completed:false})).toBe(false);
    expect(readyForTrends({...day,state:'closed'})).toBe(false);
    expect(readyForTrends({...day,markets:markets.slice(1)})).toBe(false);
    expect(readyForTrends({...day,markets:markets.map((m,i)=>i===4?{...m,choice:{chain:0}}:m)})).toBe(false);
  });
  it('excludes ties from majority matches and includes every equal split',()=>{
    expect(trendRows(markets)).toMatchObject({decided:3,same:2,ties:2,tight:[3,5]});
  });
  it('does not leak a share below the player threshold or claim an agreement',()=>{
    const result=trendRows(markets.map(m=>({...m,split:{...m.split!,players:29}})));
    expect(result).toMatchObject({decided:0,same:0,tight:[]});
    expect(result.rows.every(r=>r.right===null && r.gap===null)).toBe(true);
  });
});
