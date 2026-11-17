# Task: Sandbox code names and script imports

## Kind
Bounded

## Goal
Preserve the artifact code label in the sandbox and run scripts with sibling Python packages.

## Acceptance Criteria
1. The selected artifact retains its handoff label; other entries use the artifact card label rule. Raw paths stay in breadcrumbs/tooltips. Shared helpers retain filenames.
2. Executing code/src/run_q01_conflict_detect.py can import code/src/common without editing generated user code.
3. Python input snapshots include common/__init__.py and sibling modules.

## Scope
Frontend FileEditorView display labels and extension Jupyter script search path. No main backend or database changes. Server deployment requires a separate delivery step.

## Verification
Frontend unit suite and production build; extension regression tests execute generated setup in Python with the reported directory layout.

## Status
READY_TO_SHIP

## Evidence
- `npm test`: 429 passed, zero failures/skips.
- `npm run build`: successful (TypeScript and Vite).
- `mvn verify`: 114 passed, zero failures/skips; packaged JAR.
- Regression executes generated Jupyter setup in real Python with sibling common package and relative imports. Existing snapshot tests verify common/__init__.py and shared modules.
- `git diff --check`: clean.
- Update bundle: releases/smyy245-sandbox-fix-20261112-r1.tar.gz, README and SHA256SUMS; unchanged updater portable tests pass (17 passed, one Windows symlink skip).
- All 20 SQL migration files match the earlier November 12 JAR byte-for-byte.

## Limits
No remote deployment or full numerical task execution. Actual 245 attachments/modules are required for end-to-end acceptance. Main backend, schemas and permissions unchanged.
