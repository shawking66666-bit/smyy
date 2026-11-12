# 组装手册

这份文档面向要往模板库里填数据、拼出一屏动画的智能体。读完应该能做到：选一块画布，把数据填进它声明的槽位，拼装出可渲染的结果。

---

## 一分钟版本

```
1. 选画布          定高的一屏（grid）还是可滚动的讲解幕（flow）——看 canvases/index.js
2. 填槽位          每个槽位放哪些组件、几个，画布已写死；组件类型见 charts/ texts/
3. 喂数据          打开那个组件的单文件，照 meta.req 给必填字段，照 meta.example 抄结构
4. 拼装            mountBoard(host, { canvas, slots })
5. 要多幕           createPlayer({ acts: [{ spec, script }], mountBoard })
```

三种最常用的组装，直接照抄：

| 想做的事 | 画布 | 关键槽位 |
|---|---|---|
| 时段读数（主图 + 滑杆 + 四联卡 + 汇总表） | `single-act` | `figure` / `op` / `evA` |
| 结构讲解（关系图 + 选中路径 + 证据卡） | `single-act-rail` | `figure` + `rail`（侧栏跟着滚） |
| 方案对照（同尺双图 + 共用游标 + 判断卡） | `single-act-duo` | `figA` / `figB` / `verdict` |

可跑样例：`example-act.html`（两幕，播放器 + 滑杆 + 表格高亮全在）。

---

## 目录地图

| 路径 | 是什么 |
|---|---|
| `canvases/<id>.js` | 一块画布。声明栅格、槽位、每个槽位收什么组件、放几个，并带一份填充示例 |
| `charts/<name>.js` | 一个图组件。`meta` 是数据契约，`default` 是渲染函数 |
| `texts/<name>.js` | 一个文本组件。同上 |
| `charts/_kit.js` | 图表底层：造节点、算坐标、画坐标框、色阶 |
| `charts/_check.js` | 数据契约校验。运行时报错与 `scan.mjs` 共用这一套规则 |
| `charts/_family.js` | 参数化图型工厂。折线/面积/堆叠面积共用一套实现 |
| `charts/render.js` | 图表容器：建 svg、测量、重绘、图例开关、选中层调度 |
| `texts/_kit.js` | 文本底层：造节点、`{{var}}` 插值、高亮、数字滚动 |
| `assemble.core.js` | 拼装器核心。契约校验 + 条件联动 + 卡片 + 画布切换形变；组件表由你注入 |
| `assemble.js` | 全量绑定版拼装器，开箱即用 |
| `player.js` / `player.css` | 幕播放器：顶栏工具、进度、自动讲解、重播。只认 `mountBoard` 与 `board.select` |
| `catalog.js` | 总目录聚合。`catalog.CHART_META['chart.line']` 直接拿契约 |
| `index.json` | 纯清单，只有 id 与一句话，用来快速挑组件 |
| `scan.mjs` | 自检（含示例数据形状）。`node scan.mjs` |
| `probe.mjs` | 无头回归（宽屏 + 窄屏两趟）。`node probe.mjs` |

**要点：每个组件的数据契约就在它自己的文件里。** 不需要读别的文件就知道该喂什么。

---

## 三步组装

### 第一步：选画布

打开 `canvases/` 下任意一个文件，顶部注释就是它的全部槽位：

```js
// puzzle-v1 · canvases/full-figure.js — 主视觉独奏
// 一整块数据图说话，只有标题与图注陪衬
// 适用：机制展示、单结果公布、概览页
// 注意：两个以上主视觉会互相抢注意力
//
// 槽位（grid: head / figure / foot）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.pills, text.badge
//   figure      role=figure  size=xl  数量 1–1  可放 chart.*
//   foot        role=text    size=xs  数量 0–2  可放 text.note, text.source, text.para
```

槽位有三条硬约束，违反直接报错、不渲染：

- `数量` 是闭区间。`figure` 写 1–1，就刚好放一个图。
- `可放` 是白名单。`chart.*` 表示任意图组件；`text.heading` 表示只有这一个。
- 槽位 id 必须出现在画布的 `grid_css` 区域里（作者保证，填数据的人不用管）。

#### 画布速查（23 块）

`版面` 一列是画布声明的 `frame`，决定槽位默认要不要套卡片：`bare` 不套、`card` 每槽一张、`split` 只给文字与证据套、`paper` 不套但槽位左侧有细线。同样的数据换个 frame 就是另一种版面。

