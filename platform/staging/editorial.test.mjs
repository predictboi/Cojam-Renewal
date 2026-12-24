import test from 'node:test';
import {resultBriefing} from './briefing.mjs';
import {snapshot} from './world.mjs';
import assert from 'node:assert/strict';
import {languages,languagePack} from '../shared/src/languagePack.ts';
import {draftTopics,whiteHouseWindow,H,iso} from './topics.mjs';
import {completeQuestion,readCopy} from './editorial.mjs';
import {database,refill,publish} from './extra-engine.mjs';

const t=Date.UTC(2026,11,25);
const copy=key=>Object.fromEntries(languages.map(lang=>[lang,languagePack[lang][key]]));
function checkPrompt(prompt,schema){
  for(const lang of languages){
    assert.ok(prompt.includes(languagePack[lang].terms));
    assert.ok(schema.required.includes(lang));
  }
}

test('the shorter White House window has all four labels and the correct confirmation time',()=>{
  const m=whiteHouseWindow(t);
  assert.ok(completeQuestion(m));
  assert.equal(m.until,t+8*H);
  assert.equal(m.at,t+9*H);
  assert.deepEqual([m.text.vi.left,m.text.vi.right],['Không','Có']);
  for(const lang of languages)assert.match(m.text[lang].settle,/18:00 KST/);
  assert.match(m.text.vi.title,/25\/12/);
});

test('daily editor supplies four neutral labels without rewriting any question',async()=>{
  const decks=['markets','sports','culture','politics','world'].map(category=>[{...whiteHouseWindow(t),category}]);
  const original=structuredClone(decks);
  const {markets}=await draftTopics(decks,async(stage,slots,prompt,schema)=>{
    assert.equal(stage,'draft');
    checkPrompt(prompt,schema.properties.q0);
    const result=Object.fromEntries(slots.map(({slot})=>[slot,{index:0,...copy('heading')}]));
    result.q1.vi='English only';
    return {result};
  });
  assert.deepEqual(markets[0].focus,copy('heading'));
  assert.equal(markets[1].focus,undefined);
  assert.deepEqual(markets.map(m=>m.text),original.map(([m])=>m.text));
  assert.deepEqual(decks,original);
  delete decks[0][0].text.ko.rule;
  await assert.rejects(draftTopics(decks,async()=>({result:{q0:{index:0}}})),/incomplete_localization/);
});

test('opinion copy rejects missing translations, invented numbers, unsafe and overlong text',()=>{
  const sample=copy('opinion');
  assert.deepEqual(readCopy(sample,'opinion'),sample);
  for(const part of [{vi:'The price could drop.'},{ko:'もう決まった。'},{ja:'確実に上昇します。'},
    {vi:'Chắc chắn giá sẽ tăng.'},{en:'It might rise 90%.'},{en:'Check https://example.org'},{ko:'가'.repeat(121)},{ja:''}]){
    assert.equal(readCopy({...sample,...part},'opinion'),null);
  }
});

test('a bad translation hides the optional opinion without blocking a valid hourly question or retrying the model',async()=>{
  const db=database(':memory:');
  const now=t-2*H;
  const rounds=[{id:'world-2026-12-24',openedAt:iso(now-H),markets:[whiteHouseWindow(t-24*H)]}];
  let calls=0;
  const ask=async(stage,input,prompt,schema)=>{
    calls++;
    assert.equal(stage,'extra');
    checkPrompt(prompt,schema.properties.choices.items);
    return {model:'fixture',result:{choices:[
      {id:input.daily[0].id,side:'no',...copy('opinion')},
      {id:input.candidates[0].id,side:'no',...copy('opinion'),vi:'An English sentence.'}
    ]}};
  };
  const pool=async()=>[whiteHouseWindow(t)];
  await refill(db,rounds,now,pool,ask);
  await refill(db,rounds,now,pool,ask);
  assert.equal(calls,1);
  assert.equal(JSON.parse(db.prepare('SELECT body FROM opinions').get().body).vi,languagePack.vi.opinion);
  assert.ok(publish(db,rounds,now));
  assert.equal(JSON.parse(db.prepare('SELECT opinion FROM questions').get().opinion),null);
  db.close();
});

test('briefing is shown only for a confirmed, matching outcome and uses local decimal separators',()=>{
  const m={...whiteHouseWindow(t),symbol:'ecb',source:'ECB',threshold:1.23,level:'1.2300',c:'USD'};
  const state={round:{markets:[m]},status:'closed',cutoff:t,marketChecks:[{status:'verified'}],final:[{value:1.23}],outcomes:[1]};
  assert.equal(snapshot(state,t).markets[0].briefing,undefined);
  state.marketChecks[0].status='confirmed';
  const copy=snapshot(state,t).markets[0].briefing;
  assert.match(copy.vi,/1,23 USD.*bằng.*1,2300 USD.*Không/);
  assert.match(copy.ja,/同じ.*いいえ/);
  assert.match(copy.en,/equal to.*No/);
  assert.match(copy.ko,/같아.*아니요/);
  assert.equal(resultBriefing(m,state.final[0],2),undefined);
  for(const lang of languages)assert.ok(resultBriefing(whiteHouseWindow(t),{value:3},2)[lang].includes('3'));
});
