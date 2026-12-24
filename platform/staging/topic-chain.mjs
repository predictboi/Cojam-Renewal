// Isolated short-lived EVM. No shared provider with an outstanding older round.
import publish from '../../contracts/scenarios/automated.cjs';
import assert from 'node:assert/strict';
import {fingerprint,pinnedRound} from './archived-round.mjs';
let raw='';
for await(const chunk of process.stdin)raw+=chunk;
const {round,seed,commitment,outcomes,order,archivedBallots}=JSON.parse(raw);
if(archivedBallots){
  assert(!seed&&outcomes&&order&&pinnedRound({round,id:round.id,kind:'daily',ballots:archivedBallots}),'invalid_archive');
}
const chain=await publish(round,seed,{expected:commitment?.publication,archivedBallots});
const job=await chain.play();
const {ballots}=job,{publication}=chain;
const ballotHash=fingerprint(ballots);
if(outcomes){
  assert.deepEqual(publication,commitment.publication);
  assert.equal(ballotHash,commitment.ballotHash);
  await job.close();
  const rewards=await job.pay(outcomes,order);
  process.stdout.write(JSON.stringify({rewards}));
}else process.stdout.write(JSON.stringify({publication,ballots,ballotHash}));
