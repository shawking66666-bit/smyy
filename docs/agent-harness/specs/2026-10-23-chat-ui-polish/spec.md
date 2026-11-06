# 工作台对话界面精致化 · Spec

- **任务类型**：Feature
- **日期**：2026-10-23
- **主验证命令**：`cd e:\调查演易\tjdc && pnpm --config.verify-deps-before-run=false build`
- **手动验证**：浏览器打开 `#/work`，核对话气泡、产物联动、动画 Tab 三处

## 背景

工作台对话界面（`#/work`）当前观感粗糙：
1. 对话气泡是无层级扁平卡片，无入场动效、无微交互、无悬停反馈
2. 对话流里的产物卡（`.acard`）只能在左侧点开抽屉预览，无法一键把右栏切到「产物」Tab 并定位到对应行
3. 右栏「演示」面板动画帧高度被写死 `min(46vh, 320px)`，420px 宽栏里憋屈
4. 详情页「下载实训指导书」等按钮是 `toast('...演示功能')` 占坑

## 目标

在**不改变主色调**（白底 / 黑文字 / 青绿 #0b6e68·#12a594）的前提下，把对话界面做到：
- 视觉有层级（卡片浮起、气泡有呼吸感）
- 交互有反馈（按钮 hover/active、消息入场、Tab 切换都有过渡）
- 对话与右栏双向联动（对话里点产物卡 ↔ 右栏产物清单高亮定位）
- 动画面板自适应（切换到「演示」Tab 时右栏自动加宽，动画帧按比例撑开）
- 不再出现「演示功能」占坑提示

## 范围（In Scope）

1. `src/styles/prototype.scss` 对话区段（`.chat / .stream / .msg / .bubble / .arts / .acard / .thinking`）重做
2. `src/legacy/prototype/core.ts`：
   - `openArt(type,key)` 点击后切右栏到「产物」Tab + 高亮对应 `.ra-row`
   - `railTabSet(name)` 切到 `'anim'` 时给 `body` / `#wrail` 加 `.anim-wide` 类
3. `src/styles/prototype.scss` 新增：
   - `#wrail.anim-wide { flex-basis: 720px }` 过渡
   - `#wrail.anim-wide .rail-anim-body .stage .anim-frame { height: min(70vh, 560px) }`
   - `.ra-row.flash` 定位高亮动画
4. `src/views/PrototypeShell.vue`：
   - 把「下载实训指导书」这个占坑按钮从 DOM 里拿掉
   - 「新建建模任务」已实装，保留
5. `src/legacy/prototype/core.ts` 的 `toggleShare` 占坑 toast 保留（它是「我的成果」页的演示分享，属于明示演示）

## 范围外（Out of Scope）

- 不改主色 / 色板
- 不改后端接口
- 不改业务逻辑（会话、任务仓、产物来源）
- 不重写组件结构（继续用 `.msg / .bubble / .acard` DOM，不动 core.ts 的 HTML 拼接骨架）
- 不动 `ChatPanel.vue`（那是沙箱组件，与本任务无关）

## 约束

- 所有动效遵守 `prefers-reduced-motion`
- SCSS 变量沿用 `prototype.scss` 既有 `var(--*)`
- 不能破坏 `installPrototypeGlobals` 的 87 个 window 导出
- 不能改动 `.arts .acard` 的 DOM 结构（railArtSync 依赖）
- 不能改动 `.rail-tab[data-rail]` 属性（railBind 依赖）

## 验收标准（Acceptance Criteria）

AC1 构建通过：`pnpm build` 无 TS / SCSS 错误
AC2 对话区气泡有入场动效：`.msg` 初次渲染有 240ms 透明度 + 位移过渡；reduced-motion 下取消
AC3 用户气泡与 AI 气泡视觉区分更明显：AI 气泡左侧带 3px 色条 + 微阴影；用户气泡保留青绿填充但加 hover 微提升
AC4 思考气泡 `.thinking` 三个点改为平滑波浪（已有 `bl` 关键帧，优化 easing）
AC5 对话里点击 `.acard` 后：右栏切到「产物」Tab，对应 `.ra-row` 加 `.flash` 类 1.6s 并 scrollIntoView
AC6 右栏切到「演示」Tab 时：`#wrail` 加宽到 720px（CSS 过渡 240ms），动画帧高度变成 `min(70vh, 560px)`；切回其它 Tab 自动恢复 420px
AC7 详情页不再出现 `toast('指导书下载为演示功能')`：该按钮从 DOM 移除
AC8 手动浏览器验证：在 `#/work` 发送一句话、点开一张产物卡、切到「演示」Tab，三处交互符合预期

## 未决问题

无
