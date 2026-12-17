import { expect, test } from "vitest";
import { auth, buildTestApp, registeredUser, type TestUser } from "./helpers.ts";

// The worker submits setReferrers as an atomic batch. A mutual invitation would fail the
// transaction for every participant, so only one link may survive concurrent acceptance.
test("opposite invitation requests commit one link, one slot and one worker request per pair", async () => {
  const k = await buildTestApp();
  try {
    const code = async (user: TestUser) =>
      (await k.app.inject({ method: "GET", url: "/v1/invite", headers: auth(user) })).json().code as string;
    const redeem = async (user: TestUser, code: string) =>
      (await k.app.inject({ method: "POST", url: "/v1/invite/redeem", headers: auth(user), payload: { code } })).json();
    for (let i = 0; i < 5; i++) {
      const a = await registeredUser(k, "cohortA" + i);
      const b = await registeredUser(k, "cohortB" + i);
      const [codeA, codeB] = await Promise.all([code(a), code(b)]);
      const pair = await Promise.all([redeem(a, codeB), redeem(b, codeA)]);
      expect(pair.filter(r => r.status === "linked")).toHaveLength(1);
      expect(pair.filter(r => r.error?.code === "INVITE_LIMIT")).toHaveLength(1);
    }
    const links = await k.db.selectFrom("referrals").select("invitee").execute();
    const slots = await k.db.selectFrom("invites").select("links_today").execute();
    const jobs = await k.db.selectFrom("registration_requests").where("kind", "=", "set_referrer").select("wallet").execute();
    expect(links).toHaveLength(5);
    expect(slots.reduce((sum, row) => sum + row.links_today, 0)).toBe(5);
    expect(jobs.map(r => r.wallet).sort()).toEqual(links.map(r => r.invitee).sort());
  } finally {
    await k.close();
  }
});
