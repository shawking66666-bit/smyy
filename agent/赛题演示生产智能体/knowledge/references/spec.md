# 数模演易 · 五文件夹内容制作规范（Case Content Spec）

> 用途：把本文件完整发给 AI，即可为任一赛题（p1…p11）批量产出**风格与现有 p2 / p4 / p5 / p8 完全一致**的五组内容文件。
> 参考实现：`public/cases/p5`（2026 CUMCM E 题 · SEM 广告投放策略优化），五个文件夹均已落地且互相对齐。
> 适用任务表述示例：「按《五文件夹内容制作规范》为 pX 赛题制作 animation / code / guide / result / replay 全套文件」。
> 五个文件夹各自的产物各不相同，但共享同一套视觉语言、文案纪律与数值纪律——本文逐文件夹给出 UI 参数、文件结构、参考实现、内容规范、踩坑与自检清单；replay（复现页）已有独立文档《数模复现页制作规范_v1.md》，本文在 §6 说明它与其余四文件夹的衔接。

---

## 0. 总览：五个文件夹的职责与文件清单

每个赛题在 `public/cases/<pX>/` 下固定有五个文件夹，产物与职责如下：

| 文件夹 | 产物 | 职责 | 是否被 replay 引用 |
|---|---|---|---|
| `animation/` | 5 份单文件 HTML（幕式动画） | 赛题分析可视化演示，逐幕讲解建模思路 | 是（iframe 挂载，见 §6） |
| `code/` | 1 份 Python 主程序 | 可复算的建模代码，输出 result 表格 | 是（复现页代码卡 + 论文附录） |
| `guide/` | 1 份 HTML 实训指导书 | 面向学生的分章实训要点 | 否（独立交付物） |
| `result/` | 1 份论文初稿 HTML + 1 份支撑材料清单 MD | 论文骨架 + 成果交付清单 | 是（复现页论文抽屉） |
| `replay/` | 1 份单文件复现页 HTML | 落地即播放完整解题复盘 | —（汇总入口） |

### 0.1 命名约定（**严格照此，不要生成冗余副本**）

各文件夹的**规范文件名**只有一个，不要同时生成带 `_01_` 的副本（历史仓库里 `p5_sem_code_01_v15.py` 与 `p5_sem_code_v15.py` 同内容并存是旧流程残留，新产出只留无 `_01_` 的一个）：

```
public/cases/<pX>/
├─ animation/
│   ├─ 01_全局问题分析.html      # 全局分析（p4/p8 命名为 01_全局分析.html）
│   ├─ 02_问题一分析.html        # 问题一（p4/p8 命名为 02_问题一_xxx.html，带副标题）
│   ├─ 03_问题二分析.html
│   ├─ 04_问题三分析.html
│   └─ 05_问题四分析.html
├─ code/
│   └─ <slug>_code_v<N>.py       # 例：p5_sem-ad-optimization_code_v15.py
├─ guide/
│   └─ <slug>_guide_v<N>.html    # 例：p5_sem-ad-optimization_guide_v15.html
├─ result/
│   ├─ <slug>_result_v<N>.html   # 论文初稿（静态文稿）
│   └─ <slug>_result_02_v<N>.md  # 支撑材料清单
└─ replay/
    └─ <slug>_replay_v<N>.html   # 复现页（见《数模复现页制作规范_v1.md》）
```

- `<pX>` = 题号（p1…p11）。
- `<slug>` = 英文短横线文件名，全小写，如 `sem-ad-optimization` / `case-p2` / `case-p4` / `case-p8`。**同一赛题五个文件夹的 `<slug>` 必须一致**，否则 replay 的 `ANIM_FILES` 映射与产物卡片对不上。
- 动画文件名用中文 `NN_标题.html` 而非英文 slug——replay 内联五幕直接以这些中文标题作 `data-act-title`（见 §6.1），这是历史约定，沿用不改。
- `<N>` = 版本号，从既有最新版本 +1。

### 0.2 共享视觉语言（五个文件夹统一的基础色板）

除 replay 自带一套青绿主色外，animation / guide / result 共用一套派生色板，确保同一赛题五个文件打开时色感一致：

```css
/* animation 用（最完整，含图表语义色） */
:root{
  --bg:#f3fafa; --card:#ffffff; --line:#d9e9e9; --line2:#eaf4f4;
  --ink:#0b2e36; --ink2:#3d6570; --muted:#57727c;
  --teal:#12a594; --teal-d:#0b6e68; --blue:#146c87; --cyan:#1e9fc4;
  --gold:#e0a04a; --gold-d:#8a6313; --warn:#b8543a; --warn-bg:#fbf0ec;
  --sh:0 1px 2px rgba(11,46,54,.05),0 8px 24px rgba(11,46,54,.06);
  --r:12px; color-scheme:light;
}
/* guide / result 用（同主色，去掉图表语义色） */
:root{
  --ink:#0B2E36; --sub:#4A6572; --line:#E2EAEE; --bg:#F4F8FA;
  --brand:#1E6FA8; --brand2:#12A594; --note:#FFF8E6; --note-b:#F0C36D;
}
```

- 主色锚点始终是 `--teal-d:#0b6e68`（深青）/ `--teal:#12a594`（青绿）/ `--cyan:#1e9fc4`（青蓝）。
- 渐变统一 `linear-gradient(120deg,#0B2E36,#1E6FA8)`（header/顶栏）或 `linear-gradient(120deg,#12A594,#1E9FC4)`（强调按钮）。
- 字体统一 `15px/1.72 "Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,-apple-system,sans-serif`；代码字体 `"SFMono-Regular",Consolas,monospace`。

### 0.3 共享内容纪律（五个文件夹全部适用）

1. **语气**：正常技术书面语；句子完整、允许长句、信息密度优先；专业术语直接用（饱和响应、KKT、CVaR、四象限）。禁：口语词（搞定/跑通/翻车）、反问句设问句、AI 套话（赋能/助力/深度融合/显著/综上所述）、通篇加粗、结尾升华段。
2. **数字纪律**：所有数字必须来自题目数据、附件实算或可复算；不确定的一律不写具体值，写区间或「见运行结果」；**不臆造**结果文件内容、不臆造论文页数/图表数（论文初稿若未真正成稿，页数与图数写占位说明而非编造）。
3. **禁词**：妥协、退而求其次、没有别的选择、只能这样。
4. **无 AI 交互暗示**：任何交付文件里都不要出现「可继续在平台上与 AI 交互修改 / 让 AI 改摘要 / 换模型再试」这类暗示平台交互的文案；五个文件夹都是**静态交付物**，交互只在 replay 内部发生（且 replay 本身也已禁 AI 交互，见《复现页制作规范》§0）。
5. **数据通道**：动画与论文里出现的「实算值」必须同源——以脚本 `code/` 跑出的 `result*.xlsx` 为准，不得各写一套数字。

### 0.3.1 数字纪律双模式（v2.10.0 分工改造）

数字纪律按输入形态分两种模式，纪律强度相同、数字来源不同：

