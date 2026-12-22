import {lean, type Lean} from './flash-math';
import type {FlashAsset, FlashConfig, FlashDirection, FlashRound} from './flash-types';

export type Snapshot = {config:FlashConfig; points:number; revision:number; rounds:FlashRound[]; sequence?:number};
export type Pending = {asset:string; stake:number; direction?:FlashDirection};
export type Position = Lean | 'delayed' | 'settling' | 'won' | 'lost' | 'refunded' | 'void';

export function position(round:Pick<FlashRound,'status'|'direction'|'startPrice'|'referenceAt'|'endAt'>,
  asset:Pick<FlashAsset,'price'|'priceAt'>, now:number, offline=false):Position {
  switch(round.status){
    case 'WON': return 'won';
    case 'LOST': return 'lost';
    case 'REFUNDED': return 'refunded';
    case 'VOID': return 'void';
  }
  if(now>=Date.parse(round.endAt))return 'settling';
  const at=Date.parse(asset.priceAt??'');
  if(offline || !asset.price || !Number.isFinite(asset.price) || asset.price<=0 ||
    !Number.isFinite(at) || now-at>=8000 || (round.referenceAt && at<Date.parse(round.referenceAt)))return 'delayed';
  return lean(round.direction,round.startPrice,asset.price);
}

// A later poll can include the debit before the response to that particular tap arrives.
export function capacity(snapshot:Snapshot, requests:Iterable<Pending>){
  const open=new Set(snapshot.rounds.filter(r=>r.status==='OPEN').map(r=>r.asset));
  let balance=snapshot.points;
  const activeCount=open.size;
  for(const {asset,stake} of requests){
    if(stake && !open.has(asset)){
      balance-=stake;
      open.add(asset);
    }
  }
  return {balance:Math.max(0,balance),activeCount,full:open.size>=snapshot.config.maxConcurrentPerUser,open};
}

// Flash snapshots can arrive out of order across markets, including two flips within one millisecond.
export function latestSnapshot(current:Snapshot|undefined, next:Snapshot){
  if (!current) return next;
  const order=next.revision-current.revision ||
    Date.parse(next.config.serverNow)-Date.parse(current.config.serverNow) ||
    (next.sequence??0)-(current.sequence??0);
  return order<0 ? current : next;
}

// Only announce a server settlement witnessed on this screen. A reconnect
// after a long outage should update the record without replaying old wins.
export function newWins(open: ReadonlySet<string>, rounds: readonly FlashRound[], since: number, now: number) {
  return rounds.filter(r => {
    if (r.status !== 'WON' || !open.has(r.id) || !r.settledAt) return false;
    const at = Date.parse(r.settledAt);
    return at >= since && now - at < 8000;
  });
}
