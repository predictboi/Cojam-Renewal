import {afterAll,beforeAll,describe,expect,test} from 'vitest';
import {auth,buildTestApp,registeredUser,type TestKit} from './helpers.ts';
import {currentDayId,weekOf} from '../../../shared/src/time.ts';

describe('Mission bonus ledger',()=>{
  let kit:TestKit;
  beforeAll(async()=>{kit=await buildTestApp()});
  afterAll(async()=>kit?.close());
  test('validates visit intent, deduplicates simultaneous claims and isolates accounts',async()=>{
    const u=await registeredUser(kit,'mission1'), v=await registeredUser(kit,'mission2');
    const post=(route:string,payload:Record<string,unknown>)=>kit.app.inject({method:'POST',url:'/v1/missions/'+route,headers:auth(u),payload});
    const day=currentDayId(kit.clock.now), key='results:'+day+':1';
    expect((await post('claim',{key})).statusCode).toBe(400);
    expect((await post('visit',{kind:'unknown'})).statusCode).toBe(400);
    expect((await post('visit',{kind:'results'})).statusCode).toBe(200);
    expect((await post('visit',{kind:'results'})).statusCode).toBe(200);
    expect((await post('claim',{key,reward:500})).statusCode).toBe(400);
    const replies=await Promise.all([post('claim',{key}),post('claim',{key})]);
    expect(replies.map(r=>r.json().balance)).toEqual([10,10]);
    expect((await kit.app.inject({method:'GET',url:'/v1/missions',headers:auth(v)})).json().balance).toBe(0);
    kit.clock.now+=86400000;
    expect((await post('claim',{key})).statusCode).toBe(400);
  });
  test('uses completed ledger days and late hit settlements for bonus eligibility',async()=>{
    const u=await registeredUser(kit,'mission3');
    const monday=weekOf(currentDayId(kit.clock.now))*7-3;
    kit.clock.now=(monday+4)*86400000;
    await kit.db.insertInto('user_days').values([0,1,2].map(n=>({wallet:u.wallet,day_id:monday+n,completed:true,answered:5,hits:n===0?5:4}))).execute();
    const claim=(key:string)=>kit.app.inject({method:'POST',url:'/v1/missions/claim',headers:auth(u),payload:{key}});
    expect((await claim('perfect:'+monday+':1')).json().balance).toBe(100);
    expect((await claim('week:'+monday+':3')).json().balance).toBe(150);
    expect((await claim('week:'+monday+':5')).statusCode).toBe(400);
    expect((await claim('streak:'+monday+':3')).statusCode).toBe(400);
  });
  test('rejects writes on frozen accounts',async()=>{
    const u=await registeredUser(kit,'mission4',{frozen:true});
    expect((await kit.app.inject({method:'POST',url:'/v1/missions/visit',headers:auth(u),payload:{kind:'briefing'}})).statusCode).toBe(403);
  });
});
