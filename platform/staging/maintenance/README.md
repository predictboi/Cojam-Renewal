# Staging disk retirement

The gateway proxies requests to the private API. Keep QA_MIGRATE off and DATABASE_URL empty on the gateway. Never switch the active PostgreSQL ledger back to the old SQLite files. The archive represents the migration point. Later submissions and settlements exist only in the active database.

## Read-only recovery check

Use an authorized, isolated process in the staging private network with the staging DATABASE_URL provided by Render, Node 24, GNU tar and the existing staging pg dependency. Do not open external database access or put credentials in the command.
From the repository root run `node platform/staging/maintenance/recover.mjs <sha256>` with the exact SHA-256 from the verified archive receipt.
The tool reads a single row from `cojam_disk_backup.archives` in a read-only transaction. It checks the compressed bytes, extracts into a fresh private temporary directory, matches the migration marker and runs SQLite integrity checks. Treat the temporary files as private ledger data. Use a disposable environment and destroy the temporary copy after checking. Never serve it or commit it. No live ledger is replaced.

## Gateway deployments

The original disk was removed on 27 December 2026 KST after a verified restore of all ten files, including four SQLite databases. The archive is stored in the same PostgreSQL instance as the staging ledger. It protects against loss of the old volume but cannot recover a lost PostgreSQL instance.

Keep the original staging hostname, the standard gateway start command and the /healthz readiness check. Verify that the service has no attached disk before a rolling deployment. During the deployment, monitor the homepage, health, release status, daily status and ledger. Record both X-Cojam-Gateway-Build values and every failed request, including the time of any infrastructure change. Check the settlement heartbeat and compare previously paid amounts before and after the switch.
