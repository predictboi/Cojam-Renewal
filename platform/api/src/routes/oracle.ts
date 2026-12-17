import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, sql } from "../db/index.ts";
import type { RouteKit } from "../server/app.ts";
import { ApiError } from "../server/errors.ts";
import { LIVE_STATUSES, marketTexts, requirePlayer } from "./common.ts";

const idParam = z.object({ id: z.coerce.number().int().nonnegative() });
const submission = z.object({
  reason: z.enum(["source", "rule", "other"]),
  detail: z.string().trim().min(10).max(500).refine(v => Array.from(v).length >= 10 && !v.includes("\0")),
}).strict();
const status = z.enum(["received", "reviewing", "closed"]);
const review = z.object({
  status: z.enum(["reviewing", "closed"]),
  reply: z.string().trim().min(1).max(1000).optional(),
}).strict().refine(v => v.status !== "closed" || !!v.reply);

export function registerOracleRoutes(app: FastifyInstance, kit: RouteKit) {
  const { db } = kit.deps;
  const columns = sql`id, market_id as "marketId", reason, detail, status, reply,
    created_at as "createdAt", updated_at as "updatedAt"`;

  app.get("/v1/oracle/:id", async req => {
    const { wallet } = await requirePlayer(kit, req);
    const { id } = idParam.parse(req.params);
    const m = await db.selectFrom("markets as m")
      .innerJoin("predictions as p", "p.market_id", "m.market_id")
      .selectAll("m").select(["p.choice", "p.block_time"])
      .where("m.market_id", "=", id).where("p.wallet", "=", wallet)
      .where("m.status", "in", [...LIVE_STATUSES]).executeTakeFirst();
    if (!m) throw new ApiError("NOT_FOUND");
    const decided = ["resolved", "voided", "corrected"].includes(m.status);
    const outcome = decided ? (m.corrected_outcome ?? m.outcome) : null;
    // Don't expose an early run, a losing vote, or a previous verdict's sources as the final basis.
    const run = outcome ? await db.selectFrom("resolutions").select(["id","run","reasoning"])
      .where("market_id","=",id).where("outcome","=",outcome === 1 ? "A" : outcome === 2 ? "B" : "void")
      .orderBy("created_at","desc").orderBy("id","desc").executeTakeFirst() : undefined;
    const evidence = run ? await db.selectFrom("evidence")
      .select(["url","quote","observed_at as observedAt","fetched_text_sha256 as hash"])
      .where("resolution_id","=",run.id).orderBy("id").execute() : [];
    const appeal = (await sql`SELECT ${columns} FROM oracle_appeals WHERE wallet=${wallet} AND market_id=${id}`.execute(db)).rows[0];
    return {
      text: marketTexts(m), choice: m.choice, status: m.status, outcome,
      predictedAt: m.block_time, closesAt: m.closes_at, expectedAt: m.resolves_at,
      resolvedAt: decided ? m.resolved_at : null, settlesAt: decided ? m.settles_at : null,
      sources: m.sources, evidence, via: run?.run ?? null, summary: run?.reasoning ?? null, appeal: appeal ?? null,
    };
  });

  app.post("/v1/oracle/:id/appeals", async req => {
    const { wallet } = await requirePlayer(kit, req);
    const { id } = idParam.parse(req.params);
    const body = submission.parse(req.body);
    // Check eligibility inside the INSERT. Duplicate taps return the existing review unchanged.
    const result = await sql`INSERT INTO oracle_appeals(wallet,market_id,reason,detail)
      SELECT p.wallet,p.market_id,${body.reason},${body.detail}
      FROM predictions p JOIN markets m ON m.market_id=p.market_id
      WHERE p.wallet=${wallet} AND m.market_id=${id} AND m.status IN ('resolved','voided','corrected')
      ON CONFLICT (wallet,market_id) DO NOTHING RETURNING ${columns}`.execute(db);
    const ticket = result.rows[0] ?? (await sql`SELECT ${columns} FROM oracle_appeals WHERE wallet=${wallet} AND market_id=${id}`.execute(db)).rows[0];
    if (!ticket) throw new ApiError("CONFLICT", "Only participants in decided markets can appeal.");
    return ticket;
  });

  app.get("/admin/v1/oracle/appeals", async req => {
    await kit.authAdmin(req, "operator");
    const q = z.object({ status: status.default("received"), after: z.coerce.number().int().nonnegative().default(0) }).parse(req.query);
    return (await sql`SELECT ${columns} FROM oracle_appeals WHERE status=${q.status} AND id>${q.after} ORDER BY id LIMIT 50`.execute(db)).rows;
  });

  app.patch("/admin/v1/oracle/appeals/:id", async req => {
    const admin = await kit.authAdmin(req, "operator");
    const { id } = idParam.parse(req.params);
    const body = review.parse(req.body);
    return db.transaction().execute(async trx => {
      const ticket = (await sql`UPDATE oracle_appeals SET status=${body.status},reply=${body.reply ?? null},updated_at=now()
        WHERE id=${id} AND status <> 'closed' RETURNING ${columns}`.execute(trx)).rows[0];
      if (!ticket) throw new ApiError("CONFLICT");
      await audit(trx, { actor: admin.email, action: "oracle.review", target: String(id), payload: { status: body.status } });
      return ticket;
    });
  });
}
