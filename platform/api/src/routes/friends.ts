import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { currentDayId, weekFirstDay, weekOf } from "../../../shared/src/time.ts";
import { sql, type Db } from "../db/index.ts";
import type { RouteKit } from "../server/app.ts";
import { ApiError } from "../server/errors.ts";
import { takeSlots, LimitHit, utcHour } from "../server/limits.ts";
import { requirePlayer } from "./common.ts";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }),
  z.object({ action: z.literal("join"), code: z.string().trim().toUpperCase().regex(/^[A-F0-9]{10}$/) }),
  z.object({ action: z.literal("leave") }),
]);

interface Member {
  code: string;
  slot: number;
  me: boolean;
  points: number;
  hits: number;
  days: number;
}

// The caller can see only their own current group. Never accept a wallet or a week from the client.
async function standings(db: Db, wallet: string, weekId: number) {
  const start = weekFirstDay(weekId);
  const { rows } = await sql<Member>`
    SELECT c.code, c.slot, c.wallet = ${wallet} AS me, COALESCE(w.points, 0)::int AS points,
           COALESCE(sum(d.hits), 0)::int AS hits, count(*) FILTER (WHERE d.completed)::int AS days
    FROM friend_challenges AS mine
    JOIN friend_challenges AS c USING (week_id, code)
    JOIN users AS u ON u.wallet = c.wallet AND NOT u.frozen
    LEFT JOIN week_totals AS w ON w.wallet = c.wallet AND w.week_id = c.week_id
    LEFT JOIN user_days AS d ON d.wallet = c.wallet AND d.day_id >= ${start} AND d.day_id < ${start + 7}
    WHERE mine.wallet = ${wallet} AND mine.week_id = ${weekId}
    GROUP BY c.week_id, c.wallet, w.points
    ORDER BY points DESC, c.slot ASC`.execute(db);
  return { weekId, code: rows[0]?.code ?? null, members: rows.map(({ code, ...member }) => member) };
}

export function registerFriendRoutes(app: FastifyInstance, kit: RouteKit) {
  const { db, now } = kit.deps;
  app.get("/v1/friends", async (req, reply) => {
    reply.header("cache-control", "private, no-store");
    const { user, wallet } = await requirePlayer(kit, req);
    if (user.frozen) throw new ApiError("FROZEN");
    return standings(db, wallet, weekOf(currentDayId(now())));
  });

  app.post("/v1/friends", async (req) => {
    const { user, wallet } = await requirePlayer(kit, req);
    const action = actionSchema.parse(req.body);
    const week = weekOf(currentDayId(now()));
    if (action.action === "leave") {
      // Leaving (including withdrawing sharing consent) is always possible.
      await sql`DELETE FROM friend_challenges WHERE wallet = ${wallet} AND week_id = ${week}`.execute(db);
      return { weekId: week, code: null, members: [] };
    }
    if (user.frozen) throw new ApiError("FROZEN");
    if (user.registration !== "registered") throw new ApiError("NOT_REGISTERED");
    try {
      await takeSlots(db, [{ key: "challenge:" + wallet, bucket: utcHour(now()), limit: 30, code: "RATE_LIMITED_USER" }]);
    } catch (e) {
      if (e instanceof LimitHit) throw new ApiError("RATE_LIMITED_USER");
      throw e;
    }

    const code = action.action === "create" ? randomBytes(5).toString("hex").toUpperCase() : action.code;
    await db.transaction().execute(async (trx) => {
      // Serialize admissions per code, including concurrent requests handled by different workers.
      await sql`SELECT pg_advisory_xact_lock(hashtext(${code}))`.execute(trx);
      const { rows } = await sql<{ slot: number }>`
        SELECT slot FROM friend_challenges WHERE week_id = ${week} AND code = ${code} FOR UPDATE`.execute(trx);
      if (action.action === "join" && !rows.length) throw new ApiError("INVITE_UNKNOWN");
      if (action.action === "create" && rows.length) throw new ApiError("INVITE_LIMIT");
      let slot = 1;
      while (rows.some(r => r.slot === slot)) slot++;
      if (slot > 12) throw new ApiError("INVITE_LIMIT");
      const added = await sql`
        INSERT INTO friend_challenges (wallet, week_id, code, slot)
        VALUES (${wallet}, ${week}, ${code}, ${slot})
        ON CONFLICT (week_id, wallet) DO NOTHING RETURNING slot`.execute(trx);
      if (!added.rows.length) throw new ApiError("INVITE_ALREADY_LINKED");
    });
    return standings(db, wallet, week);
  });
}