| 画布 | 版式 | 版面 | 什么时候用 |
|---|---|---|---|
| `single-act` | 开场 / 主图 / 操作 / 证据 / 出处，**高度随内容滚动** | bare | 一问一幕：主图 + 滑杆 + 读数 + 表 |
| `single-act-rail` | 同上一路，但主图右侧是一条**跟随滚动**的结论栏 | bare | 结构讲解：关系图上选节点，右栏读结论 |
| `single-act-duo` | 双图同尺并排 / 操作 / 判断 + 表 | bare | 方案对照：改前改后、两种口径 |
| `full-figure` | 标题 / 大图 / 图注 | bare | 一张图说完全部，不要第二视觉 |
| `stage-narrative` | 标题 / 舞台 / 讲解带 | bare | 逐拍推演，下方讲解随拍替换 |
| `hero-split` | 左文 右图 | split | 先讲机制，右侧同步给曲线 |
| `stack-flow` | 文 / 图 / 流程 | split | 立论 + 数据 + 步骤条 |
| `rail-figure` | 窄侧栏 / 大图 | split | 侧栏竖排读数，主图占满右半 |
| `figure-over-trio` | 通栏图 / 三段注 | split | 图后立刻分三点解释 |
| `column-pair` | 双栏文 / 通栏图 | split | 先两条理由，再一张总图 |
| `split-reverse` | 左图 右文 | card | 先给结果，再解释成立条件 |
| `compare-duo` | 标题 / 图·关系符·图 / 注 | card | 两组同构图对照，缺的是差本身 |
| `dashboard-quad` | 2×2 四格 | card | 四个独立读数拼成一块面板 |
| `pyramid-arg` | 论断 / 证据 / 数据 | card | 结论压顶、依据托底 |
| `duo-over-caption` | 标题 / 双图 / 通栏注 | card | 双图并置，结论横贯底部 |
| `bento-cross` | 标题 / 跨行主图·右栏 | card | 主图跨行，右上副图右下脚注 |
| `split-tall` | 两列各自标题+图 | card | 两个子问题各有独立证据 |
| `deck-trio` | 标题 / 三格 / 注 | card | 三个并列读数或完成度 |
| `tri-panel` | 图·文·指标 三栏 | paper | 三个维度并置、一眼看全 |
| `timeline-band` | 标题 / 图 / 事件轴 | paper | 时序演化与关键节点 |
| `sandwich-notes` | 注 / 图 / 注 | paper | 主图居中，两侧窄注贴边 |
| `axis-symmetric` | 居中标题 / 指标带 / 左右 | paper | 正式结论页，中轴对称 |
| `quote-anchor` | 论断 / 图·理由 | paper | 一句可核对的论断压顶 |

挑不准时按「一屏几个视觉重心」选：1 个视觉重心用 `full-figure` / `rail-figure` / `quote-anchor`；2 个用 `hero-split` / `split-reverse` / `compare-duo` / `duo-over-caption` / `split-tall`；3 个用 `tri-panel` / `deck-trio` / `sandwich-notes`；4 个用 `dashboard-quad` / `bento-cross`。**要能上下滚动、还要在图下面挂滑杆和表格，只有前三块 `single-act-*` 能做到。**

### 第二步：选组件、填数据

打开组件文件，看 `meta`：

```js
export const meta = {
  id: "chart.waterfall",
  label: "瀑布",
  family: "bridge",                  // 数据形状，决定要造哪种结构
  summary: "从起点到终点的增减拆解",
  req: ["items"],                    // 必填键，缺了画不出来
  opt: { ... },                      // 选填键，每个都有中文说明
  limits: { items: [3, 14] },        // 数量区间
  sizes: { sm: "...", md: "..." },   // 各尺寸档的降级行为
  pitfalls: ["首项建议 type=start，末项 type=end", ...],
  example: { ... }                   // 一份完整可跑的 spec，改数字就能用
};
```

**填数据只做一件事：把 `meta.example` 复制出来，替换里面的数字和文案。** 结构不要动，键不要自己发明。

### 第三步：拼装

