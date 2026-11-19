# Task: Resizable artifact browser

## Kind
Bounded

## Goal
Use available viewport space and let the user enlarge the artifact list or preview when many files exist.

## Acceptance Criteria
1. Desktop artifact panel fills available page height; no fixed 560px panel.
2. The flow/file list and preview have a draggable, keyboard-accessible divider with remembered ratio. No selected file gives the list all available space.
3. List and preview can each be expanded and restored; selecting a new file shows its preview; closing preview restores list space.
4. Environment information can be hidden to widen the browser. Narrow screens retain usable scrolling and controls.

## Scope
ArtifactView, ArtifactPanel and the existing IdeSplit collapse option. ArtifactFlow preserves the empty workspace list identity to prevent a rebuild loop found during browser validation (also applies when the workspace API is unavailable). Local changes only; no 245 deployment or updated release package during detail tuning.

## Verification
Real-browser checks with many files and desktop/mobile viewports; production type/build check and relevant existing tests.

## Status
READY_TO_REVIEW_LOCALLY

## Evidence
- `node scripts/verify/artifact-layout-browser.mjs`: PASS at 1920x1080, 1366x768, 420x900.
- Browser fixture: 108 files, eight flow steps; verifies list/preview expansion and restoration, independent scrolling, actual pointer dragging, keyboard resizing, persisted ratio after remount, new selection and close behavior, information sidebar collapse, no horizontal overflow. Fixture has explicit mock labels and does not connect to 245.
- Screenshots: `.artifacts/verify/artifact-layout/{desktop,laptop,mobile}.png`.
- `npm test`: 429 passed, no failures/skips.
- `npm run build`: production type-check and build passed.
- `git diff --check`: passed.

## Delivery boundary
No server deployment, database changes or refreshed release archive. The earlier sandbox fix archive does not contain these new layout changes; wait for detail tuning before preparing a combined release.
