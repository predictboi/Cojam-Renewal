# Staging disk retirement

The gateway proxies requests to the private API. Keep QA_MIGRATE off and DATABASE_URL empty on the gateway. Never switch the active PostgreSQL ledger back to the old SQLite files. The archive represents the migration point. Later submissions and settlements exist only in the active database.

## Read-only recovery check

Use an authorized, isolated process in the staging private network with the staging DATABASE_URL provided by Render, Node 24, GNU tar and the existing staging pg dependency. Do not open external database access or put credentials in the command.
From the repository root run `node platform/staging/maintenance/recover.mjs <sha256>` with the exact SHA-256 from the verified archive receipt.
The tool reads a single row from `cojam_disk_backup.archives` in a read-only transaction. It checks the compressed bytes, extracts into a fresh private temporary directory, matches the migration marker and runs SQLite integrity checks. Treat the temporary files as private ledger data. Use a disposable environment and destroy the temporary copy after checking. Never serve it or commit it. No live ledger is replaced.

## Deployment checks

Before deleting the original volume, confirm the backup receipt, the source match, the actual disk identity and that the API and settlement worker are healthy. A missing disk declaration in a Render Blueprint does not detach an existing volume. Verify the volume is absent on the service itself before a rolling deployment. Keep the original public hostname. Monitor both gateway versions using the X-Cojam-Gateway-Build response header, the homepage, health check, release status, daily status and ledger totals. Stops and failed requests disqualify the observed window. A successful rollout does not simulate a database failover.