| 模式 | 触发条件 | 数字来源 | data.json 写法 |
|---|---|---|---|
| **独立实算模式** | 本地演练，无 `RESULTS_SOURCE` | `_stage/code/` 实算脚本跑真实附件（现行纪律，§1.6 不变） | 每键标 `channel`（cite/data/derived）与来源 |
| **RUN 导入模式** | 平台注入 `RESULTS_SOURCE`（论文智能体 RUN 目录，只读） | `tools/import_results.py` 校验导入的 `_stage/imported/` 证据池：`数据/` 文本数值 + `论文/paper_trace.yaml` claims 的 `value` | 每键 `value` 取自证据池，`source` 标 RUN 相对路径（如 `数据/结果.csv`），`channel` 沿用三通道；**数字零现算** |

两种模式下动画上屏数字都必须能在 `data.json` 找到来源键（游离数字判错）、无示意词、无 inferred 上屏——这部分纪律（§1.6 / §9.1）不因模式而放松。导入模式额外由 `verify.py` 的 `check_import_provenance` 把关：`data.json` 全部数值 ⊆ RUN 证据池；`code/`、`result/` 与 RUN 产物哈希一致（搬运未改写）。输入契约见 `agent-io-spec.md` §2.5。

---

## 1. animation（赛题分析动画）

### 1.1 成品规格（一句话）

**5 份单文件自包含 HTML**（仅 HTML5 + CSS3 + 原生 JS，零依赖、零外链、零构建），每份是一个**幕式（scene）可视化讲解**：顶部固定栏显示当前幕标题，底部固定导航栏用「上一幕 / 圆点 / 下一幕 / 页码」切换，滚轮到边缘翻幕，键盘方向键也能翻；图表全部用**手写 SVG**（`document.createElementNS`），数字用 `requestAnimationFrame` 缓动滚动，描边动画用 `stroke-dashoffset`，并提供 `body.reduce` 动效总开关（刻意不查 `prefers-reduced-motion`，理由见《复现页制作规范》§5）。

五份文件按讲解层级对应：

| 文件 | 讲解对象 |
|---|---|
| `01_全局问题分析.html` | 题面背景、三附件 ↔ 四问的对应、全局结构性事实 |
| `02_问题一分析.html` … `05_问题四分析.html` | 各问的建模思路 + 可交互演示（滑块 / 药丸 / 热点拨参看结论） |

### 1.2 关键结构（HTML 骨架）

```html
<header class="topbar">
  <div class="brand">数模演易 · <i>赛题分析动画</i></div>
  <div class="scene-title" id="scTitle">加载中</div>      <!-- 当前幕 data-title -->
  <div class="tools">
    <button class="tbtn" id="btnFx">动效 开</button>        <!-- 动效总开关 -->
    <button class="tbtn" id="btnReplay">重播</button>
  </div>
</header>
<main id="stage">
  <section class="scene" id="s1" data-title="一 · 题面与数据规模"> … </section>
  <section class="scene" id="s2" data-title="二 · 三张附件与四个问题的对应"> … </section>
  <!-- 更多 scene；每个 scene 内部用 .wrap 居中容器，子元素挂 .stg 做逐拍露出 -->
</main>
<div class="navbar">
  <button class="nb" id="btnPrev" title="上一幕">‹</button>
  <div id="dots"></div>
  <button class="nb" id="btnNext" title="下一幕">›</button>
  <div class="pageind"><b id="pgNow">1</b> / <span id="pgAll">1</span></div>
</div>
<div id="tip"></div>      <!-- 悬浮提示（hover 热点时显示） -->
```

结构要点：

- `#stage`：`position:fixed; top:56px; bottom:76px; overflow:hidden`——顶栏 56px、底栏 76px 之外的区域。
- `.scene`：`position:absolute; inset:0; opacity:0; visibility:hidden; transform:translateY(22px) scale(.994)`；加 `.active` 后显现。切幕靠增删 `.active`，**不要**用 `display:none` 切换（会让内部 SVG 量不到尺寸）。
- `.scene` 内部用 `<div class="wrap">`（max-width:1180px 居中）装内容；需要「逐拍露出」的元素挂 `.stg` 类，进场时加 `.in`。
- 数据全部内联进 `<script>` 顶部的 `const DATA = {...}`（见 §1.4），**不**发任何 fetch。

#### 1.2.1 每幕最小构成（丰富度硬要求）

页面单调是硬伤。每幕必须用 shell 内联的组件库搭出「文字层 → 数据层 → 证据层 → 结论层」四层结构，禁止整幕只有「标题 + 一段 `panel` 文字 + 一个 `note`」的贫瘠构成。**每幕至少包含下列要素中的 5 类**：

| 层 | 必用组件 | 说明 |
|---|---|---|
| 文字层 | `.kicker` + `h1>small` + `.lead` | 眉题（模块编号/英文）、主标题+一句副题、2–4 句导语；题面引文用 `.quote` 块，重点词用 `.hl` / `.hl-t` |
| 数据层 | `.grid4` + `.kpi`（或 `table.tb`） | 关键规模/口径指标做成 KPI 卡（`.kpi .k` 标签 + `.v` 数值 + `u` 单位）；多维对照用 `table.tb`（`th` 表头 + `td.num` 右对齐数字 + `tr.on` 高亮行），表下必挂 `.note` 或 `.small` 说明口径 |
| 证据层 | `.canvasbox`（图）或 `.card`（联动控制） | 图表一律放 `.canvasbox`，`cvtop .ct` 图题 + `.legend` 图例；与图/表/读数联动的控制（滑块/药丸/热点）放 `.card`，`h3>em` 写作用于图的操作说明（措辞纪律见下） |
| 结论层 | `.note`（或 `.note.w`） | 本幕定量结论 + 与下一幕的衔接，必须数据驱动 |

辅助组件按需取用：`.badge`（p/q/w/n 四色徽标，标注通道或问题归属）、`.ctl`（控制条：标签+滑块/药丸+读数+hint）、`.formula`（公式块，深底青字）、`.mx`（可点选矩阵）、`.grid2/.grid3`（分栏，优先于裸 grid）、`.hint`（操作提示）。`.card h3` 必须带 `em` 说明位；裸 `<div style="font-weight:600">` 之类的内联样式凑合写法不允许。

**交互措辞纪律（硬要求）**：用户可见文案（标题、徽标、em、hint、note、图题、图例）禁止出现「可交互 / 交互 / 交互式 / 演示 / 播放器 / 试算 / 控件」等元描述词——这些词暴露了实现机制而不是内容本身。徽标标注内容属性（如「灵敏度」「流程」「判据」），不标注「交互」。交互必须作用于同一卡片内的图/表/读数并产生可见联动；em 与 hint 一律写成作用于图的动作与效果，格式为「动作 + 图上可见的变化」，如「拖动滑块改变示向度误差档位，下方读数与右图曲线随之更新」「点击行，图上高亮对应站点」，禁止写成「支持步进与自动播放」这类能力清单式表述。JS/CSS 注释不受此限。

### 1.3 关键 CSS（随 shell 内联，照抄类名）