```js
import { mountBoard } from './assemble.js';

const spec = {
  canvas: 'full-figure',
  slots: {
    head: [{ type: 'text.heading', kicker: 'OVERVIEW', title: '指标随序次的整体走向' }],
    figure: [{
      type: 'chart.waterfall',
      caption: '四个阶段的增减拆解',
      y_label: '读数',
      items: [
        { label: '起点', value: 42, type: 'start' },
        { label: '阶段一', value: 12 },
        { label: '阶段二', value: -7 },
        { label: '终点', value: 47, type: 'end' },
      ],
    }],
    foot: [{ type: 'text.note', tone: 'info', text: '净增 5，主要来自阶段一' }],
  },
};

mountBoard(document.getElementById('stage'), spec);
```

`slots` 里每个键是一个槽位 id，值是组件 spec 或 spec 数组（画布声明 `max > 1` 时可以用数组）。

---

## 单幕讲解：可滚动的幕

前面 20 块画布是**定高的一屏**（`grid`）：高度写死，槽位按 `grid-template-areas` 摆。`single-act-*` 三块是**可滚动的幕**（`flow`）：高度由内容决定，按 `flow.rows` 从上往下排，一行可以并排多个槽位，窄屏自动塌成一列。

`single-act` 的证据默认用 `evA` / `evB`；需要第二排时填 `evC` / `evD`。库内示例使用虚构数据，真实题目数据、来源和分析随独立动画交付。

```js
{
  canvas: 'single-act',
  slots: {
    open:   [ { type: 'text.heading', ... } ],                       // 开场，通栏
    figure: [ { type: 'chart.line', ... } ],                         // 主图，行高 340
    op:     { card: { variant: 'op', title: '逐月读数' },             // 操作与反馈，一张卡
              items: [ slider, kpiRow, note ] },
    evA:    { card: { variant: 'evidence', title: '按季汇总' },
              items: [ table ] },                                    // 证据，两列
    evB:    { card: { variant: 'constraint', title: '口径与假设' },
              items: [ list ] },
    foot:   [ { type: 'text.source', text: '…' } ],
  },
}
```

### 槽位值三种写法

| 写法 | 含义 |
|---|---|
| `[a, b]` | 裸内容，槽位里有几个就放几个 |
| `{ type: 'chart.line', … }` | 只有一个组件时可以直接给对象，不必套数组 |
| `{ card, items: [...] }` | 套一层卡片外壳。`card` 可给 `variant` / `title` / `sub` / `tag` / `tone` |

卡片是**槽位级**装饰而不是组件：图需要真实的 svg 容器，做成文本子组件反而装不进去。所以卡片里既能放文字，也能放图表。

卡片变体：`plain` / `figure` / `op` / `evidence` / `formula` / `constraint` / `conclusion` / `hint`。变体只改底色、边线与标题色，不改结构。

### 高度怎么来的

- 行 `h`（比如主图 340）会写成 `min-height`，给图表一个可测量的确定高度；其余行按内容撑开。
- 画布在 flow 下**没有** `--pz-h`，别给它加 `height`，否则内容会被裁在那一屏里，滚动条永远不出现。
- 表格超过 8 行会自动限高滚动，不用自己包一层。

---

## 滑杆与选中层

滑杆（`text.slider`）只是「当前条件」的另一种输入方式，它和条件胶囊、图元点选走的是**同一个** `board.select()`：

```js
link: { id: 'month', label: '比较月份', ui: false, options: [...] },   // ui:false 只留滑杆
slots: { op: { items: [
  { type: 'text.slider', label: '比较月份', items: [{ value: 1, label: '1 月' }, …] },
  { type: 'text.kpiRow', variant: 'compact', items: [ … {{result.reading}} … ] },
] } }
```

- 画布没有 `link` 时滑杆是只读的（灰掉并给出 title），不会出现「拖了没反应」。
- 拖动会连发 `input`，组件内部压成「一次在跑 + 最新一次待发」，不会把条件队列刷成长龙。

### 只挪选中层，不重画整张图

图表的选中态写在 spec 的 `mark` 上：

```js
{
  type: 'chart.line',
  series: [...],                       // 各档位完全相同的数据
  mark: { x: 3, style: 'dashed', label: '3 月', baseline: { y: 233.7, label: '全年日均' } },
}
```

`mark` 支持：

