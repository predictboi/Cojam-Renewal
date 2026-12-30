// Historical evidence for the one sealed round. Official pages can be
// unreachable from the worker. Retain only the dated excerpts and source
// digests, never network headers, HTML scripts or names from the vote feed.
import assert from 'node:assert/strict';
import recess21 from './commons-2026-12-21.json' with {type:'json'};
import archive from './commons-2026-12-23.json' with {type:'json'};
import {divisions,recessProof,votes} from './commons.mjs';
import {reader} from './topics.mjs';
import {fingerprint} from './archived-round.mjs';

const capturedDigest='63497535584f73490332dc9fd0185e74a5366fb3c346a4fdd9c3c8f92123a24f';


export async function corroborateCommons(m,now,live=reader(),snapshot){
  const earlier=m.t===Date.UTC(2026,11,21);
  const target=earlier?m.t:Date.UTC(2026,11,23);
  snapshot??=earlier?recess21:archive;
  assert(m.symbol==='commons'&&m.t===target&&m.sourceUrl===votes(target),'wrong_market');
  assert(fingerprint(snapshot)===(earlier?'100daaf1eadf5084027df8378286dc92f40b5431aa7053552d36a5cc084a51bc':capturedDigest),'changed_archive');
  const {sources,records,capturedAt}=snapshot;
  assert(Date.parse(capturedAt)>=m.at&&Date.parse(capturedAt)<=now,'wrong_observation_window');
  const urls=[m.sourceUrl];
  // Both datasets are still required from Parliament. Only the supporting
  // Hansard and calendar pages can use dated extracts from the recorded read.
  const [day,recent]=await Promise.all([live.json(urls[0]),live.json(sources[1].url)]);
  assert(Array.isArray(day)&&day.length===0&&fingerprint(day)===sources[0].sha256,'source_conflict');
  assert(Array.isArray(recent)&&recent.length,'incomplete_divisions');
  const evidence={
    json:async url=>url===urls[0]?day:recent,
    raw:async url=>{
      if(url===sources[2].url)return records.transcript;
      assert(url===sources[3].url,'wrong_calendar');
      return [records.selected,records.status,records.calendar].join('\n');
    }
  };
  const {value,detail}=await divisions(target,evidence,urls,true);
  const result={value,at:new Date(now).toISOString(),detail:{...detail,
    corroboration:'archived-hansard-and-calendar',capturedAt,archiveDigest:fingerprint(snapshot)},
    sources:[...await live.proof(urls.slice(0,2)),...sources.slice(2)]};
  assert(recessProof(target,result),'invalid_recess_proof');
  return result;
}
