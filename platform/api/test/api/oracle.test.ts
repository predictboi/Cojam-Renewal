import { afterAll, beforeAll, expect, test } from "vitest";
import { currentDayId } from "../../../shared/src/time.ts";
import { auth, buildTestApp, registeredUser, seedDay, type TestKit, type TestUser } from "./helpers.ts";

let kit: TestKit;
let player: TestUser;
let stranger: TestUser;
let market: number;
let url: string;
const queue = "/admin/v1/oracle/appeals";
const payload = { reason: "source", detail: "The KST close differs from the UTC close." };
beforeAll(async () => {
  kit = await buildTestApp();
  const day = currentDayId(kit.clock.now)-1;
  await seedDay(kit.db,day);
  market = day * 5;
  url = "/v1/oracle/" + market;
  player = await registeredUser(kit,"orplayer");
  stranger = await registeredUser(kit,"orother");
  await kit.db.insertInto("predictions").values([market,market+1].map(id=>({
    wallet:player.wallet,market_id:id,day_id:day,choice:2,tx_hash:"0xab"+id,block:1,
  }))).execute();
  await kit.db.updateTable("markets").set({status:"resolved",outcome:1,resolved_at:new Date()}).where("market_id","=",market).execute();
  await kit.db.insertInto("resolutions").values([
    {market_id:market,run:"1",outcome:"A",reasoning:"matching"},
    {market_id:market,run:"2",outcome:"B",reasoning:"dissent"},
    {market_id:market+1,run:"2",outcome:"A",reasoning:"early"},
  ]).execute();
});
afterAll(async () => kit.close());

test("the signed-in participant sees only the decided outcome's evidence", async () => {
  const get = (path:string, user:TestUser)=>kit.app.inject({method:"GET",url:path,headers:auth(user)});
  expect((await get(url,stranger)).statusCode).toBe(404);
  expect((await get(url,player)).json()).toMatchObject({outcome:1,choice:2,summary:"matching"});
  expect((await get("/v1/oracle/"+(market+1),player)).json()).toMatchObject({outcome:null,summary:null});
});

test("only participants in a decided market may appeal, with a valid explanation", async () => {
  const post = (path:string, user:TestUser, body:object)=>kit.app.inject({method:"POST",url:path+"/appeals",headers:auth(user),payload:body});
  expect((await post(url,stranger,payload)).statusCode).toBe(409);
  expect((await post("/v1/oracle/"+(market+1),player,payload)).statusCode).toBe(409);
  expect((await post(url,player,{...payload,detail:"  short  "})).statusCode).toBe(400);
  expect((await post(url,player,{...payload,wallet:stranger.wallet})).statusCode).toBe(400);
});

test("duplicate requests share one ticket and only an operator may close it with a reply", async () => {
  const submit = ()=>kit.app.inject({method:"POST",url:url+"/appeals",headers:auth(player),payload});
  const [a,b] = await Promise.all([submit(),submit()]);
  expect(a.statusCode).toBe(200);
  expect(a.json()).toEqual(b.json());
  const op = kit.addUser("op","ops@gmail.com");
  await kit.db.insertInto("admin_users").values({privy_user_id:"email:ops@gmail.com",email:"ops@gmail.com",role:"operator",added_by:"test"}).execute();
  const list = await kit.app.inject({method:"GET",url:queue,headers:auth(op)});
  expect(list.json()).toEqual([a.json()]);
  const update = (user:TestUser, body:object)=>kit.app.inject({method:"PATCH",url:queue+"/"+a.json().id,headers:auth(user),payload:body});
  expect((await update(player,{status:"reviewing"})).statusCode).toBe(403);
  expect((await update(op,{status:"reviewing"})).json().status).toBe("reviewing");
  expect((await update(op,{status:"closed"})).statusCode).toBe(400);
  const reply = "Checked the original close.";
  expect((await update(op,{status:"closed",reply})).statusCode).toBe(200);
  expect((await update(op,{status:"reviewing"})).statusCode).toBe(409);
  const report = await kit.app.inject({method:"GET",url,headers:auth(player)});
  expect(report.json()).toMatchObject({outcome:1,appeal:{status:"closed",reply}});
});

test("market details hide early runs and follow the same final answer as the oracle", async () => {
  const read = async (id:number) => (await kit.app.inject({url:"/v1/markets/"+id,headers:auth(player)})).json();
  await kit.db.insertInto("user_days").values({ wallet:player.wallet,day_id:market/5,answered:2,settled_mask:1 }).execute();
  const history = async () => (await kit.app.inject({url:"/v1/results",headers:auth(player)})).json();
  const dissent = await kit.db.selectFrom("resolutions").select("id").where("market_id","=",market)
    .where("run","=","2").executeTakeFirstOrThrow();
  await kit.db.insertInto("evidence").values({resolution_id:dissent.id,url:"https://example.org/",quote:"dissenting excerpt"}).execute();
  expect(await read(market+1)).toMatchObject({outcome:null, resolutionSummary:null, evidence:[]});
  expect(await read(market)).toMatchObject({outcome:1, resolutionSummary:"matching", evidence:[]});
  const original = await history();
  expect(original.days[0].rows[0].evidenceUrl).not.toBe("https://example.org/");
  expect(original.summary.allTime.hits).toBe(0);
  await kit.db.updateTable("markets").set({status:"corrected", corrected_outcome:2}).where("market_id","=",market).execute();
  try {
    const corrected = await history();
    expect(corrected.summary.allTime.hits).toBe(1);
    expect(corrected.days[0].rows[0]).toMatchObject({correctedOutcome:2,hitPoints:0,evidenceUrl:"https://example.org/"});
    expect(corrected.summary.allTime.points).toBe(original.summary.allTime.points);
    expect(await read(market)).toMatchObject({outcome:1,correctedOutcome:2,resolutionSummary:"dissent",evidence:[{quote:"dissenting excerpt"}]});
  } finally {
    await kit.db.updateTable("markets").set({status:"resolved",corrected_outcome:null}).where("market_id","=",market).execute();
  }
});
