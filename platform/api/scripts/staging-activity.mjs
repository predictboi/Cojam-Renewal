// Run against session-local PostgreSQL tables on staging only. The connection
// cannot see application schemas. All observations are fixtures. No RPC or keys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDb, sql } from '../src/db/index.ts';
import { createFlash } from '../src/flash.ts';
import { createExtra } from '../src/extra.ts';
import { balance } from '../src/activityLedger.ts';

const {RENDER, RENDER_GIT_BRANCH, COJAM_ROLE, DATABASE_URL} = process.env;
if(RENDER) assert(RENDER==='true'&&RENDER_GIT_BRANCH==='staging'&&COJAM_ROLE==='settlement');
else {
  const u=new URL(DATABASE_URL);
  assert(u.hostname==='localhost'&&!u.password&&u.searchParams.get('host')?.startsWith('/'));
}
const isolated = new URL(DATABASE_URL);
isolated.searchParams.set("options","-csearch_path=pg_temp");
const db=createDb(isolated.href,{max:1});
try {
  await db.connection().execute(async cx=>{
    // Run the DDL as temporary tables. The single-connection pool retains
    // them for the transaction tests. A reconnect fails closed (see options).
    await sql.raw('SET search_path TO pg_temp').execute(cx);
    await sql.raw(`
      CREATE TEMP TABLE users(wallet text primary key);
      CREATE TEMP TABLE user_days(wallet text,day_id bigint,completed boolean);
      CREATE TEMP TABLE markets(day_id bigint, status text,content jsonb);
      CREATE TEMP TABLE mission_claims(wallet text,bonus integer)`).execute(cx);
    for(const script of ['0907_activity','0908_extra','0909_flash']){
      const ddl=readFileSync(new URL('../src/db/migrations/'+script+'.sql',import.meta.url),'utf8');
      await sql.raw(ddl.replaceAll('CREATE TABLE ','CREATE TEMP TABLE ')).execute(cx);
    }
  });
  const wallet='0x'+'b'.repeat(40),H=3600000,day=Date.parse('2027-01-02T00:00:00Z');
  await sql`INSERT INTO users VALUES(${wallet})`.execute(db);
  await sql`INSERT INTO user_days VALUES (${wallet},${Math.floor(day/86400000)},true)`.execute(db);
  await sql`INSERT INTO mission_claims VALUES (${wallet},25)`.execute(db);
  let now=day;
  const text=Object.fromEntries(['ko','ja','vi','en'].map(lang=>[lang,{title:'Fixture '+lang,rule:'Win',settle:'Later',left:'No',right:'Yes'}]));
  const sourceUrl='https://example.org/final';
  const extra=createExtra(db,{now:()=>now,pool:async()=>[{text,sourceUrl,source:'Fixture',category:'sports',symbol:'EPL',threshold:0,t:day+2*H,at:day+3*H}],
    observe:async()=>({value:1,sources:[{url:sourceUrl,sha256:'a'.repeat(64)}]})});
  const feed={quote:async()=>({price:'100',at:now,source:'fixture'}),sampleAtOrAfter:(_,at)=>({price:'101',at,source:'fixture'}),
    hold(){},demand(){},stop(){},glance:async()=>{},latest:()=>null,series:()=>[],status:()=>({open:true,reason:null})};
  const flash=createFlash(db,{feed,clock:()=>now});
  await extra.sweep();
  const x={action:'pick',id:'x'+day,side:2,expectedReward:15};
  const f={action:'flashStart',picks:[{asset:'btc',direction:'UP'}],stake:25,requestId:'57ef0d94-72f3-4a59-8044-4982a8ac1883'};
  for(let i=0;i<2;i++){await extra.handle(wallet,x);await flash.handle(wallet,f)}
  assert.equal(await balance(db,wallet),0);
  now+=60001;await flash.sweep();await flash.sweep();
  assert.equal(await balance(db,wallet),50);
  now=day+3*H;await extra.sweep();await extra.sweep();
  assert.equal(await balance(db,wallet),65);
  assert.equal((await sql`SELECT count(*) AS n FROM activity_ledger`.execute(db)).rows[0].n,3);
  flash.close();
  console.log('COJAM_ACTIVITY verified 25 -25 +50 +15 =65 duplicate=0');
}finally{await db.destroy()}