完整组件库已内联进 `animation-shell.html` 的 `<style>`（与 p5 参考实现 `01_全局问题分析.html` 逐类一致）：文字层 `.kicker/.lead/.quote/.hl/.hl-t/.small`、容器 `.card/.panel/.canvasbox/.cvtop/.legend/.ctl/.formula/.note/.hint/.badge/.mx`、数据件 `.kpi/table.tb/.pill(s)/.kpi .v`、栅格 `.grid2/.grid3/.grid4/.flexrow`、滑块 `.sl/.slab/.readout/.slticks`、导航 `.topbar/.navbar/.dot/.pageind/#prog/#tip`、入场 `.stg/.grow/.growx/.draw/.fadein` 与 `body.reduce` 总开关。生成页**不得另起炉灶重写这些样式**，只允许追加 `ix-` 前缀的页面私有构件 CSS。

引擎保留的历史兼容名：`.panel`（=card）、`.grid`（栅格）、`.slab/.readout`（mkSlider 输出）——新页优先用 `card/grid2`。

### 1.4 核心引擎函数（参考实现，照抄签名与行为）

```js
const NS="http://www.w3.org/2000/svg";
function el(t,a){const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);return e;}
function txt(x,y,s,a){const t=el("text",Object.assign({x,y},a||{}));t.textContent=s;return t;}
function esc(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
function fmtInt(v){return Number(v).toLocaleString("en-US");}
function pct(v,d){return v==null?"—":(v*100).toFixed(d==null?1:d)+"%";}
function clear(id){const e=document.getElementById(id);if(e)e.innerHTML="";}

/* 悬浮提示：热点 hover 时定位显示 */
function tipShow(html,x,y){ /* 设置 #tip 内容+位置，靠窗口边界翻转 */ }
function tipHide(){ tipEl.classList.remove("on"); }
function bindTip(node,build){ node.setAttribute("class",(node.getAttribute("class")||"")+" hit");
  node.addEventListener("mouseenter",e=>tipShow(build(),e.clientX,e.clientY)); /* +mousemove/leave */ }

/* 数值滚动：从 0 缓动到目标。动效关闭或不支持 rAF 时直接落位 */
function countUp(node,target,opt){
  opt=opt||{}; const dur=opt.dur||760, dec=opt.dec==null?0:opt.dec;
  const fmt=opt.fmt||function(v){return Number(v).toLocaleString("en-US",
    {minimumFractionDigits:dec,maximumFractionDigits:dec});};
  const reduce=document.body.classList.contains("reduce");
  if(reduce||typeof requestAnimationFrame!=="function"){ node.textContent=fmt(target); return; }
  let t0=null;
  function step(ts){ if(t0===null)t0=ts; const p=Math.min(1,(ts-t0)/dur);
    node.textContent=fmt(target*(1-Math.pow(1-p,3)));
    if(p<1) requestAnimationFrame(step); else node.textContent=fmt(target); }
  node.textContent=fmt(0); requestAnimationFrame(step);
}

/* 连续滑块：档位由 DATA 预先算定，onChange 只做查表与重绘 */
function mkSlider(boxId,opt,onChange){
  /* 用 setAttribute 写 type/min/max/step/value（便于无头校验脚本按 input[type=range] 驱动），
     oninput → 重算 readout + onChange(v)；返回 input 节点 */
}

/* 入场动画：给节点挂动画类；动效关闭时直接返回原节点 */
function anim(node,kind){ if(!node) return node;
  if(document.body.classList.contains("reduce")) return node;
  node.setAttribute("class",(node.getAttribute("class")||"")+" "+kind); return node; }
function animDraw(path,len){ if(document.body.classList.contains("reduce")) return path;
  path.style.setProperty("--len",len||1200); path.setAttribute("stroke-dasharray",len||1200);
  return anim(path,"draw"); }

/* 药丸切换（分类/视角切换按钮组） */
function mkPills(boxId,labels,onPick){ /* 生成按钮，首个 .on，点击切换并回调 onPick(i,lab) */ }
```

配套状态与切幕逻辑（照此命名）：

```js
var SCENES=[].slice.call(document.querySelectorAll('#stage .scene'));
var N=SCENES.length, cur=0, auto=false;
function goTo(i){ i=Math.max(0,Math.min(N-1,i)); /* 切换 .active、更新 scTitle/dots/pgNow/prog */ }
function setReduce(v){ document.body.classList.toggle('reduce',v); /* 切换 btnFx 文案；reduce 时移除 .stg */ }
function boot(){ /* 生成 dots、绑定 btnNext/btnPrev/btnReplay/btnFx、键盘方向键、滚轮边缘翻幕，最后 setReduce(false); goTo(0) */ }
boot();
```

### 1.5 交互演示要求（可拖动滑块 / 药丸切换 / 热点悬停）

交互演示是 animation 的**加分项**：尤其 `02_…05_`（各问分析）每份应至少包含一个可交互组件，让用户「亲手拨动参数看结论随之变化」，而不是纯被动播放。交互是**叠加**在幕式播放之上——不取代翻幕导航（顶栏 / 底栏 / 圆点 / 方向键仍可用），只是让当前幕的内容可被用户主动探索。引擎已沉淀三类交互原语，照抄 `mkSlider` / `mkPills` / `bindTip` 的签名与行为即可，不要自造控件或引第三方库。

**三类受支持原语**

- **可拖动滑块 `mkSlider(boxId,opt,onChange)`** — 连续参数扫描（分类强度 `strength` 0→1、阈值、权重、占比）。`opt={min,max,step,value,label,readout,ticks}`；`value`（初始档位）必须来自 `DATA`；`onChange(v)` 只做「查表 + 重绘」，绝不现场跑模型算业务结论。`input` 用 `setAttribute('type','range')` + `setAttribute('value',v)` 同步当前值（见 §1.8 坑 3）；样式用 `input.sl` / `.slider`（CSS 见 §1.3）；`oninput` 实时刷新 `readout` 数字与图表。
- **药丸切换 `mkPills(boxId,labels,onPick)`** — 离散分类 / 视角互斥切换（如「全部 / 问题一…四」、排序维度、监测指标）。首个 `.on`，点击切高亮并回调 `onPick(i,lab)`；回调内只重绘当前视图。
- **热点悬停 `bindTip(node,build)`** — 给 SVG 节点 / 柱 / 点挂 `.hit` 类 + `mouseenter/mousemove/leave` 监听，`hover` 时由固定浮窗 `#tip`（`pointer-events:none`）显示数据驱动说明。`bindTip` 不拦截鼠标、不影响翻幕。

**参考实现（滑块驱动图表，grounded in p5 `01_全局问题分析.html`）**

```js
/* 滑块扫描「分类强度 strength」，每个档位的结果预存在 DATA.sweep 里 */
mkSlider("ctlBox",{
  min:0, max:1, step:0.05,
  value:DATA.sweepDefault,                // 初始档位来自 DATA，不硬编码
  label:function(v){ return "分类强度 "; },
  readout:function(v){ return v.toFixed(2); },
  ticks:[0,0.25,0.5,0.75,1]
}, function(v){
  var d = DATA.sweep[ Math.round(v/0.05) ];   // 查表，不现算业务结论
  redrawChart(d);                              // 只重绘展示层
  document.getElementById("readoutNum").textContent = d.headline;
});
```

