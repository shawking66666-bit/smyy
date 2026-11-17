# Task: Sandbox stop lifecycle and package execution

## Kind
Bounded

## Goal
Stop startup/execution without leaving a stale busy state or submitting cancelled preparation. Support Python package-relative imports when an auxiliary module is deliberately run.

## Acceptance Criteria
1. Cancel during preparation/config loading prevents later code submission. UI waits for stop acknowledgement and reports/retries failures.
2. Backend cancels startup submissions, releases only the owning run, ignores delayed callbacks and permits a subsequent run after stop completion.
3. A generic package module using relative imports runs with package context, including namespace packages; helpers are visibly identified as modules, not solution entries.
4. Unchanged input files retained from earlier runs are not collected as newly generated outputs.

## Scope
Editor/run lifecycle, Jupyter service and package metadata; local changes only. No deployment, database changes or generated Python edits.

## Verification
Frontend controlled-request race tests and browser verification; backend cancellation/startup/late-callback tests and actual Python package execution; full relevant tests/builds.

## Status
READY_TO_REVIEW_LOCALLY

## Evidence
- `npm test`: 446 passed, zero failed/skipped. Five new controlled-network Jupyter tests cover stop acknowledgement, old-request completion, retry after failed stop, interrupted streams and normal Python errors.
- `npm run build`: TypeScript and production build succeeded.
- `node scripts/verify/sandbox-stop-browser.mjs`: 1920x1080, 1366x768 and 420x900 passed with a simulated backend. Actual editor tests cover stopping while engine config is pending (no later submission), recovery control after HTTP 409, waiting for stop acknowledgement, running again and helper-module labeling.
- Extension `mvn verify`: 121 tests passed, zero failed/skipped; Checkstyle and packaged build succeeded.
- Backend tests cover startup cancellation, a startup that ignores the first interrupt (ownership retained until unwinding), late old replies, output-collection cancellation, failed-stop retry and startup failure cleanup.
- Real Python subprocess tests cover ordinary/namespace packages, relative imports plus future imports, script filenames and retained-input exclusion from output collection.
- `git diff --check`: passed in both repositories.

## Implementation notes
SSE startup returns promptly while submissions run on dedicated workers. A per-run owner protects session state; stop cancels pending submissions and re-interrupts after registration unwinds. The stop endpoint acknowledges cleanup, or returns SANDBOX_STOPPING after ten seconds without falsely unlocking a pending startup. FileEditor guards every asynchronous preparation step against cancelled generations, and retains a recovery stop control after uncertain failures. Package metadata is inferred from package directories and relative-import depth without modifying generated Python sources.

## Limits and delivery
No 245 connection/deployment, no new release bundle, no migrations or main-backend changes. Gateway interaction tests use a controlled client; actual package imports use local Python. The reason for long kernel/environment startup on 245 is not yet verified. A gateway operation that cannot unwind remains visibly stopping and can be retried; local stop confirmation does not claim live-server acceptance. The package-context fix is in the Jupyter execution path.
