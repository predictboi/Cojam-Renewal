import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sql } from '../db/index.ts';
import { ApiError } from '../server/errors.ts';
import type { RouteKit } from '../server/app.ts';
import { requirePlayer } from './common.ts';
import { currentDayId } from '../../../shared/src/time.ts';
import { missionState, type VisitKind } from '../../../shared/src/missions.ts';

export function registerMissionRoutes(app: FastifyInstance, kit: RouteKit) {
  const {db,now}=kit.deps;
  async function player(req: FastifyRequest) {
    const {user,wallet}=await requirePlayer(kit,req);
    if(user.registration!=='registered') throw new ApiError('NOT_REGISTERED');
    if(user.frozen && req.method!=='GET') throw new ApiError('FROZEN');
    return wallet.toLowerCase();
  }
  async function state(wallet:string, day:number) {
    const [history,visits,claims]=await Promise.all([
      db.selectFrom('user_days').select(['day_id as dayId','completed','hits'])
        .where('wallet','=',wallet).where('completed','=',true).where('day_id','<=',day).orderBy('day_id','desc').execute(),
      sql<{kind:VisitKind}>`SELECT kind FROM mission_visits WHERE wallet=${wallet} AND day_id=${day}`.execute(db),
      sql<{mission_key:string;bonus:number}>`SELECT mission_key,bonus FROM mission_claims WHERE wallet=${wallet}`.execute(db),
    ]);
    return missionState(day,history,visits.rows.map(r=>r.kind),Object.fromEntries(claims.rows.map(r=>[r.mission_key,r.bonus])));
  }
  app.get('/v1/missions',async req => state(await player(req),currentDayId(now())));
  app.post('/v1/missions/visit',async req => {
    const wallet=await player(req), day=currentDayId(now());
    const {kind}=z.object({kind:z.enum(['briefing','results'])}).strict().parse(req.body);
    await sql`INSERT INTO mission_visits (wallet,day_id,kind) VALUES (${wallet},${day},${kind})
      ON CONFLICT DO NOTHING`.execute(db);
    return {day,kind};
  });
  app.post('/v1/missions/claim',async req => {
    const wallet=await player(req), day=currentDayId(now());
    const {key}=z.object({key:z.string().max(64)}).strict().parse(req.body);
    const prior=await state(wallet,day);
    const mission=prior.tasks.find(task=>task.key===key);
    if(!mission || mission.progress<mission.goal) throw new ApiError('BAD_REQUEST','Mission not complete or expired');
    if(mission.claimed) return prior;
    // Concurrent requests and retries all return the same balance after the winning insert.
    await sql`INSERT INTO mission_claims (wallet,mission_key,bonus) VALUES (${wallet},${key},${mission.reward})
      ON CONFLICT DO NOTHING`.execute(db);
    return state(wallet,day);
  });
}