**交互设计纪律**

1. **档位全部预置在 `DATA`**：滑块 `min/max/step/value`、药丸 `labels`、热点 `build()` 的输入，都来自 `const DATA`，禁止在脚本里硬编码初始档位或现场算结论（与 §1.6 数据通道一致）。`DATA.sweep` 这类「多档结果表」由 `code/` 或离线预先算好，动画只查不算。
2. **`onChange` / `onPick` 只查表重绘**：交互改变的是展示层，业务结论在 `DATA` 里预存；拖滑块 = 换一张预存结果，不是现场建模。
3. **尊重 `body.reduce`**：动效关闭时滑块 / 药丸仍可操作，但数字与图形必须**即时落位**——`countUp` 在 reduce 分支直接 `fmt(target)`（见 §1.4）；图表重绘不要带 rAF 缓动延迟。保证关动效也能完整看清结论。
4. **键盘守卫**：方向键翻幕的 `keydown` 监听必须 `if(tag==='input'||tag==='textarea') return;`（引擎已如此）——焦点在滑块 / 输入框内时方向键只改数值，不触发翻幕，避免冲突。
5. **切幕重置交互状态**：交互组件放在 `.scene` 内部随场景显隐；`goTo(i)` 对当前幕重新初始化控件，初始值回 `DATA` 默认档位，不让上一幕的滑块值泄漏到下一幕。
6. **原生、可访问**：滑块用原生 `input[type=range]`（自带键盘 / 读屏支持），不引第三方控件；药丸 / 热点点击与悬停热区 ≥ 控件尺寸且 `cursor:pointer` 明确。
7. **手势不冲突**：滑块是水平手势，与「滚轮到边缘翻幕」（竖向）天然不冲突；若某幕有竖向可滚内容，注意 `touch-action` 与滚轮守卫的边界即可。

**选型建议**：连续量（阈值 / 权重 / 占比）用滑块；互斥离散选项用药丸；局部数据点详情用热点。三者可同幕共存（滑块调阈值 + 药丸切指标 + 热点看某柱）。

### 1.6 数据通道与数值纪律（动画的硬约束）

- 所有展示数字集中在文件顶部 `const DATA = {...}`（JSON 字面量），页面逻辑只做查表与绘制，**不**在脚本里现算业务结论。
- 涉及「题面引文口径 vs 附件实算口径」的对照项（如关键词数、全年投入），两个值都要显式给出，并标注 `same:true/false`，不一致时在文案中声明「本演示以附件实测为准」。
- 图表（折线/柱状/矩阵/散点）全部 `document.createElementNS` 手写 SVG，**不**引 D3/ECharts/任何 CDN；坐标、刻度、配色用 §0.2 色板。
- 交互元素（滑块 `input[type=range]`、药丸 `.pill`）的初始档位必须来自 `DATA` 预置，拖动的 `onChange` 只重绘不重算业务结论。
- **渲染期查表 `lookup(key, fallback)`**：`assets/animation-shell.html` 与 `assets/replay-shell.html` 均已内置 `function lookup(key, fallback)`，交互态数值（滑块 readout、图表标注、结论文案）一律 `lookup('key')` 取 `DATA`/`data.json`，**禁止**在静态文案或重绘逻辑里写死 `DATA` 之外的字面量数字。`verify.py` §9.1 会扫描「上屏游离数字」与「示意词」，无来源的数字判错（见 §9.1）。
- **`data.json` 接管数值真相**：动画与 replay 上屏的定量表述最终须能在 `__build__/_stage/data.json` 找到来源键（`cite`/`data`/`derived` 三通道之一）；`const DATA` 只是运行期内联镜像，不得凭空新增未登记的数字。

### 1.7 内容规范（每份动画）——**含硬性下限，由 `verify.py` 门禁实测**

1. 每份动画 **7–8 幕**（下限 6 幕），每幕聚焦一个子论点；首幕讲「这道题在问什么 / 数据长什么样」，末幕给「贯穿全题的关键判断」。
2. **每幕结构（缺一视为密度不足）**：`kicker` 小标签 → `h1` + `small` 主副标题 → `lead` 引段（150–260 字，交代本幕要回答什么）→ 两块以上内容（`.card` / `.tb` 表 / `canvasbox` 图 / `formula` 公式块 / `kpi` 组）→ `.note` 锚定结论（60–120 字）。
3. **正文密度下限**：单份动画去 `<script>`/`<style>` 后的可见正文 **≥ 2000 字**（精修版目标 3000–4500 字）。低于下限说明这一问没讲透，应补幕或补论据，而不是靠图形凑篇幅。
4. **交互深度下限**：单份动画 **≥ 5 处交互调用、覆盖 ≥ 3 类构件**（滑块 / 药丸 / 步进播放器 / 可点击图表 / 可点击表格 / 网格热力 / 多选开关）。`01_全局问题分析` 也要有交互，不是只有各问分析页才有。
5. 文案用中性陈述；演示说明性文字若非真实运行数据，用 `.note`（浅底虚线框）标注「演示说明」。
6. 不要出现「点击下一步继续」这类交互引导——动画是被动播放/翻看的讲解，不是对话；但**交互提示是允许的**（如「点选类别查看…」「拖动滑块切换档位」），它说明眼前这个控件能用。

### 1.7.1 交互深度基线（六类扩展构件）

`mkSlider` / `mkPills` / `bindTip` 三原语只能覆盖「拨参数看结论」这一种交互，不足以支撑「过程可追溯、明细可探索」。规范追加六类构件，**已固化为资产 `assets/animation-interactions.js` + 配套样式 `assets/animation-interactions.css`**，生成器直接读文件内联（CSS 进 `<style>`、JS 接在 `DATA` 段之后），不要每题重写：

| 构件 | 适用场景 | 关键约束 |
|---|---|---|
| `mkStep(boxId,{n,render,ms})` 步进播放器 | 逐件落位、逐次使用展开、逐件装箱等**有次序的过程** | 帧序列由 `_stage/code/` 预生成（如 `q2_curve` / `expand_C`），前端只按下标取帧 |
| `mkTable(id,{head,rows,onRow})` 可点击行表格 | 明细表（各类处置、两问对比、高危装备榜） | 单元可传 `{key,opt}` 走 `countUp`，数字仍溯源到 `DATA` |
| `mkHeat(id,{data,tip,onPick})` 可点击网格热力 | 二维分布（时间 × 频段占用、矩阵结构） | 二维数组由实算预生成；自检做法：格值之和应等于某个已知总量 |
| `mkCheck(boxId,items,onChange)` 多选开关 | 叠加 / 隐藏若干序列 | 只改显示层，不改 `DATA` |
| `hist(id,items,{onPick})` 可点击直方图 | 度数分布、幅度分布、组合分布 | 柱上点击回调回传 `(索引, 项)` |
| `curveChart(id,series,{xlabel})` 折线 | 灵敏度扫描轨迹、累计曲线 | 多条序列同图对比，末段斜率即边际收益 |

