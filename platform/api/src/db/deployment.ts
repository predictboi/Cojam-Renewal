import type pg from "pg";
import { ConfigError, type Config } from "../config/index.ts";

// The worker can replay unfinished transactions during startup. Pin its ledger
// to the very same deployment as the API before migrations, indexing or replay.
export async function verifyDeploymentDatabase(pool: pg.Pool, cfg: Config) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(86152032)");
    const { rows: [state] } = await client.query(`
      SELECT to_regnamespace('cojam_meta') IS NOT NULL AS staging,
             to_regclass('public.cojam_deployment') IS NOT NULL AS bound,
             to_regclass('public.schema_migrations') IS NOT NULL AS used`);
    if (state.staging) throw new ConfigError("A staging ledger cannot be used by the platform");
    if (cfg.network === "kaia" || state.bound) {
      if (!state.bound && state.used) {
        throw new ConfigError("Mainnet requires a fresh database or a verified deployment binding");
      }
      const identity = JSON.stringify({
        chainId: cfg.chainId, contracts: cfg.addresses, blocks: cfg.deployBlocks, payer: cfg.env.APP_FEE_PAYER_ADDRESS,
      });
      if (!state.bound) {
        await client.query("CREATE TABLE public.cojam_deployment (id int PRIMARY KEY CHECK (id=1), identity jsonb NOT NULL)");
        await client.query("INSERT INTO public.cojam_deployment VALUES (1, $1::jsonb)", [identity]);
      }
      const check = await client.query("SELECT id FROM public.cojam_deployment WHERE id=1 AND identity=$1::jsonb", [identity]);
      if (check.rowCount !== 1) throw new ConfigError("Database belongs to another deployment");
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
