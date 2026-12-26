# COJAM staging releases

The public application, Privy origin and PWA scope stay on https://cojam-daily-qa-6h.onrender.com. The web publisher is a static artifact repository. Users should never visit it to sign in. It has no ledger, API credentials, settlement process or customer data.

## Routine browser releases

1. Push reviewed browser changes to the staging branch. Confirm the intended commit on GitHub. Both Render services are manual.
2. Check the engine is already healthy and the current web version matches the expected baseline at /qa/release.json. Start the read-only external check below before publishing.
3. Deploy the latest commit on the cojam-web-staging **Static Site only**. Confirm the Render deploy reaches live on the intended commit. The publisher runs node platform/staging/publish-web.mjs. It tests the application, signs the web manifest and ships browser files addressed by SHA-256. Do not publish the repository or raw build working directory.
4. The running server polls channel.txt every 30 seconds with a longer retry on error. It verifies the signature, runtime compatibility, freshness, file contents, entry page and PWA references before switching its in-memory map. A second pointer check rejects superseded releases. The last accepted manifest ID and timestamp are saved separately from the journal. The previous version's hashed chunks remain available for a rolling transition. Installed PWAs still require the user to accept an available update.
5. Confirm the web revision changes, engine revision and boot identifier stay fixed, state is ready, public health and rounds return HTTP 200 and previously settled totals are preserved. A successful static build alone does not prove activation.

Run the following from the repo root with Node 24, replacing the full commit hash. It polls the five public routes and validates the prior entry bundle and service worker. Exit status is nonzero on any unsuccessful sample, engine restart or failure to observe the switch.

```sh
node platform/app/e2e/zero-downtime.mjs <full-40-character-target-web-commit> > release.jsonl
```

## Recovery and boundary

- If state becomes retained, the signed revision is incompatible, stale, incomplete or temporarily unavailable. Check publisher logs and deployment ID before retrying. The current browser app stays online. Never disable signature verification.
- For a web rollback, create a **new revert commit** with a matching engine contract, rebuild and publish via the static site. An old manifest cannot undo a newer release.
- The web server receives only QA_WEB_ORIGIN and QA_WEB_VERIFY. QA_WEB_SIGN belongs on the static site alone. Rotate a signing key using a coordinated engine maintenance window. Keep keys in Render environment settings.
- Engine releases, backend code, new runtime dependencies, owner allowlists, environment and disk changes still require the cojam-daily-qa-6h web service. A Render disk has a single writer. Schedule those changes outside active Flash sessions, check settlement state, and expect the disk handoff to interrupt traffic. Do not start a second scheduler, delete the disk or run a second ledger. Include the last working UI and a compatible publisher in engine upgrades.
- The fallback app is bundled in the engine image. Downloaded assets are temporary and are rebuilt from the signed publisher after an engine restart. Two concurrent release operations are unnecessary. Keep manual deployment enabled.
