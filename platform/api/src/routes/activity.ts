import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RouteKit } from '../server/app.ts';
import { requirePlayer } from './common.ts';
import { maintenanceState } from './public.ts';
import { ApiError } from '../server/errors.ts';
import { takeSlots, utcMinute, LimitHit } from '../server/limits.ts';
import { balance, dailyComplete, revision } from '../activityLedger.ts';
import { createFlash } from '../flash.ts';
import { createExtra } from '../extra.ts';

export function registerActivity(app: FastifyInstance, kit: RouteKit) {
  const {db,config:{env},now}=kit.deps;
  if(!env.ACTIVITY_ENABLED) return;
  const flash=createFlash(db,{clock:now});
  const extra=createExtra(db,{now,publish:false});
  app.addHook('onClose', async()=>flash.close());
  const reads = new Set(['balance','flash','flashRanks','feed','history']);
  app.post('/v1/activity',{bodyLimit:4096},async(req,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {user,wallet,auth}=await requirePlayer(kit,req);
    if(user.registration!=='registered'||!user.wallet) throw new ApiError('NOT_REGISTERED');
    const w=wallet.toLowerCase();
    if(auth.wallet?.toLowerCase()!==w) throw new ApiError('FORBIDDEN');
    const {action}=z.object({action:z.string().max(24)}).parse(req.body);
    const read=reads.has(action);
    if(!read && user.frozen) throw new ApiError('FROZEN');
    if(!read && (env.ACTIVITY_PAUSED || (await maintenanceState(db,env)).on)) throw new ApiError('FORBIDDEN');
    try{
      await takeSlots(db,[{bucket:utcMinute(now()),key:'activity:'+(read?'read:':'write:')+w,
        limit:read?200:40,code:'RATE_LIMITED_USER'}]);
    }catch(e){
      if(e instanceof LimitHit) throw new ApiError('RATE_LIMITED_USER');
      throw e;
    }
    if(action==='balance'){
      z.strictObject({action:z.literal('balance')}).parse(req.body);
      return db.transaction().setIsolationLevel('repeatable read').execute(async tx=>({
        points:await balance(tx,w),revision:await revision(tx,w),eligible:await dailyComplete(tx,w,now()),
      }));
    }
    if(action.startsWith('flash')){
      const data=await flash.handle(w,req.body);
      if(!Array.isArray(data)) data.config.paused=env.ACTIVITY_PAUSED||user.frozen;
      return data;
    }
    const data=await extra.handle(w,req.body);
    if(!Array.isArray(data)&&(user.frozen||env.ACTIVITY_PAUSED)){
      data.extraPolicy.enabled=false;
      data.stats.nextReward=0;
    }
    return data;
  });
}