**交互不是装饰**：每处交互必须回答一个不交互就答不了的问题（例如「撤销是从第几步开始大量出现的」「若把上限设为零会怎样」「这一格里到底占了多少」）。凑不出这个问题的交互不应当做。

### 1.8 已踩的坑（制作时必须规避）

1. **scene 用 `display:none` 切换**：SVG 在隐藏态量不到尺寸，切换后图形错位。必须靠 `.active` 的 `opacity/visibility/transform` 切换。
2. **动效依赖 `prefers-reduced-motion`**：本机 Chromium 下该媒体查询会静默关掉教学动效，故一律用 `body.reduce` 类名总开关，不用媒体查询。
3. **滑块用字段赋值 `inp.type='range'`**：无头校验脚本按 `input[type=range]` 选择器驱动时读不到。必须用 `setAttribute('type','range')` + `setAttribute('value',v)` 同步当前值。
4. **`countUp` 在动效关闭分支直接落位**：`reduce` 或 `rAF` 不可用时必须 `node.textContent=fmt(target)`，否则数字停在 0。
5. **动画文件命名**：必须用 `NN_中文标题.html`（数字前缀 + 中文），与 replay 的 `ANIM_FILES` 映射键一致；不要改成英文 slug。
6. **`DATA` 与论文/结果数字不同源**：动画里写的实算值要和 `code/` 跑出的 `result*.xlsx` 对得上，不要各写一套。
7. **自定义绘图函数未清空容器**：药丸 / 滑块回调会反复调用同一个绘图函数，只 `appendChild` 会让新图叠加在旧图之后，用户看到的一直是第一张。无头 DOM 桩查不出（`querySelector` 恒取首个 `svg`），判据是「点每个药丸后该幕 `svg` 数恒为 1」。每个绘图函数开头必须 `clear2(id)` / `box.innerHTML=''`。
8. **交互所需的序列没有预生成**：步进播放器要逐帧、网格热力要逐格、扫描要逐档，这些都必须在 `_stage/code/` 里算好落 `derived` 通道，前端只查表。临时在 JS 里按公式推一遍，既违反数值纪律，也会与 `data.json` 失去同源。
9. **示意词是单字匹配**：`verify.py` 的 `ILLUST_WORDS` 含 `约` `估`，因此「限制」不能写成「约束 / 制约」，「测算」不能写成「评估 / 估计」，「偏少」不能写成「低估」，「按同一比例」不能写成「近似按比例」。写完先全文搜这几个字。
10. **读 KPI 终值要等缓动结束**：`countUp` 有约 1 秒缓动，浏览器验证里拖完滑块立刻读 `.kpi .v` 会读到动画中间态（甚至与前档相同，误判为「滑块无效」）。验证脚本须 `setTimeout` ≥1200 ms 再取值。

### 1.9 自检清单

- [ ] 断网可开（无外链请求）；提取内联 `<script>` 过 `node --check`。
- [ ] 5 份文件齐全，命名 `01_…05_`；`data-title` 每幕唯一。
- [ ] 顶栏 56px / 底栏 76px 固定；点圆点、方向键、滚轮边缘都能翻幕。
- [ ] `body.reduce` 开启后：所有 `.grow/.draw/.fadein` 动画禁用、数字直接落位、图形最终形态正确。
- [ ] 全部图表为手写 SVG，无 D3/ECharts/CDN。
- [ ] `DATA` 中口径对照项的 `same` 标记与文案一致；数字与 `code/` 产出同源。
- [ ] 含交互演示的幕：拖动滑块 `readout` 与图表同步更新；滑块初始档位来自 `DATA`（非硬编码）。
- [ ] 焦点在滑块 / 输入框内时方向键只改数值、不翻幕（键盘守卫生效，见 §1.5 纪律 4）。
- [ ] `body.reduce` 开启后滑块 / 数字即时落位，无动画延迟（见 §1.5 纪律 3）。
- [ ] 切幕后交互控件回到 `DATA` 默认档位，不串幕（见 §1.5 纪律 5）。
- [ ] **内容密度**：单份可见正文 ≥2000 字；每幕都有 `kicker` + `h1/small` + `lead` + `note`（见 §1.7）。
- [ ] **交互深度**：单份 ≥5 处交互调用、覆盖 ≥3 类构件；每处交互都对应一个不交互就答不了的问题（见 §1.7.1）。
- [ ] **重绘无叠加**：药丸 / 滑块逐个点过一遍，该幕 `svg` 数始终为 1（见 §1.8 坑 7）。
- [ ] **步进 / 网格有预生成序列**：播放器的每一帧、网格的每一格都来自 `data.json` 的 `derived` 键，前端不现算（见 §1.8 坑 8）。
- [ ] **无示意词**：全文搜过 `约` `估` 两个字，「限制」未写成「约束」、「测算」未写成「评估」（见 §1.8 坑 9）。

---

## 2. code（建模主程序 Python）

### 2.1 成品规格（一句话）

**1 份单文件 Python 主程序**，零额外依赖（只依赖标准库 + `openpyxl`，不引 numpy/scipy/sklearn），以 `python <slug>_code_v<N>.py` 为唯一入口，由 `main()` 按「问题一 → 问题四」的题面顺序串行调度四个互独立的 `qN_*` 求解函数、各自落盘 `result1.xlsx … result4.xlsx`；代码为**可解释、可复算**的建模口径，不过度调参，便于论文直接引用。

### 2.2 文件结构（自上而下，照此骨架）

```python
# -*- coding: utf-8 -*-
"""赛题名 · 建模主程序

程序入口与调度：`main()` 为唯一入口，按问题一→问题四的题面顺序串行调用四个互独立的 `qN_*` 求解函数，各函数独立落盘对应的 `resultN.xlsx`：
  问题一  ……
  问题二  ……
  问题三  ……
  问题四  ……

数据：附件1.xlsx（Sheet1…）
输出：result1.xlsx … result4.xlsx（字段与题面模板一致）

说明：
  * 只依赖 Python 标准库 + openpyxl，不需要 numpy / scipy / sklearn。
  * 每问先用真实数据做确定性计算，再落表；模型为可解释口径，便于复算与写论文。
  * 直接运行：  python <slug>_code_v<N>.py
"""

import os, sys, math, json, datetime, statistics
from collections import defaultdict
import openpyxl

# =====================================================================
# 0. 路径与常量
# =====================================================================
HERE = os.path.dirname(os.path.abspath(__file__))
INPUT_CANDIDATES = [os.path.join(HERE, '附件1.xlsx'), ... ]   # 多候选位置，便于任意目录运行
OUT_DIR = HERE

# 问题相关的常量 / 分类顺序 / 时间窗口 ...

# =====================================================================
# 1. 读取数据
# =====================================================================
def find_input(): ...        # 按 INPUT_CANDIDATES 找附件，找不到给明确报错
def load_data(path): ...     # 返回各 Sheet 的结构化数据

# =====================================================================
# 2. 工具函数
# =====================================================================
def _to_date(v): ...
def num(v): ...

# =====================================================================
# 3. 问题一 … 问题四 各自求解函数（qN_* 命名：N 对应题面问题编号；动词后缀按本赛题各问改名）
# =====================================================================
def q1_solve(...): ...
def q2_solve(...): ...
def q3_solve(...): ...
def q4_solve(...): ...

# =====================================================================
# 4. 写出结果
# =====================================================================
def _write_xlsx(name, header, rows): ...

# =====================================================================
# 5. 主入口
# =====================================================================
def main():
    path = sys.argv[1] if len(sys.argv) > 1 else find_input()
    s1, s2, s3 = load_data(path)
    ...
    r1 = q1_solve(...)
    r2 = q2_solve(...)
    r3 = q3_solve(...)
    r4 = q4_solve(...)
    print('\n全部完成：result1.xlsx … result4.xlsx 已写入 %s' % OUT_DIR)

if __name__ == '__main__':
    main()
```

