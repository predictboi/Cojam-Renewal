import {beforeAll,afterAll,test,expect} from 'vitest';
import {auth,buildTestApp,registeredUser,type TestKit} from './helpers.ts';
import {balance,post} from '../../src/activityLedger.ts';
import {sql} from '../../src/db/index.ts';

let kit:TestKit;
beforeAll(async()=>{kit=await buildTestApp({env:{ACTIVITY_ENABLED:'1'}})});
afterAll(async()=>kit?.close());
test('only the authenticated wallet can spend its nonconvertible rewards',async()=>{
  const u=await registeredUser(kit,'ledgerA'),v=await registeredUser(kit,'ledgerB');
  const request=(payload:Record<string,unknown>,headers:Record<string,string>=auth(u))=>
    kit.app.inject({method:'POST',url:'/v1/activity',headers,payload});
  expect((await request({action:'balance'},{})).statusCode).toBe(401);
  expect((await request({action:'balance',wallet:v.wallet})).statusCode).toBe(400);
  expect((await request({action:'feed',token:'demo'})).statusCode).toBe(400);
  expect((await request({action:'flashStart',requestId:crypto.randomUUID(),stake:25,picks:[{asset:'btc',direction:'UP'}]})).statusCode).toBe(403);
  await sql`INSERT INTO mission_claims VALUES (${u.wallet},'sample',25,now())`.execute(kit.db);
  const initial=await request({action:'balance'});
  expect(initial.statusCode).toBe(200);
  expect(initial.json()).toMatchObject({points:25,eligible:false});
  expect(initial.headers['cache-control']).toContain('no-store');
  expect((await request({action:'balance'},auth(v))).json().points).toBe(0);
  const debits=await Promise.allSettled(['a','b'].map(id=>post(kit.db,u.wallet,'flash/'+id,-20)));
  expect(debits.filter(d=>d.status==='fulfilled')).toHaveLength(1);
  expect(await balance(kit.db,u.wallet)).toBe(5);
  await Promise.all([1,2].map(()=>post(kit.db,u.wallet,'extra/1',15)));
  expect(await balance(kit.db,u.wallet)).toBe(20);
  await expect(post(kit.db,u.wallet,'extra/1',20)).rejects.toMatchObject({code:'CONFLICT'});
  expect((await request({action:'feed'})).json()).toMatchObject({points:20,items:[]});
  expect((await request({action:'flashRanks',period:'day'})).json()).toEqual([]);
  expect((await request({action:'history'})).json()).toEqual([]);
  expect(await kit.db.selectFrom('points_ledger').selectAll().execute()).toHaveLength(0);
  const held=await registeredUser(kit,'ledgerHeld',{frozen:true});
  expect((await request({action:'notice',enabled:true},auth(held))).json().error.code).toBe('FROZEN');
  await sql`INSERT INTO app_state(key,value) VALUES('app.maintenance','{"on":true}')
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`.execute(kit.db);
  expect((await request({action:'notice',enabled:true})).statusCode).toBe(403);
});