| 字段 | 作用 | 支持 |
|---|---|---|
| `x` | 竖向游标 + 主序列上的高亮点 | 折线、面积、堆叠面积 |
| `x` + `dot: false` | 只要游标不要点 | 同上 |
| `style` | `'dashed'`（默认）/ `'solid'` | 同上 |
| `band: [from, to]` | 淡色区间带 | 折线、柱 |
| `baseline: { y, label }` | 横向基准虚线，写「全年日均」这类参照 | 折线 |
| `index` | 整列高亮 | 柱、堆叠柱 |

**关键约定：各档位的 `patch` 只改 `mark`，不改 `series`。** 容器比对「忽略 mark 后的数据指纹」，一致就只重排选中层——数据层不重画、坐标轴不重排、也就没有整块闪一下。反过来，如果每个档位都换一份 `series`（哪怕数值一样只是新对象），就会走整张重画，拖动时肉眼可见地跳。

同理，卡片标题与读数都走就地更新（`__pzUpdate`）：数字从上一帧滑到新一帧，卡片位置不动。

---

## 播放器：幕之外的一切

```js
import { mountBoard } from './assemble.js';
import { createPlayer } from './player.js';

createPlayer({
  host: document.body,
  mountBoard,
  brand: '数模演易', brandNote: '单幕讲解',
  acts: [
    {
      id: 'trend', title: '问题一 · 逐月读数', spec: actOne,
      script: [{ value: 3, hold: 2400 }, { value: 6, hold: 2400 }, { value: 8, hold: 2400 }],
    },
    { id: 'compare', title: '方案对照', spec: actTwo, script: [{ value: 1 }, { value: 2 }] },
  ],
});
```

| 字段 | 说明 |
|---|---|
| `acts[].spec` | 该幕的完整 spec，原样交给 `mountBoard` |
| `acts[].script` | 自动讲解脚本：只写「停在哪几个状态」和停留时长 `hold`（毫秒，默认 2200） |
| `acts[].script[].focus / caption` | 可选的槽位 ID 与讲解短句。播放器滚动到证据所在区域并强调该块。只讲证据的步骤可以省略 `value` |
| `parts` | 分档导航数组 `[{href,label,current}]`。每份 HTML 单独交给播放器一档，并用同目录相对链接切换全局和各问 |
| `acts[].title` | 顶栏中间那行字，也是圆点的无障碍标签 |
| `fx` / `autoOnce` | 初始是否开动效 / 进页面就自动播一遍 |

- **单幕不显示翻幕按钮**，页码就是 `1 / 1`。按不到的东西不放出来。
- 自动讲解不是定时器乱点：每一步等 `select` 完成再计时，画面没跟上就不往下跳。
- 「重播本幕」把幕切回第一幕并恢复到 `script[0]` 的状态，滚动位置回到顶部。
- 关闭动效会给 `body` 加 `.pz-reduce`，同时把在跑的动画直接 `finish()`，不会停在半路。
- 键盘：`←/→` 翻幕，`空格` 播放/暂停，`R` 重播。在输入框里不抢键。
- 播放器只认两个口子：`mountBoard(元素, spec)` 与 `board.select(值)`。所以你也可以不用它，自己写外层。

---

## 数据形状

`meta.family` 标了该组件吃哪种结构。**同类组件数据结构一致，可以互换。**

| family | 结构 | 组件 |
|---|---|---|
| `series` | `series: [{ label, points: [{x, y}] }]` | 折线、面积、堆叠面积、散点、气泡、平行坐标、雷达 |
| `category` | `categories: [名称]` + `series: [{ values: [数] }]` | 分组柱、堆叠柱、条形排行、帕累托 |
| `share` | `series: [{ points: [{label, value}] }]` | 饼、环 |
| `matrix` | `x_labels` + `y_labels` + `values: [[数]]` | 热力矩阵 |
| `grid` | `nx` + `ny` + `values: [数]`（行主序） | 等值线场、等距曲面 |
| `distribution` | `series: [{ points: [{min,q1,med,q3,max}] }]` | 箱线 |
| `bridge` | `items: [{label, value, type}]` | 瀑布 |
| `flow` | `nodes: [{id,label,layer}]` + `links: [{from,to,value}]` | 桑基 |
| `graph` | `nodes: [{id,label,x,y}]` + `links: [{from,to}]` | 网络关系 |
| `interval` | `lanes: [{id,label}]` + `bars: [{lane,start,end}]` | 甘特轨道 |
| `hierarchy` | `children: [{label, value}]` | 矩形树 |
| `stage` | `steps: [{label, value}]` | 漏斗 |
| `scalar` | `value` + `min` + `max` | 仪表 |

