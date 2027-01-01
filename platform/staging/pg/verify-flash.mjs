// Disposable local PostgreSQL only. Exercise the worker's real transaction adapter.
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {connect,sql} from './client.mjs';
import {session} from './session.mjs';
import {createFlash} from '../flash.mjs';

const url=new URL(process.env.COJAM_TEST_DATABASE_URL);
assert(!process.env.RENDER&&url.hostname==='localhost'&&!url.password&&url.searchParams.get('host')?.startsWith('/'));
const name='flash_drill_'+randomUUID().replaceAll('-','');
const admin=await connect(url.href,'local-flash');
await admin.query('CREATE DATABASE '+name);
url.pathname='/'+name;
const db=await connect(url.href,'local-flash');
let pg;
try{
  await db.query('CREATE SCHEMA cojam_ledger; SET search_path TO cojam_ledger; '+sql('ledger'));
  const now=Date.now(),n=2000;
  await db.query(`INSERT INTO flash_rounds(id,player,asset,batch,ends,body)
    SELECT 'r'||i,'p'||i,'btc','b'||i,$1::bigint,
    json_build_object('id','r'||i,'direction',CASE WHEN i%2=0 THEN 'UP' ELSE 'DOWN' END,
      'initialStake',25,'stake',25,'startPrice',100,'payoutMultiplierBps',20000,'status','OPEN')::text
    FROM generate_series(1,$2::int) i`,[now-2000,n]);
  pg=session(url.href,'api');
  const feed={sampleAtOrAfter:(_,at)=>({price:'101.00',at})};
  const flash=createFlash(pg.ledger,feed,()=>now);
  const start=performance.now();
  await flash.sweep();
  const ms=Math.round(performance.now()-start);
  await flash.sweep();
  const summary=async()=> (await db.query(`SELECT count(*) AS settled,sum(net) AS net,
    (SELECT count(*) FROM credits) AS paid,(SELECT sum(amount) FROM credits) AS points
    FROM flash_rounds WHERE settled IS NOT NULL`)).rows[0];
  const result=await summary();
  assert.deepEqual(result,{settled:n,net:0,paid:n/2,points:n/2*50});
  assert.equal((await db.query(`SELECT count(*) AS wrong FROM flash_rounds r LEFT JOIN credits c
    ON c.player=r.player AND c.id='flash/payout/'||r.id
    WHERE (r.net>0)<>(c.amount IS NOT NULL) OR (r.body::jsonb->>'payout')::int<>coalesce(c.amount,0)`)).rows[0].wrong,0);
  await db.query(`INSERT INTO flash_rounds(id,player,asset,batch,ends,body)
    SELECT 'tie'||i,'p'||i,'btc','tie',$1::bigint,
    json_build_object('id','tie'||i,'direction','UP','initialStake',25,'stake',25,
      'startPrice',101,'payoutMultiplierBps',20000,'status','OPEN')::text
    FROM generate_series(1,2) i`,[now-1000]);
  await db.query("INSERT INTO credits(player,id,amount,at) VALUES('p1','flash/refund/tie1',25,$1)",[now]);
  await assert.rejects(flash.sweep(),/23505/);
  assert.equal((await db.query('SELECT count(*) AS n FROM flash_rounds WHERE settled IS NULL')).rows[0].n,2);
  assert.equal((await summary()).paid,n/2+1);
  await db.query("DELETE FROM credits WHERE id='flash/refund/tie1'");
  await flash.sweep();await flash.sweep();
  assert.deepEqual(await summary(),{settled:n+2,net:0,paid:n/2+2,points:n/2*50+50});
  console.log(JSON.stringify({ms,...result,collisionRollback:true,tieRefunds:2}));
}finally{
  pg?.close();
  await db.end();
  await admin.query('DROP DATABASE '+name+' WITH (FORCE)');
  await admin.end();
}
