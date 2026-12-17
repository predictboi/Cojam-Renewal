"""Test-only settlement runner. Only public price reads, no credentials or real funds."""
import json, time, hashlib
from datetime import datetime,timezone
from pathlib import Path
import prices
root=Path(__file__).resolve().parent
def emit(stage,**fields):
 print(json.dumps({'time':datetime.now(timezone.utc).isoformat(),'stage':stage,**fields}),flush=True)
def save(target,obj):
 p=root/target
 tmp=p.with_suffix('.incoming')
 tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2))
 tmp.replace(p)
def read(target):
 return json.loads((root/target).read_text())
def add_votes():
 raw=(root/'evm/participants.json').read_bytes()
 p=json.loads(raw)
 assert len(p)==len(set(i['address'].lower() for i in p))==30
 assert all(len(i['choices'])==5 and set(i['choices'])<={1,2} for i in p)
 r=read('round.json')
 assert (prices.stamp(r['closesAt'])-prices.stamp(r['openedAt']))==6*3600000
 for i,m in enumerate(r['markets']):
  m['votes']=[sum(x['choices'][i]==k for x in p) for k in [1,2]]
 r['ballotHash']=hashlib.sha256(raw).hexdigest()
 r['stagingOnly']=True
 r['sourceMode']='fixed-threshold-test'
 save('round.json',r)
 emit('votes',totals=[m['votes'] for m in r['markets']],commitment=r['ballotHash'])
def wait_until(when):
 while True:
  left=prices.stamp(when)/1000-time.time()
  if left<=0: return
  time.sleep(min(300,left))
def settle():
 r=read('round.json')
 for n in range(30):
  try:
   prices.run(True)
   answer=read('round.json')
   assert r.get('ballotHash') and answer['ballotHash']==hashlib.sha256((root/'evm/participants.json').read_bytes()).hexdigest()
   assert [m['threshold'] for m in r['markets']]==[m['threshold'] for m in answer['markets']]
   actual=[m['outcome'] for m in answer['markets']]
   save('outcomes.json',actual)
   emit('settled',outcomes=actual)
   return
  except (Exception,SystemExit) as exc:
   emit('retry',trial=n+1,reason=str(exc)[:120])
   time.sleep(min(90,5+5*n))
 raise RuntimeError('Failed cross-check; keep unresolved until manual review')
if __name__=='__main__':
 emit('waiting-for-ballots')
 while not (root/'evm/participants.json').exists():
  time.sleep(5)
 add_votes()
 wait_until(prices.closed)
 emit('voting-closed')
 wait_until(prices.resolve)
 time.sleep(5)
 settle()
