# Release: 245 cumulative sandbox update r2

## Kind and authorization
Release. User explicitly requested deployment to 245 and directed reuse of prior chat and the 245 inventory.

## Scope and acceptance
Update only the SMYY frontend on 8081 and extension on 18083 with the accumulated artifact-name, layout, generic flow-analysis, imports, cancellation and collection fixes. Preserve current Java command/environment, Jupyter config/workspaces and database history. Package hashes and artifact structure must be verified, updater tests must pass, and server health/served assets must be confirmed by server output before claiming deployment.

## Baseline
245 inventory section 20 and chat "??????????245": OPT_CUTOVER_OK receipt at 2026-11-12 14:42:33. Real /opt/smyy-agent-frontend/dist and /opt/agents-backend-smyy/target/agents-backend-demo-0.1.0-SNAPSHOT.jar. Dedicated gateway and /data/data/workspaces preserved. Existing updater uses hostname -I and preserves command/environment.

## Access and status
SSH read-only probe reached 192.168.1.245 but root key authentication was rejected. No remote mutation occurred. Prepare a complete reviewed archive and exact terminal commands; do not claim installation without a user/server receipt.

## Verification baseline
Frontend: 446 tests and production build passed. Extension: 121 tests, Checkstyle and mvn verify passed. Browser layout/flow/stop fixtures passed at desktop/laptop/mobile sizes. Recheck package structure, payload hashes, unchanged migrations and update-tool tests.

## Status
READY_FOR_SERVER_EXECUTION

## Package evidence
- Actual frontend archive extracted successfully with the bundled updater (index.html/assets at root).
- All 20 SQL migration files are byte-identical to the deployed November 12 baseline.
- Update-tool tests: 18 total, 17 passed and one Windows-only native symlink skip; Linux must run the bundled tests before updating.
- Outer archive re-read and every manifest file hash verified.
- Archive: smyy245-sandbox-update-20261112-r2.tar.gz; SHA256 20757d4cb18934337af41a7bfb8926ef65a6dd3cf0c179f2c004d362452902e2.
- No server installation/health receipt yet; remote execution requires the user's existing authenticated 245 terminal.
