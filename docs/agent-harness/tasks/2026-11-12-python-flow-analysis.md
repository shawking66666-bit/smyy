# Task: Generic Python file-flow analysis

## Kind
Bounded

## Goal
Upgrade the Python input/output analyzer rather than adding task-specific filename or function rules. Code previews already work; only the flow-card inference is in scope.

## Acceptance Criteria
1. Analyze Python syntax without executing user code, including pathlib joins, variables, containers, function returns/parameters and local imports.
2. Follow calls across files within the same package; do not mix unrelated packages or assign every shared-module result to every caller.
3. The supplied shared core and differently named equivalent programs identify file operations through standard I/O APIs.
4. Unresolved dynamic paths are explicitly labeled as static-analysis limitations; no claims of executed or verified I/O.
5. Preserve existing flow inference and layout behavior with unit/browser/build verification.

## Constraints
Bounded symbolic evaluation, no source eval/exec, no network or user Python execution. Local changes only; no deployment or release package update.

## Plan
Use the existing Python syntax parser from CodeMirror, implement a bounded symbolic file-effect analyzer, integrate results with flowGraph, then add neutral and supplied-code regression cases and UI status labels.

## Status
READY_TO_REVIEW_LOCALLY

## Implementation
- Added pythonFileEffects.ts using the existing Python syntax parser. Supports bounded symbolic variables, pathlib operations, collections, function arguments/defaults/returns, known conditional branches, local imports/aliases and standard I/O sinks. No business module/function/filename rules.
- flowGraph combines syntax effects with existing legacy flow patterns, retains inferred paths and exposes incomplete-analysis notes.
- Flow cards state that I/O is statically inferred. Manual reread clears source caches and analyzes updated helper code.

## Evidence
- `npm test`: 441 passed, zero failed/skipped.
- `npm run build`: TypeScript and production bundle passed.
- `node scripts/verify/python-flow-browser.mjs`: desktop 1920x1080, laptop 1366x768 and mobile 420x900 passed; generic cross-file effects, selected branch isolation, helper refresh, draggable layout and persistence verified.
- Supplied Python source retained only as tests/fixtures/python-flow/shared_core.py, not production rules. Renamed-module/function/key/filename tests also pass.
- Tests cover relative imports, unrelated packages, imported main guards, comments/docstrings, conditional returns, annotated paths, formatted filenames, dynamic paths and recursion bounds.
- `git diff --check`: passed.

## Limits and delivery
This is bounded static inference, not arbitrary Python interpretation. Runtime config/content, environment-dependent paths, reflection, unmodeled third-party wrappers and other dynamic constructs may remain unresolved. Standalone module cards summarize potential function effects; imported function calls are specialized when arguments are known. The legacy graph still uses filename fallback when paths cannot be matched exactly. No generated Python program was changed/executed and no server or release archive was updated.
