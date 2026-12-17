import { afterAll, beforeAll, expect, test } from "vitest";
import { weekOf, currentDayId } from "../../../shared/src/time.ts";
import { buildTestApp, registeredUser, auth, type TestKit, type TestUser } from "./helpers.ts";

let k: TestKit;
beforeAll(async () => { k = await buildTestApp(); });
afterAll(async () => k.close());
const read = async (u: TestUser) => (await k.app.inject({ method: 'GET', url: '/v1/friends', headers: auth(u) })).json();
const post = async (u: TestUser, action: string, code?: string) =>
  (await k.app.inject({ method: 'POST', url: '/v1/friends', headers: auth(u), payload: { action, code } })).json();

test("private opt-in standings, withdrawal and expiry", async () => {
  const a = await registeredUser(k, 'friend-a');
  const b = await registeredUser(k, 'friend-b');
  const outsider = await registeredUser(k, 'friend-c');
  const { code } = await post(a, 'create');
  expect(code).toMatch(/^[0-9A-F]{10}$/);
  expect(await read(b)).toMatchObject({ code: null, members: [] });
  expect((await post(a, 'join', code)).error.code).toBe('INVITE_ALREADY_LINKED');
  const day = currentDayId(k.clock.now);
  await k.db.insertInto('week_totals').values({ week_id: weekOf(day), wallet: a.wallet, points: 150 }).execute();
  await k.db.insertInto('user_days').values({ day_id: day, wallet: a.wallet, completed: true, hits: 1 }).execute();
  const standings = await post(b, 'join', code.toLowerCase());
  expect(standings.members).toEqual([
    { me: false, slot: 1, points: 150, hits: 1, days: 1 },
    { me: true, slot: 2, points: 0, hits: 0, days: 0 },
  ]);
  expect(await read(outsider)).toMatchObject({ code: null, members: [] });
  await post(a, 'leave');
  expect((await read(b)).members).toHaveLength(1);
  k.clock.now += 7 * 86400000;
  expect(await read(b)).toMatchObject({ code: null, members: [] });
  expect((await post(outsider, 'join', code)).error.code).toBe('INVITE_UNKNOWN');
});

test("concurrent actions cannot put a player in two leagues", async () => {
  const u = await registeredUser(k, 'friend-d');
  const responses = await Promise.all([post(u, 'create'), post(u, 'create')]);
  expect(responses.filter(r => r.code)).toHaveLength(1);
  expect(responses.filter(r => r.error?.code === 'INVITE_ALREADY_LINKED')).toHaveLength(1);
});