### 2.3 结构约定

- **顶部 docstring** 必须写清：四问各自做什么、输入数据（`附件1.xlsx` 的 Sheet 含义）、输出文件、依赖与运行命令。这是学生与评委第一眼要看的。
- **分节用 `# ====` 下划线**分隔（约定：节号 + 空行 + 标题 + 空行 + `=====`），不要改成 `# ---` 或注释块，便于快速定位。
- **路径鲁棒**：`INPUT_CANDIDATES` 给多个候选位置（同目录、`./附件/`、上两级 `../附件/`、甚至题面约定目录），保证脚本放到任意目录都能找到数据；找不到时 `raise FileNotFoundError` 并给出明确提示。
- **每个问题一个 `qN_*` 函数**，参数显式传入（`day/unit/plan/kw/s1/s2/s3/ratio/strength` 等），返回结果或就地写出 xlsx；不要在全局变量里隐式传递状态。
- **`main()` 作为唯一入口，按问题一→问题四的题面顺序串行调用四个 `qN_*` 求解函数**，结尾 `print` 明确写出已落盘的文件名与目录。
- 可调先验（如分类强度 `strength=0.5`）作为 `main()` 里的具名常量，附带注释说明含义（0=只看效益，1=只看类型）。

### 2.4 数值与写作纪律

- 输出 `resultN.xlsx` 的**字段名与题面附件模板一致**——replay 与论文都按这些字段引用。
- 文档里引用的「实算数字」（如头部 20 词消费占比 41.3%）必须真的是本脚本跑出的，不要手填。
- 代码注释用中文、技术书面语；函数 docstring 一句话说明输入/输出/口径。
- 不要为了「高级」引入重依赖或黑箱模型；可解释性优先（与 §0.3 一致）。

### 2.5 已踩的坑

1. **硬编码绝对路径**：脚本里写 `C:\Users\...` 之类的绝对路径会导致换个环境就跑不了。一律用 `HERE` + 相对候选路径。
2. **依赖 numpy/scipy 但文档写「零依赖」**：要么真零依赖，要么在 docstring 如实列出。
3. **输出字段与题面不一致**：replay 与论文按题面模板字段引用结果，字段名错位会让下游全部断链。
4. **`main()` 里把四问耦合在一个大函数**：拆成 `qN_*` 便于单问复算与论文逐问引用。

### 2.6 自检清单

- [ ] `python <slug>_code_v<N>.py` 在任意目录（附件放同目录）可跑通，写出 4 个 result 表。
- [ ] docstring 含四问说明、输入、输出、依赖、运行命令。
- [ ] 分节用 `# ====`；四问各自 `qN_*` 函数；`if __name__=='__main__': main()` 收尾。
- [ ] 输出字段与题面模板一致；引用的实算数字与 `result*.xlsx` 同源。
- [ ] 无绝对路径硬编码；无未声明的依赖。

---

## 3. guide（实训指导书 HTML）

### 3.1 成品规格（一句话）

**1 份单文件 HTML 实训指导书**：顶部渐变封面（题名 + 赛事副标题 + 关键词标签），中部目录（锚点跳转），下接 6 个章节卡片，每章含标题、正文、`.note` 提示；面向学生，讲清「这一题怎么动手做」。

### 3.2 CSS 变量与关键样式（照抄）

```css
:root{
  --ink:#0B2E36; --sub:#4A6572; --line:#E2EAEE; --bg:#F4F8FA;
  --brand:#1E6FA8; --brand2:#12A594; --note:#FFF8E6; --note-b:#F0C36D;
}
body{margin:0;background:var(--bg);color:var(--ink);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  line-height:1.75;font-size:15px}
.wrap{max-width:880px;margin:0 auto;padding:32px 22px 72px}
header.top{background:linear-gradient(120deg,#0B2E36,#1E6FA8);color:#fff;
  border-radius:16px;padding:30px 30px 26px;box-shadow:0 10px 30px rgba(11,46,54,.18)}
header.top h1{margin:0 0 8px;font-size:26px;letter-spacing:.5px}
header.top .sub{opacity:.9;font-size:13.5px}
header.top .tags{margin-top:14px;display:flex;gap:8px;flex-wrap:wrap}
header.top .tags span{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.25);
  padding:4px 11px;border-radius:999px;font-size:12px}
nav.toc{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 20px;margin:20px 0 26px}
nav.toc h2{margin:0 0 10px;font-size:14px;color:var(--sub);font-weight:600;letter-spacing:1px}
nav.toc ol{margin:0;padding-left:20px}
nav.toc a{color:var(--brand);text-decoration:none}
section.ch{background:#fff;border:1px solid var(--line);border-radius:14px;
  padding:24px 26px;margin-bottom:20px;box-shadow:0 2px 10px rgba(11,46,54,.04)}
h3{font-size:19px;margin:0 0 12px;color:var(--ink);border-left:4px solid var(--brand2);padding-left:12px}
.formula{background:#F0F7FA;border:1px dashed #9CC7D8;border-radius:10px;
  padding:12px 16px;margin:12px 0;font-family:"SFMono-Regular",Consolas,monospace;
  font-size:14px;color:#0B4A5C;text-align:center;overflow-x:auto}
.note{background:var(--note);border-left:4px solid var(--note-b);border-radius:8px;
  padding:12px 16px;margin:14px 0;font-size:13.5px;color:#6B5320}
.mono{font-family:"SFMono-Regular",Consolas,monospace;background:#EEF4F7;
  border:1px solid var(--line);border-radius:5px;padding:1px 6px;font-size:13px;color:#0B5E70}
```

### 3.3 结构（照此）

