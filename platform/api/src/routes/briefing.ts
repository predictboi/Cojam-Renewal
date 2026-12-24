import type { FastifyInstance } from 'fastify';
import type { RouteKit } from '../server/app.ts';
import { sql } from '../db/index.ts';
import { requirePlayer } from './common.ts';

// AI resolution runs already include a short human-readable rationale. Reuse it only
// when the indexed answer agrees AND the source excerpt was found in the fetched page.
export function registerBriefingRoutes(app: FastifyInstance, kit: RouteKit) {
  app.get('/v1/briefing', async (req, reply) => {
    const { wallet } = await requirePlayer(kit, req);
    reply.header('Cache-Control', 'private, no-store');
    const results = await sql<{
      marketId: string; answer: 'l' | 'r'; summary: string; briefing: Record<string,string> | null; quote: string; url: string
    }>`
      SELECT DISTINCT ON (r.market_id) r.market_id::text AS "marketId",
        CASE r.outcome WHEN 'A' THEN 'l' ELSE 'r' END AS answer,
        r.reasoning AS summary, r.briefing, e.quote, e.url
      FROM predictions p
      JOIN markets m ON m.market_id = p.market_id
      JOIN resolutions r ON r.market_id = m.market_id
      JOIN evidence e ON e.resolution_id = r.id
      WHERE p.wallet = ${wallet}
        AND p.day_id IN (SELECT day_id FROM user_days WHERE wallet = ${wallet} ORDER BY day_id DESC LIMIT 7)
        AND m.resolved_at IS NOT NULL AND m.status IN ('resolved', 'corrected')
        AND r.run IN ('1','2','3') AND r.confidence >= 0.9
        AND r.outcome = CASE COALESCE(m.corrected_outcome, m.outcome) WHEN 1 THEN 'A' WHEN 2 THEN 'B' END
        AND e.fetched_text_sha256 IS NOT NULL AND length(trim(e.quote)) > 0
        AND e.url LIKE 'https://%' AND length(trim(r.reasoning)) > 0
        AND r.reasoning NOT LIKE 'fake resolution %'
      ORDER BY r.market_id, r.created_at DESC, r.id DESC, e.id
    `.execute(kit.deps.db);
    return { items: results.rows.map(({briefing,...item}) => briefing ? {...item,briefing} : item) };
  });
}
