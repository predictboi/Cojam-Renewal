import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {journal} from '../daily.mjs';
import {database} from '../extra-engine.mjs';
import {createFlash} from '../flash.mjs';
import {createPush} from '../push.mjs';
import {recordDaily} from '../ledger.mjs';
import {stores} from './client.mjs';

export const round={id:'world-2026-12-23',status:'settled',openedAt:'2026-12-22T15:00:00Z',closesAt:'2026-12-23T14:59:00Z',markets:[2,1,2,2,1].map(outcome=>({outcome,at:Date.parse('2026-12-23T15:30:00Z')}))};
export function fixture(){
  const dir=mkdtempSync(join(tmpdir(),'cojam-fixture-'));
  const db=database(join(dir,stores.ledger));
  createFlash(db);createPush(db,()=>[]);
  const now=Date.parse(round.openedAt)+1000,day=round.id.slice(6);
  for(const side of [1,2]){
    const user='player'+side;
    for(let i=0;i<5;i++)db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)').run(user,round.id+'#'+i,side,now,day);
    recordDaily(db,round,user,day,now);
  }
  db.close();
  database(join(dir,stores.checks)).close();
  journal(join(dir,stores.legacy)).close();
  const world=journal(join(dir,stores.world));
  const claim=world.claim({id:round.id});
  claim.write({...claim.state,status:'settled',round,rewards:{accounts:[]},outcomes:round.markets.map(m=>m.outcome),final:round.markets.map(()=>({value:1}))});
  world.close();
  return dir;
}