```html
<div class="wrap">
  <header class="top">
    <h1>赛题名 · 实训指导书</h1>
    <div class="sub">2026 全国大学生数学建模竞赛 · X 题 · 一句话定位</div>
    <div class="tags"><span>要点1</span><span>要点2</span>…</div>
  </header>
  <nav class="toc"><h2>目录</h2><ol>
    <li><a href="#c1">题目重述与信息结构</a></li> … </ol></nav>
  <section class="ch" id="c1"><h3>一、题目重述与信息结构</h3> … <div class="note">…</div></section>
  <section class="ch" id="c2">…</section>
  …（共 6 章）
  <footer>2026 CUMCM X 题 · 赛题名 · 实训指导书</footer>
</div>
```

### 3.4 内容规范（6 章固定骨架）

1. **题目重述与信息结构**：题面任务拆解 + 附件表 ↔ 各问对应矩阵 + 数据规模硬事实。
2. **数据预处理与探索性分析**：字段对齐 / 缺测与异常 / 规律分层；至少列出要产出的几张图；红线提示（如「分类阈值只能用历史数据标定，数据穿越直接判无效」）。
3. **核心指标与建模骨架**：定义关键指标公式（`.formula`），说明为什么用这个口径。
4. **从问题一到问题四的升级路径**：逐问讲建模思路升级（粒度 / 约束 / 不确定性），每问一个小节。
5. **结果与灵敏度分析**：列出可写的灵敏度结论（参数扰动、阈值稳健性）。
6. **模型评价与论文写作要点**：优点 / 局限与改进 / 论文结构建议（摘要必写项、附录说明）。

每章用中性陈述，关键判断放 `.note`（浅黄底左侧色条）。**不要**出现「让 AI 帮你」类交互引导（见 §0.3.4）。

### 3.5 自检清单

- [ ] 单文件、无外链；`.wrap` 居中 880px。
- [ ] 6 章齐全，目录锚点 `#c1…#c6` 可跳转。
- [ ] 顶栏渐变 + 标签、章节左色条标题、`.note`/`.formula`/`.mono` 样式到位。
- [ ] 无 AI 交互暗示文案；数字与 `code/` 产出同源。

---

## 4. result（论文初稿 + 支撑材料清单）

`result/` 文件夹固定放**两份**文件：论文初稿（静态 HTML 文稿）+ 支撑材料清单（MD）。

### 4.1 论文初稿 HTML（`<slug>_result_v<N>.html`）

#### 4.1.1 成品规格

单文件静态文稿：渐变封面（论文标题 + 「v1」+ 页数/图数/表数/文献数一行描述），主体卡片含摘要、目录、章节节选、公式、`.note`。**纯静态，不交互、不暗示平台 AI 修改**（见 §0.3.4）。

#### 4.1.2 结构（照此）

```html
<div class="wrap">
  <header class="top">
    <h1>论文初稿 · v1</h1>
    <div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>
  </header>
  <div class="card">
    <h2>赛题研究</h2>
    <div class="dc2">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>
    <h3>摘要</h3><p>…</p>
    <h3>目录</h3><ul><li>一、…</li>…</ul>
    <h3>第三章（节选）</h3>
    <div class="formula">关键公式</div>
    <p>…</p>
    <div class="note">…</div>
  </div>
  <footer>2026 CUMCM X 题 · 赛题名 · 论文初稿</footer>
</div>
```

CSS 变量与关键样式同 §3.2（`--ink/--sub/--line/--bg/--brand/--brand2/--note/--note-b`、`.card`、`.formula`、`.note`、`.dc/.dc2` 居中副标题）。

#### 4.1.3 内容规范

- 摘要：一段覆盖四问的统一框架 + 每问一句话结论 + 关键可核验数字（与 `code/` 同源）。
- 目录：与 guide §3.4 的 6 章 + 灵敏度 + 结论 + 附录对齐。
- 展示 1–2 个章节节选（含公式），证明论文真正成稿，而非占位。
- **页数/图数/表数**：若论文尚未真正成稿，写「待定 / 成稿后回填」，不要编造（见 §0.3.2）。
- 不要写「可继续在平台上与 AI 交互修改」。

### 4.2 支撑材料清单 MD（`<slug>_result_02_v<N>.md`）

固定三段表格：源代码、图片、文件。示例结构：

```markdown
# 赛题名 · 支撑材料清单

> 2026 CUMCM X 题 · 成果交付支撑材料

## 一、源代码
| 文件 | 说明 | 规模 |
| --- | --- | --- |
| main.py | 问题一 · … | 86 行 |
| … | … | … |

## 二、图片
| 文件 | 说明 | 规格 |
| --- | --- | --- |
| fig1_…png | … | 300 dpi |
| … | … | … |

## 三、文件
| 文件 | 说明 | 类型 |
| --- | --- | --- |
| 附件1_预处理.xlsx | … | 预处理后 |
| result1.xlsx | 问题一 · … | 结果 |
| … | … | … |
```

表格内容必须与 `code/` 实际产出的文件名、`animation/` 实际生成的图、`result/` 实际落盘的 xlsx 一一对应——这是交付物的索引，错一个下游就找不到。

### 4.3 自检清单

- [ ] 两份文件齐全：`result_v<N>.html` + `result_02_v<N>.md`。
- [ ] 论文初稿为静态文稿，无 AI 交互文案；页/图/表数如实或标「待定」。
- [ ] 支撑材料清单三段表格与 `code/`、`animation/`、`result/` 实际产出文件名一致。

---

## 5. 五文件夹的协同纪律（交付前总检）

1. **同一赛题 `<slug>` 一致**：五个文件夹文件名前缀同一 slug，否则 replay 内联五幕、产物卡片、论文附录全部对不上。
2. **数字同源**：`animation/` 的实算值、`result/` 论文的数字、`code/` 跑出的 `result*.xlsx`、`guide/` 引用的规模事实，必须来自同一套数据，不得各写一套。
3. **版本号统一推进**：五份文件同一次交付用同一 `<N>`（如全 v15），不要有的 v12 有的 v15。
4. **不要生成冗余副本**：动画只留 `01_…05_` 五份；code/guide/result 各只留无 `_01_` 的那一个。
5. **全部单文件、零外链、零构建**：断网可开；内联 `<script>` 全部过 `node --check`。

---

## 6. 与《数模复现页制作规范_v1.md》的衔接

replay（复现页）已有独立规范文档，本文不重复其细节。replay 与其余四文件夹的引用关系如下，制作 replay 时必须对齐：

### 6.1 动画如何被 replay 引用（全内联，无 iframe、无 ANIM_FILES）

replay 不再用 `ANIM_FILES` 外链映射 + `../animation/` 的 iframe 外置挂载。改用 `assets/replay-shell.html` 的 **shadow-DOM 全内联模板**：五幕（`data-act-title` = `01_全局问题分析` … `05_问题四分析`）全部内联进 replay 单文件，靠 `#replayTpl` 的 `<template>` + `attachShadow` 自包含承载动画色板与引擎，断网即可还原。

```js
// replay-shell.html 引擎内核（节选，照抄，不要改写法）
const DATA = {...};                       // 与 animation 同源，运行期内联镜像
function lookup(key, fallback){           // 渲染期查表取数，禁止写死字面量
  if (typeof DATA!=='undefined' && DATA && Object.prototype.hasOwnProperty.call(DATA, key)) return DATA[key];
  return (fallback===undefined?null:fallback);
}
// #replayHost.attachShadow({mode:'open'}) 挂载 <template id="replayTpl">
// 五个 <section class="act" data-act-title="..."> 为 ACT_INIT[0..4] 插入点
```

