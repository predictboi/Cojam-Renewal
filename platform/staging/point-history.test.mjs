import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {allowedInput} from './request-policy.mjs';

test('point history visits 1,000 credits once in timestamp and ID order, even during new awards',t=>{
  const db=database(':memory:');
  t.after(()=>db.close());
  const page=before=>interact(db,[],'a',{action:'pointHistory',before});
  assert.deepEqual(page(),{entries:[],next:null});
  const add=db.prepare('INSERT INTO credits(player,id,amount,at) VALUES(?,?,?,?)');
  const ids=Array.from({length:1000},(_,i)=>'x'+String(i).padStart(4,'0'));
  ids.forEach((id,i)=>add.run('a',id,i%2?10:-5,5000-Math.floor(i/17)));
  add.run('b','other',100,5000);
  add.run('b',ids[9],100,100);
  const seen=[];
  let cursor;
  for(let i=0;i<100;i++){
    const {entries,next}=page(cursor);
    assert.equal(entries.length,10);
    seen.push(...entries.map(e=>e.id));
    assert.equal(next,i<99?entries.at(-1).id:null);
    if(!i)add.run('a','new',5,6000);
    cursor=next;
  }
  assert.deepEqual(seen,ids);
  assert.equal(page().entries[0].id,'new');
  assert.equal(page(ids[998]).entries.length,1);
  assert.deepEqual(page(ids[999]),{entries:[],next:null});
  for(const invalid of ['other',null,{},0,'','x'.repeat(513)])
    assert.throws(()=>page(invalid),{code:400});
  assert.ok(allowedInput({action:'pointHistory',before:ids[0]}));
  assert.ok(!allowedInput({action:'pointHistory',player:'b'}));
});
