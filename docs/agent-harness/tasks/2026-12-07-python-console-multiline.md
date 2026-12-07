# Task: Preserve multiline Python console input

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal

Fix the Python console flattening pasted multiline code into one invalid Python statement. Support composing and executing a complete multiline block.

## In Scope

- Replace the console's single-line input with a textarea that preserves newlines and indentation.
- Plain Enter executes; Shift+Enter inserts a newline; IME composition and keyCode 229 do not submit.
- Keep stop/reset controls and busy guards, and verify existing editor lifecycle behavior.

## Out of Scope

- Backend execution, protocol, schema, and server configuration changes.
- Publishing from this task; release packaging is coordinated by the parent task.

## Acceptance Criteria

1. Pasted Python containing newlines and an indented block reaches the run request unchanged (apart from the existing outer trim).
2. Shift+Enter inserts a newline without submitting; plain Enter submits exactly once.
3. IME composition/229 Enter does not execute code.
4. Stop/reset behavior and desktop/mobile layout continue to work.

## Relevant Context

- `src/views/FileEditorView.vue` owns the Python console and currently uses a single-line HTML input.
- Reuse `src/utils/chatEnter.ts` for the existing keyboard rules; editor Ctrl+Enter is scoped to CodeMirror.
- Preserve existing local reset changes and unrelated working-tree edits.

## Plan

1. Use a multiline textarea and the shared Enter handler, with visible shortcut guidance.
2. Extend the existing browser regression fixture to inspect sent code and exercise keyboard/paste behavior.
3. Run focused keyboard tests and browser checks at desktop, laptop, and mobile widths.

## Evidence

| Check | Command / Method | Result |
| --- | --- | --- |
| Keyboard and runner guards | `node --test tests/chat-enter.test.mjs tests/jupyter-cancellation.test.mjs` | 15 passed, zero failed/skipped. |
| Actual textarea and request content | `node scripts/verify/sandbox-stop-browser.mjs` | Passed at 1920x1080, 1366x768, and 420x900. CDP `Input.insertText` preserved the exact multiline `t0`/sleep/`t3` snippet plus an indented loop; outgoing JSON code matched. |
| Actual browser Shift+Enter and Enter | Same browser command using CDP keyboard events | Shift+Enter inserted a newline without submitting; Enter sent exactly one request; execute button sent the same multiline block. |
| Composition | Same browser command, composition and 229 Enter events | Neither submitted code. |
| Existing lifecycle and layout | Same browser command | Stop acknowledgement, cancellation before submission, recovery after stop, reset error/success/busy states, helper labels, and horizontal overflow checks passed. Mobile screenshot visually inspected. |
| Patch whitespace | `git diff --check` | Passed. |

The browser fixture's obsolete native `progress` selector was updated to the current accessible `role="progressbar"` markup before the regression run. Source uses the existing shared Enter handler; CodeMirror's Ctrl+Enter remains scoped to the editor.

顶部 Jupyter 内核旁也提供重置入口，控制台入口调用同一函数。重置反馈写入当前输出页签，终端折叠时自动展开；执行、停止及重置期间禁用按钮。桌面和移动端浏览器已覆盖这些行为。

官方 86 前端构建已通过全量测试、TypeScript 检查和生产构建。构建包位于仓库外的发布目录，服务器发布与 Git 提交分别记录。