三个最容易踩的点：

1. **`series` 的 `points[].x` 必须单调递增。** 回折的折线会被连成乱线。
2. **`category` 的 `values` 长度必须等于 `categories` 长度。** 不等会缺柱或错位。
3. **`values` 是一维数组的地方（grid），长度必须正好 `nx × ny`。** 少一个就整体错行。

---

## 变量插值

文本组件的所有文案字段都支持 `{{name}}` 占位，值从 `spec.vars` 取，支持下钻：

```js
{
  canvas: 'hero-split',
  vars: { year: 2026, span: '近四年', cond: { label: '基准情景' } },
  slots: {
    head: [{ type: 'text.heading', title: '{{year}} 年观测汇总', sub: '{{span}}的合成数据，{{cond.label}}' }],
  },
}
```

- `{{year}}` 取顶层，`{{cond.label}}` 按点号下钻。
- 取不到值时**不会被静默吞掉**：占位符原样留在文字里，同时画布底部出现一条「未解析变量：xxx」的提示。看到这条提示就是 `vars` 少了键。
- 若某个对象整体缺席、但希望给一句替身文案，在 `vars` 里放 `<对象名>.__missing`，该对象下所有取不到的值都落在这句话上（条件联动就是这么用的）。
- 图表组件不支持插值，标签请直接写死。

---

## 条件联动：选条件 → 换数据 → 换结论 → 图文同步

画布上放一个条件选择器，用户切换后图、指标、解释一起变。**通用联动能力由拼装器提供，某道题的数据与结论属于本次动画配置**：库不知道你选的是温度还是预算，也不知道结论怎么算。

```js
import { mountBoard } from './assemble.js';

const board = mountBoard(stage, {
  canvas: 'hero-split',
  link: {
    id: 'temperature',              // 条件名，同时是 vars 里的键
    label: '环境温度',               // 选择器上显示的名字
    value: 30,                      // 初始值，缺省取 options[0]
    missing: '该条件下暂无预先分析的结论',
    options: [
      {
        value: 30, label: '30 ℃',
        result: { value: 4, explain: '温度偏低，读数平稳' },   // 预先分析好的结论
        patch: { slots: { figure: [/* 这个条件下的图数据 */] } },
      },
      { value: 40, label: '40 ℃', result: { value: 8, explain: '温度升高，读数翻倍' },
        patch: { slots: { figure: [/* … */] } } },
      { value: 50, label: '50 ℃',
        patch: { slots: { figure: [/* 50 ℃ 的图数据 */] } } },  // 没给 result：文案会落到 link.missing
    ],
  },
  slots: {
    head: [{ type: 'text.heading', title: '{{temperature}} ℃ 下的读数' }],
    figure: [/* 基准图，供显式共用该槽位的条件使用 */],
    text: [
      { type: 'text.kpi', label: '结果', value: '{{result.value}}' },
      { type: 'text.note', text: '{{result.explain}}' },
    ],
  },
});
```

### 契约

| 字段 | 位置 | 说明 |
|---|---|---|
| `id` | `link` | 条件名。值会写进 `vars[id]`（短写法 `{{load}}`），另给对象 `vars.cond`（`{{cond.label}}`、`{{cond.value}}`） |
| `value` | `link` | 初始选中值，缺省取第一个 option |
| `missing` | `link` | 当前条件没有 `result` 时，`{{result.*}}` 统一显示这句话 |
| `options[].value` | option | 条件值，字符串或数字；比较时按字符串比，`30` 与 `'30'` 视为同一个 |
| `options[].label` | option | 选择器上的文字 |
| `options[].result` | option | 该条件对应的结论对象，整体可从 `{{result.xxx}}` 取 |
| `options[].vars` | option | 只在该条件下生效的变量，与 `link.vars`、`spec.vars` 依次合并 |
| `options[].patch` | option | 该条件下的局部 spec：`patch.slots` 按槽位整体替换，其余键覆盖顶层（可换 `canvas`） |
| `options[].sharedSlots` | option | 本条件明确复用基准数据的图槽位 ID 数组，例如 `['figure']` |
| `options[].match` | option | 图元点选的显式映射：`{ '类别名': value, 3: value }` |
| `ui` | `link` | `false` 时不出内置选择器，只留 `board.select(v)` 这条 API |