制作 replay 时：

- **五幕内联**：`replay-shell.html` 已含 5 个 `<section class="act" data-act-title="...">`，生成器只替换 `ACT_INIT[0..4]` 的内容，不得改用 iframe 外挂 `../animation/`。
- **标题对齐**：`data-act-title` 取值必须与 `animation/` 的 `NN_标题.html` 中文标题一致（沿用 §0.1 历史约定），保证 replay 与动画口径一致。
- **离线可还原**：shadow DOM 内联意味着 replay 零外部请求、零 `ANIM_FILES` 映射、零 `../animation/` 相对路径；`verify.py` §9.1 会硬查「无 iframe / 无 ANIM_FILES / data-act-title≥5 / 零外链」，任何一项不满足即判失败。

> 旧机制（`ANIM_FILES` + iframe）已废弃：它在平台发布后常因相对路径层级、封面截图三级兜底而在外推环境失效。全内联彻底消除这类「点卡片跳首页 / 封面截图不显示」的故障（详见 `demo-repro-hardening` skill 的同类加固）。

### 6.2 replay 引用的其余产物

- **代码卡**：replay 消息内 `AR('code', '<codeName>.py · …', 'Python · …')` 指向 `code/` 文件；`<codeName>` 与 §2 的脚本名一致。
- **论文抽屉**：replay 论文步打开抽屉，展示 `result/` 的论文初稿 HTML（下载类按钮 `.dl` 指向该文件）。
- **结果分析**：各问 `result.html` + `audit` + `anom` 由 replay 内联，不单独引用 `result/` 文件，但其数字必须与 `code/` 产出同源（§5.2）。
- **实训指导**：`guide/` 通常作为独立交付物，不在 replay 内嵌；如需引用，复用其在线地址或作为下载项。

### 6.3 制作顺序建议

先 `code/`（跑出真实数字）→ 再 `animation/`（用真实数字做可视化）→ 再 `guide/`（讲思路）→ 再 `result/`（论文 + 清单引用前三者产出）→ 最后 `replay/`（汇总，引用前四者并内联对话剧本）。数字始终以 `code/` 为唯一真相源。

---

## 7. 文件放置约定（统一汇总）

```
public/cases/<pX>/
├─ animation/  01_全局问题分析.html … 05_问题四分析.html   # 5 份幕式动画
├─ code/       <slug>_code_v<N>.py                         # 1 份 Python 主程序
├─ guide/      <slug>_guide_v<N>.html                      # 1 份实训指导书
├─ result/     <slug>_result_v<N>.html                     # 论文初稿
│              <slug>_result_02_v<N>.md                    # 支撑材料清单
└─ replay/     <slug>_replay_v<N>.html                     # 复现页（见《复现页制作规范_v1.md》）
```
---

## 8. 生成顺序与 finalize 硬门禁（data.json 先于 animation）

数字纪律要求「上屏数值全部可溯源」，而 `animation/` 的真相源是 `data.json`（见 §1.6）。为避免先写动画、后补数据导致满屏游离数字，`scaffold.py finalize` 设了**硬门禁**：

1. **`data.json` 必须先于 `animation/` 落盘**：`build_data.py → __build__/_stage/data.json` 必须产出自洽的 `cite`/`data`/`derived` 三通道数据，且 JSON 可解析。
2. **finalize 前校验**：若 `animation/` 已写入 `.html` 但 `__build__/_stage/data.json` 缺失或非法（解析失败），`finalize` 直接 `sys.exit` 中止，**不落残缺、不污染交付树**。
3. **生成顺序强制**：严格遵循 §6.3——先 `code/`（跑出真实数字）→ 再 `build_data.py`（产出 `data.json`）→ 再 `animation/`（用 `data.json` 数字）→ 再 `guide/` → 再 `result/` → 最后 `replay/`。`data.json` 是 animation 的前置，不是事后补录。

> 该门禁是事务性 finalize 之外的**第二道数据护栏**：即使自检漏跑，`finalize` 也会拦截「无 data.json 却有动画」的半成品。

---

## 9. 可执行验收（verify.py）

`scripts/verify.py` 把本文各文件夹「自检清单」与新增硬约束落为可自动判定的 pass/fail：`verify.py --root <R> --pX <pX> [--phase delivery|build|all]`；`verify.py --selftest` 做故障注入 + 幂等自测。退出码 `0`=全过、`1`=有失败、`2`=自测异常。验收项分两节：

### 9.1 结构硬检查（build + delivery 双阶段）

- **模板未被改写**：`assets/` 五类模板（含新增 `replay-shell.html`、`animation-shell.html` 改后哈希）SHA-256 比对 `references/asset_baseline.json`，任一 diff≠0 即判失败。
- **路径固定 / 命名一致 / slug·N 一致 / 无冗余副本**：五文件夹齐全；`<slug>_<type>_v<N>` 前缀统一；动画 `01_…05_` 五份；`code/guide/result` 无 `_01_` 冗余。
- **replay 全内联（硬检查）**：replay 无 `../animation/` iframe、无 `ANIM_FILES` 外链映射、五幕内联（`data-act-title≥5`）、零外链（离线可还原，NS 命名空间白名单除外）。
- **动画数值纪律（硬检查）**：
  - 上屏数字必须能在 `data.json` / 内联 `const DATA` 找到来源键（游离数字判错）；兼容百分比换算（`13.8% ↔ 0.138`）；`NUM_WHITELIST` 序数/年份/整百（0–10、12、100、2024–2027）豁免。
  - 静态文案无示意词（`约/左右/大概/近似/示意/示例/估/约数/粗略…`）。
  - 缺 `__build__/_stage/data.json` 直接判硬失败（与 §8 门禁互相印证）。
- **内容深度下限（硬检查）**：每份动画 `5–8` 幕（`data-title` 唯一）；`animation+guide+result` 文本 OR 命中「题面与背景 / 数据与附件 / 建模与指标 / 结论与判断 / 灵敏度与稳健」5 板块关键词，缺板块判错。
- **语法门禁**：动画内联 `<script>` 过 `node --check`；`code/` 过 `py_compile`。

### 9.2 数值纪律与三通道归因（build 阶段）

- **三通道归因**：若 `__build__/_stage/data.json` 存在，校验每个数值条目 `channel ∈ {cite, data, derived}`；出现 `inferred`（或未知通道）即判「禁止上屏」。
- **数字同源对账**：`animation/` 上屏数字、`result/` 论文数字、`guide/` 引用规模事实，须与 `code/` 跑出的 `result*.xlsx` 及 `data.json` 同源（详见 selfcheck.json 的 `x-2` 半自动对账项）。

> 验收结论以 `verify.py` 汇总行的失败项为准；`auto=false` 的人工项见 selfcheck.json，需在审核门由人工 / 二次校验 agent 处理。
