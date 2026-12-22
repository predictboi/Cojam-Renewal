// Isolated short-lived EVM. No shared provider with an outstanding older round.
import publish from '../../contracts/scenarios/automated.cjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
let raw='';
for await(const chunk of process.stdin)raw+=chunk;
const {round,seed,commitment,outcomes,order}=JSON.parse(raw);
const chain=await publish(round,seed);
const job=await chain.play();
const {ballots}=job,{publication}=chain;
const ballotHash=createHash('sha256').update(JSON.stringify(ballots)).digest('hex');
if(outcomes){
  assert.deepEqual(publication,commitment.publication);
  assert.equal(ballotHash,commitment.ballotHash);
  await job.close();
  const rewards=await job.pay(outcomes,order);
  process.stdout.write(JSON.stringify({rewards}));
}else process.stdout.write(JSON.stringify({publication,ballots,ballotHash}));
