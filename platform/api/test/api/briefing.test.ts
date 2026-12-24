import { expect, test } from 'vitest';
import { currentDayId } from '../../../shared/src/time.ts';
import { auth, buildTestApp, registeredUser, seedDay } from './helpers.ts';

test('AI briefing exposes only matching, verified evidence for the signed-in player', async () => {
  const k = await buildTestApp();
  try {
    const user = await registeredUser(k,'brief1');
    const other = await registeredUser(k,'brief2');
    const day = currentDayId(k.clock.now)-1;
    await seedDay(k.db,day);
    const id = day * 5;
    await k.db.insertInto('predictions').values({ wallet:user.wallet, day_id:day, market_id:id, choice:2, tx_hash:'0x88', block:1 }).execute();
    await k.db.insertInto('user_days').values({ wallet:user.wallet, day_id:day, answered:1 }).execute();
    await k.db.updateTable('markets').set({ status:'resolved', outcome:1, resolved_at:new Date() }).where('market_id','=',id).execute();
    const run = await k.db.insertInto('resolutions').values({ market_id:id, run:'1', outcome:'A', confidence:'0.9500', reasoning:'The match ended 2–1.' }).returning('id').executeTakeFirstOrThrow();
    await k.db.insertInto('evidence').values({ resolution_id:run.id, quote:'2–1', url:'https://example.org/' }).execute();
    const read = async (player:typeof user) => (await k.app.inject({ url:'/v1/briefing',headers:auth(player) })).json().items;
    expect(await read(user)).toEqual([]);
    await k.db.updateTable('evidence').set({ fetched_text_sha256:'verified' }).where('resolution_id','=',run.id).execute();
    expect(await read(user)).toEqual([{ marketId:String(id), answer:'l', summary:'The match ended 2–1.', quote:'2–1', url:'https://example.org/' }]);
    const briefing = { ko:'홈팀이 이겼어요.', en:'The home team won.', ja:'ホームチームが勝ちました。', vi:'Đội chủ nhà thắng.' };
    await k.db.updateTable('resolutions').set({briefing}).where('id','=',run.id).execute();
    expect((await read(user))[0]).toMatchObject({briefing,quote:'2–1',answer:'l'});
    expect(await read(other)).toEqual([]);
    await k.db.updateTable('markets').set({ corrected_outcome:2 }).where('market_id','=',id).execute();
    expect(await read(user)).toEqual([]);
  } finally { await k.close(); }
});
