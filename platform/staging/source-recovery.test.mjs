import test from 'node:test';
import assert from 'node:assert/strict';
import {actionsFeed,observeActions,recentActions} from './presidential.mjs';
import {H,D,reader} from './topics.mjs';
import {compareRewards,verifyRound} from './reward-audit.mjs';
import {database,settle} from './extra-engine.mjs';
import {roundRewards} from '../shared/src/rewardPolicy.ts';
import {matchesRecovery} from './archived-round.mjs';
const t=Date.UTC(2026,11,26),now=t+2*D;
const urls='https://www.whitehouse.gov/';
const m={sourceUrl:actionsFeed,at:t+26*H,t,threshold:0,level:'0',symbol:'whitehouse'};
const action=i=>actionsFeed.replace('feed/','2026/12/action-'+i+'/');
const at=i=>new Date(t-i*H).toISOString();
function material(end=t+D){
  const dates=Array.from({length:10},(_,i)=>i+1);
  const update=new Date(end).toISOString();
  return {
    [actionsFeed]:dates.map(i=>'<item><pubDate>'+at(i)+'</pubDate><link>'+action(i)+'</link></item>').join(''),
    [urls+'presidential-actions/']:dates.map(i=>'<h2 class="wp-block-post-title"><a href="'+action(i)+'">Post</a></h2><time datetime="'+at(i)+'">').join(''),
    [urls+'sitemap_index.xml']:'<sitemapindex><sitemap><loc>'+urls+'post-sitemap.xml</loc><lastmod>'+update+'</lastmod></sitemap></sitemapindex>',
    [urls+'post-sitemap.xml']:'<urlset>'+dates.map(i=>'<url><loc>'+action(i)+'</loc><lastmod>'+at(i)+'</lastmod></url>').join('')+
      '<url><loc>'+urls+'releases/news/</loc><lastmod>'+update+'</lastmod></url></urlset>'
  };
}
const check=(data,proof=[actionsFeed])=>observeActions(m,now,reader(async url=>data[url]),proof);
test('dormant feed excluded, negative requires a full matching archive and a post index covering the cutoff',async()=>{
  const docs=material(),proof=[actionsFeed];
  await assert.rejects(recentActions(reader(async url=>docs[url]),now),/stale_actions/);
  assert.equal((await check(docs,proof)).value,0);
  assert.equal(proof.length,4);
  await assert.rejects(check(material(t+D-1)),/unconfirmed_empty/);
  for(const key of [urls+'presidential-actions/',urls+'post-sitemap.xml']){
    const changed={...docs,[key]:docs[key].replace('action-2/','different/')};
    await assert.rejects(check(changed),/unconfirmed_empty/);
  }
  await assert.rejects(check({...docs,[urls+'post-sitemap.xml']:docs[urls+'post-sitemap.xml'].replace('</urlset>','')}),/unconfirmed_empty/);
  const positive={...docs,[actionsFeed]:docs[actionsFeed].replace(at(1),at(0))};
  assert.equal((await check(positive)).value,1);
});
test('a sealed gap rejects uncorroborated zeros, wrong dates, URL substitution and missing source hashes',()=>{
  const s={id:'world-2026-12-25',round:{markets:[null,null,m]}};
  const f={value:0,at:at(-48),detail:{links:[],through:at(-25),corroboration:'actions-archive-and-post-index'},
    sources:Object.keys(material()).map(url=>({url,sha256:'a'.repeat(64)}))};
  assert(matchesRecovery(s,2,f));
  for(const changed of [{detail:{links:[]}},{at:at(0)},{sources:f.sources.slice(1)},{sources:[...f.sources.slice(0,3),{}]}]){
    assert(!matchesRecovery(s,2,{...f,...changed}));
  }
});
test('per-player checks detect switched, missing, duplicate, premature and incorrect awards without writing',()=>{
  const p={player:'a',id:'hit/test',amount:40};
  const bad=compareRewards([p,{...p,player:'b'}],[{...p,amount:50},p,{...p,player:'c'}]);
  assert.deepEqual(bad,{expected:2,paid:3,duplicates:1,wrong:1,unexpected:1,missing:1});
  for(const id of ['world-2026-12-20','world-2026-12-26']){
    const db=database(':memory:'),policy=roundRewards(id),day=id.slice(6);
    const r={id,openedAt:at(2),closesAt:at(0),markets:Array.from({length:5},(_,i)=>({outcome:i===2?undefined:1}))};
    for(let i=0;i<5;i++){
      db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)').run('a',id+'#'+i,1,t-H,day);
      if(i!==2)db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('a','hit/'+id+'#'+i,policy.hitPoints,t);
    }
    db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('a','complete/'+day,policy.completionPoints,t);
    assert.equal(verifyRound(db,r).expected,5);
    db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run('a','hit/'+id+'#2',policy.hitPoints,t);
    assert.equal(verifyRound(db,r).unexpected,1);
    r.markets[2].outcome=1;
    assert.deepEqual(verifyRound(db,r),{round:id,confirmed:5,expected:6,paid:6,missing:0,wrong:0,duplicates:0,unexpected:0});
    db.close();
  }
});
test('a stalled extra source cannot block settlement of a later question',async()=>{
  const db=database(':memory:');
  for(const id of ['x1','x2']){
    db.prepare('INSERT INTO questions(id,event,published,closes,due,market) VALUES(?,?,?,?,?,?)').run(id,id,t-2000,t-1000,t,JSON.stringify({id,threshold:0}));
    db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)').run('a',id,2,t-1500,'2026-12-26',10);
  }
  const slow=Promise.withResolvers();
  const read=async m=>{if(m.id==='x1')await slow.promise;return {value:1,sources:[{url:'test'}]}};
  const job=settle(db,t,read);
  await new Promise(res=>setImmediate(res));
  assert.deepEqual(db.prepare('SELECT id FROM credits').all().map(r=>r.id),['x2']);
  slow.resolve();await job;await settle(db,t+1,read);
  assert.equal(db.prepare('SELECT count(*) n FROM credits').get().n,2);
  db.close();
});
