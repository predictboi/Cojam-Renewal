import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {participation} from './participation.mjs';
import {allowedInput} from './request-policy.mjs';

const day='2027-01-01',id='world-'+day;
const now=Date.parse(day+'T12:00:00+09:00'),closed=now+12*3600000;
const copy={title:'Question',left:'No',right:'Yes'};
const range=()=>[{id,kind:'daily',status:'closed',round:{id,openedAt:new Date(now-500).toISOString(),
  closesAt:new Date(closed-60000).toISOString(),markets:Array.from({length:5},()=>({votes:[30,0],text:{en:copy,ko:{...copy,title:'질문'}}}))},
  outcomes:[2,1,2,2,1],marketChecks:['confirmed','pending','confirmed','confirmed','confirmed'].map(status=>({status}))}];
const user=i=>'privy:'+String(i).padStart(64,'0');
function setup(){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE picks(player TEXT,id TEXT,choice INTEGER,at INTEGER,day TEXT,reward INTEGER,PRIMARY KEY(player,id))');
  const add=db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)');
  for(let i=0;i<30;i++)for(let j=0;j<5;j++){
    if(i===29&&j===2)continue;
    add.run(user(i),id+'#'+j,i<(j===3?15:19)?2:1,now,day,0);
  }
  for(const [p,k,r] of [['demo',id+'#0',0],[user(30),'x123',5],[user(31),id+'#5',0],[user(32),'replay-'+day+'#0',0]])
    add.run(p,k,1,now,day,r);
  return db;
}
test('verified daily players, completions, private picks and KST rollover',()=>{
  const db=setup();
  const read=(u,at=now)=>participation(db,range,u,'ko',at);
  const d=read(null).days.at(-1);
  assert.deepEqual([d.players,d.completed,d.closed],[30,29,false]);
  assert(d.markets.every(m=>m.mine===null&&m.right===null&&m.answer===null));
  assert.equal(read(user(0)).days.at(-1).markets[0].mine,2);
  assert.equal(read(user(29)).days.at(-1).markets[0].mine,1);
  assert.equal(read('demo').days.at(-1).markets[0].mine,null);
  const next=read(null,closed);
  assert.equal(next.days.length,30);
  assert.equal(next.days.at(-1).players,null);
  const m=next.days.at(-2).markets;
  assert.deepEqual(m.map(v=>v.right),[19,19,null,15,19]);
  assert.deepEqual(m.map(v=>v.answer),[2,null,2,2,1]);
  assert.equal(m[2].players,29);
  assert.equal(m[0].title,'질문');
  assert(!JSON.stringify(next).includes('privy:'));
  assert(!allowedInput({action:'participation',user:user(1)}));
  assert.throws(()=>participation(db,range,null,'bogus',now));
  assert(read(null,closed+29*86400000).days.every(d=>!d.markets.length));
  db.close();
});
test('a new day does not obscure closed questions, tied splits and anonymous fallback',()=>{
  const db=setup();
  const before=participation(db,range,null,'en',closed-61000);
  assert.equal(before.days.at(-1).markets[0].right,null);
  const after=participation(db,range,null,'ja',closed-60000);
  assert.equal(after.days.at(-1).markets[0].right,19);
  assert.equal(after.days.at(-1).markets[0].title,'Question');
  assert.equal(after.days.at(-1).markets[3].right,15);
  db.close();
});