只要某个条件通过 `patch.slots` 覆盖了图槽位，使用该槽位的其他条件就要提供自己的数据，或通过 `sharedSlots` 明确复用基准图。缺少两者会返回 `COND_SLOT_DATA_MISSING`。所有条件都使用同一份图数据时，直接定义在基准 `slots` 中即可。

### 图元点选

图上点一下就切条件，靠两件事：

1. 图表 `meta.interact` 里有 `pick-*`（`pick-point` / `pick-category` / `pick-slice` / `pick-node`）。
2. 条件选项能对得上点中的东西。

优先使用 `option.match` 的显式映射。否则图元值或标签须唯一匹配某个 `option.value`。只有唯一匹配的图元可点选，其余图元保留读数。整张图仅用于读数时，在组件上设置 `pick: false`。图元下标仅在显式配置 `match` 时使用。

例：柱状图点「情景乙」那根柱，选中标签就是 `情景乙`，`option.value` 写成 `'情景乙'` 即可对上。

### 运行时 API

```js
board.state                    // 当前条件值
board.select(40)               // 切条件；返回 Promise<{ ok, spec, result, errors? }>
board.update(nextSpec)         // 换整套 spec / 换画布；返回同样的结构
board.validate(spec?)          // 手工复校，缺参数时校当前合成结果
```

- **切换失败不会打坏画面**：新条件下数据不合法时，保留上一次渲染，画布底部给出失败原因，`select()` 返回 `ok: false`。
- 连点不会交叉：多次 `select` 串行执行，最后一次生效。
- 想接自己的埋点，`mountBoard(host, spec, { onState: ({ value, result }) => {} })`。

### 什么不该放进 link

- **不要放自然语言推理**。`result` 是预先算好的结论，或者由分析侧提供一个明确的、可执行的规则先算完再喂进来。把一句话结论当公式用，得到的数字不可信。
- **不要指望库替你算连续参数**。离散选项够用；要连续变化，调用方自己算好每个档位的数据，写成 options。

---

## 内联产物：只带用得到的

不内联时引 `assemble.js` 就够了。要产出单文件或体积敏感时，走 `assemble.core.js`，自己注入组件表：

```js
import './board.css';
import { createAssembler } from './assemble.core.js';
import { createRenderChart } from './charts/render.js';
import line from './charts/line.js';
import heading from './texts/heading.js';
import note from './texts/note.js';
import kpi from './texts/kpi.js';
import { canvas } from './canvases/full-figure.js';

const charts = { 'chart.line': line };
const texts = { 'text.heading': heading, 'text.note': note, 'text.kpi': kpi };

const renderChart = createRenderChart(charts);
const { mountBoard } = createAssembler({
  canvases: [canvas],
  charts,
  texts,
  renderChart,
  renderText: (spec, ctx) => texts[spec.type](spec, ctx),
});

mountBoard(document.getElementById('stage'), spec);
```

完整可运行的例子见 `example-inline.html`：只带画布、一个图组件、两个文本组件，不含 `catalog.js`。

**必带（约 44 KB 未压缩）**：`board.css`、`assemble.core.js`、`charts/_kit.js`、`charts/render.js`、`texts/_kit.js`、选中的 `canvases/<id>.js`。

**按需带**：

- 每个用到的 `charts/<name>.js`（约 2 KB）或 `texts/<name>.js`（约 1 KB）。
- 若用到这九种图之一，额外带 `charts/_family.js`（约 6 KB）：`line`、`area`、`areaStack`、`bar`、`barStack`、`scatter`、`bubble`、`pie`、`donut`。
- 用到 `text.kpiRow` 时额外带 `texts/kpi.js`。

不要带 `catalog.js`、`assemble.js`、`charts/index.js`、`texts/index.js`、`canvases/index.js`——它们是聚合层，一引就把 45 个组件全拉进来。

---

## 报错对照

拼装失败时画布位置会显示红色卡片，列出全部错误，不会只报第一条。运行期（`select` / `update`）失败不换画面，只在底部提示。

