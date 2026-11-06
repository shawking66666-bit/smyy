# 工作台对话界面精致化 · Plan

## 实施顺序（垂直切片）

### T1 对话区视觉重做（SCSS only）
文件：`src/styles/prototype.scss` 第 581-616 行段
- `.stream` 背景加一条极淡的渐变（`linear-gradient(180deg, #fff 0%, #f7fbfa 100%)`）
- `.msg` 加入场动效 `@keyframes msgIn`（240ms opacity 0→1, translateY 8px→0）
- `.msg.ai .bubble .txt` 左边加 3px 色条（`border-left: 3px solid var(--blue-400)`），阴影 `0 2px 8px rgba(11,110,104,.06)`
- `.msg.me .bubble .txt` 保留青绿填充，hover 时 `transform: translateY(-1px)` + 阴影加深
- `.bubble .txt` 增加 `transition: transform .18s ease, box-shadow .18s ease`
- `.thinking` 三点动画改 `cubic-bezier(.4,0,.2,1)` + 每个点附带 `translateY(-2px)` 在 50% 处
- 所有动效都包进 `@media (prefers-reduced-motion: no-preference)` 或在 reduced-motion 下取消

### T2 产物联动（core.ts + SCSS）
文件：`src/legacy/prototype/core.ts` 第 2583-2590 行 `openArt`
- 在 `openArt` 里 `el.classList.add('open')` 之后追加：
  ```ts
  if (typeof railTabSoft === 'function') railTabSoft('art');
  flashRailArtRow('art-' + key);
  ```
- 新增辅助函数 `flashRailArtRow(cardId)`：
  ```ts
  function flashRailArtRow(cardId){
    var row = document.querySelector('.ra-row[data-card="' + cardId + '"]');
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    row.classList.remove('flash');
    void (row as HTMLElement).offsetWidth;   /* 重置动画 */
    row.classList.add('flash');
    setTimeout(function(){ row.classList.remove('flash'); }, 1600);
  }
  ```
- SCSS 加 `.ra-row.flash { animation: raFlash 1.6s ease }` + `@keyframes raFlash`（背景从 `--blue-100` 渐变回原色 + 边框短暂变主色）
- **注意**：`railTabSoft` 在 core.ts 内部已存在（L5255），直接调；`openArt` 是 export 函数，改它就行

### T3 动画栏重做（core.ts + SCSS）
文件：`src/legacy/prototype/core.ts` 第 5239-5251 行 `railTabSet`
- 函数末尾追加：
  ```ts
  var wr = $('wrail');
  if (wr) wr.classList.toggle('anim-wide', name === 'anim');
  ```
- SCSS 新增（追加在 .rail-* 段后）：
  ```scss
  #wrail { transition: flex-basis .24s ease; }
  #wrail.anim-wide { flex-basis: 720px; }
  #wrail.anim-wide .rail-anim-body .stage .anim-frame { height: min(70vh, 560px); }
  @media (max-width: 1440px) { #wrail.anim-wide { flex-basis: 600px; } }
  @media (max-width: 1180px) { #wrail.anim-wide { flex-basis: 420px; } }   /* 窄屏不扩 */
  ```
- 现有 `.rail-anim-body .stage .anim-frame { height: min(46vh, 320px) }` 保留，仅在 `.anim-wide` 下覆盖

### T4 未启动功能清理（PrototypeShell.vue）
文件：`src/views/PrototypeShell.vue` 第 131-134 行
- 删掉「下载实训指导书」整块 `<button class="w" onclick="toast('指导书下载为演示功能')">...</button>`
- 保留「在平台复现一遍」按钮（已实装）

### T5 验证
- `cd e:\数模演易\smyy && pnpm --config.verify-deps-before-run=false build`
- 手动浏览器打开 `http://localhost:5173/#/work`（或当前 dev 端口）：
  - 发一条消息看入场动画
  - 让智能体产出一张产物卡 → 点卡 → 看右栏是否切到「产物」+ 行高亮
  - 点「演示」Tab → 看右栏是否变宽、动画变大；切回「闸门」→ 看是否缩回

## 风险

- `.ra-row[data-card]` 的 `data-card` 值必须与 `.acard` 的 `id` 匹配 —— 已在 railArtSync L5321 验证 `it.id = c.id` 且 L5339 `data-card="' + esc(x.id) + '"`，匹配成立
- `railTabSoft` 有 8 秒保护期，用户手动切 Tab 后 8 秒内 `openArt` 不会强制切右栏。这是**有意行为**，保留
- 动画 Tab 加宽会导致中间对话区变窄 —— 已在 1440px / 1180px 两档媒体查询里回落

## 不做的事

- 不重写 ChatPanel.vue（沙箱那边）
- 不改主色 / 色板
- 不加新依赖
- 不动 installPrototypeGlobals 的导出表（openArt 是已导出函数，改实现即可）