| code | 含义 | 怎么改 |
|---|---|---|
| `UNKNOWN_CANVAS` | 画布 id 不存在 | 查 `canvases/index.js` |
| `UNKNOWN_SLOT` | `slots` 里有画布没有的键 | 对照画布顶部槽位注释 |
| `SLOT_UNDERFLOW` | 该槽位组件少于下限 | 补组件 |
| `SLOT_OVERFLOW` | 超过上限 | 拆到别的槽位，或换画布 |
| `MISSING_TYPE` | 组件没有 `type` | 补上 |
| `UNKNOWN_WIDGET` | `type` 未注册 | 内联时忘了带该组件文件 |
| `SLOT_TYPE_MISMATCH` | 槽位不接受该类型 | 看画布的 `可放` 白名单 |
| `SLOT_NOT_IN_GRID` | 画布自身栅格缺区域 | 模板 bug，不是你的数据问题 |
| `ROW_UNKNOWN_SLOT` | flow 画布的 `flow.rows` 引用了不存在的槽位 | 模板 bug，不是你的数据问题 |
| `MISSING_REQ` | 组件缺必填字段 | 看该组件 `meta.req`，字段名就在错误里 |
| `SERIES_EMPTY` / `VALUES_NOT_ARRAY` / `POINTS_NOT_ARRAY` | 数据形状不对 | 照 `meta.example` 抄结构 |
| `CATEGORY_LENGTH_MISMATCH` | `values` 长度 ≠ `categories` | 补齐或删掉多出的类别 |
| `X_NOT_MONOTONIC` | 折线/面积的 x 不递增 | 排序后再给 |
| `AXIS_LENGTH_MISMATCH` | 雷达/平行的 `values` 与 `axes` 不等长 | 逐个对齐 |
| `GRID_LENGTH_MISMATCH` | `values` 不等于 `nx × ny` | 按行主序补满 |
| `LINK_FROM_UNKNOWN` / `LINK_TO_UNKNOWN` | 连线的端点不是已声明节点 | 先声明 nodes |
| `BAR_LANE_UNKNOWN` | 甘特条挂在不存在的轨道上 | 对齐 `lane` 与 `lanes[].id` |
| `LIMIT_EXCEEDED` | 数量超出 `meta.limits` | 看组件契约 |
| `PICK_UNMAPPED` | 显式 `match` 的目标未登记为条件 | 使用已登记的 `option.value` |
| `COND_SLOT_DATA_MISSING` | 当前条件缺少会随条件变化的图槽位 | 补 `patch.slots`，或在确实共用数据时声明 `sharedSlots` |
| `COND_UNKNOWN` | `select(v)` 的 v 不在 options 里 | 先查 `board.link.options` |
| `NO_LINK` | 这块画布没声明 `link` | 先加 `link` |

数据层错误（`MISSING_REQ` 及其后）来自 `charts/_check.js`，与 `node scan.mjs` 用的是同一套规则——运行时报的错和自检报的错不会互相打架。

---

## 硬性约束

1. **尺寸由画布定，组件不认宽高。** 别给组件传 `width`、`height`、`style`，槽位已声明 `size` 档（`xs`/`sm`/`md`/`lg`/`xl`），组件自己切密度。
2. **不猜缺省值。** `req` 里的键必须给，`opt` 里的不给就走默认。缺 `req` 现在会报 `MISSING_REQ` 并拦住渲染，不会画成空白图。
3. **白板性只约束库自带的示例。** 你填的真实数据里出现什么词都正常，运行时不做检查。
4. **契约不符不渲染。** 没有「尽力渲染」这回事，错误会被明确列出来。更新（`update` / `select`）同样要过校验，坏了就保持上一帧并报错。
5. **拖动不能重画整张图。** 各档位只改 `mark`，别改 `series`；否则游标一动就是整块重绘，看着像在跳。这条有回归守着：`probe.mjs` 会读 svg 的重绘计数。
6. **动画不能是可见性的前提。** 所有生长类动效都在结束后显式清除，并有定时兜底；即使 `prefers-reduced-motion` 或 rAF 不跑，内容也保持可见、数字也停在终值。

---

## 加一个新组件

1. 在 `charts/` 或 `texts/` 放一个单文件：`export const meta = {...}` 加 `export default 渲染函数`。
2. 图表渲染函数签名是 `(g, o) => {}`，`o = { spec, w, h, size, host, svg }`，在 `g` 里画 SVG 节点。
3. 文本渲染函数签名是 `(spec, ctx) => Node`，返回一个 DOM 节点。
4. 在对应的 `index.js` 补一行 `import` 和 `MODS` 一项。
5. 跑 `node scan.mjs`，会检查 meta 键是否齐全、example 是否覆盖 `req`、示例有没有禁用词。
