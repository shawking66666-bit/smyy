/* eslint-disable */
// @ts-nocheck
<<<<<<< HEAD
import { guardView, syncViewRoute, sandboxReady, gotoSandboxRun, gotoSandboxCode, gotoSandboxArtifacts, getAnalysisHooks, getAnimationHooks, getCodegenHooks, getWorkHooks } from './hooks'
/* 外包案例库的读取口：hasPublishedCase 供首页卡片「可进入演示」角标，outsourcedCase 供
   详情页 renderDetailPanels，outsourcedCaseError 供详情页空态提示。core 是 ESM，裸标识符
   不会回落到 window，必须显式引入 —— 缺了就是 ReferenceError，并中断整条渲染链：
   缺 hasPublishedCase 时 pcardHTML 抛错，首页轮播/筛选/网格全空。（~迁移改动 2026-10-16） */
import { outsourcedCase, hasPublishedCase, outsourcedCaseError } from '@/stores/outsourcedCases'
/* 案例复现 iframe 的手机端覆盖层：复现页是独立文档，父页面 mobile.scss 进不去，
   只能等它 load 完再往它 <head> 里补一层（详见 styles/embedCss.ts）。
   演示动画页走的是另一份 deck 覆盖层，理由同上 —— 而且复现页里的动画还多一层
   Shadow DOM，连复现页文档的 CSS 都穿不过去，只能注入 shadowRoot。 */
import { injectEmbedMobileCss, injectDeckCss, watchEmbedFrame, watchDeckFrame } from '@/styles/embedCss'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import html2pdf from 'html2pdf.js'
/* 案例编号漂移的别名表与案例管理页共用一份（权威定义在 utils/caseCover.ts）：
   两处各写一份时，一边加了别名另一边不知道，就会出现「首页有图、管理页无图」。 */
import { CASE_COVER_ALIAS, staticCaseCover } from '@/utils/caseCover'
/* ⚠ 2026-10-19 去掉 html-docx-js 的 import：
   它的 build/templates/*.js 里含 `with (obj) {...}`，Vite 依赖预构建（esbuild → ESM）
   直接报 "With statements cannot be used with the esm output format" 并让 dev server 崩溃。
   改用文件末尾 htmlToDocxBlob()（基于已装的 jszip 生成最小可用 .docx），零新依赖。 */
/* ==================================================================
   ⚠⚠ 本文件自 2026-10-19 起是「手工维护的产物」，不要用生成器覆盖它
   ------------------------------------------------------------------
   scripts/port/build-port.mjs 已经**无法复现**本文件：磁盘产物比它能生成的
   多出约 1050 行 / 89 处，包括但不限于：
     · 成果页双 Tab（论文初稿 / 支撑材料）+ 真实下载（PDF / Word / ZIP）
     · 外包案例库（outsourcedCase / hasPublishedCase 的接入）
     · E 题（p5 SEM）数据 BOOK_E / PY_CODE_E / RUN_OUT_E / SUPPORT_E / ALL_ANIMS_E
     · 动画 rail（animRail*）、微网回放 openMicrogridReplay
   用仓库里能找到的原型 HTML 重新分片后再跑生成器，自检会报 89 处差异，
   脚本会**跳过写入**并告警（不会再中断，但也千万别加 --force 硬覆盖）。
=======
import { getAnalysisHooks } from './hooks'
/* 外包案例库：详情页 / 沙箱入口都要读。 */
import { outsourcedCase } from '@/stores/outsourcedCases'
>>>>>>> 73800957be8163108af704be245967ff9fbeb556

/* 静态数据在 ./data/*。 */
import { PROBLEMS } from './data/problems'
import { ICON } from './data/ui'
export { PROBLEMS, BASE_PROBLEMS, WORKS, SAMPLES } from './data/problems'
export {
  COVER_ICON, ICON, SUP_GROUPS, SUP_COLOR, SUP_ICON,
  STEPS, ART, PHASE_LABEL, QUIZ,
  IC_FS, IC_LAB, IC_UP, IC_OK, IC_WARN, IC_SWAP, IC_FILE, IC_EDIT,
} from './data/ui'
export { BOOK, PY_CODE, RUN_OUT, SUPPORT, ALL_ANIMS, ANIM_SHOT } from './data/cases/p3'
export { BOOK_E, PY_CODE_E, RUN_OUT_E, SUPPORT_E, ALL_ANIMS_E, ANIM_SHOT_E } from './data/cases/p5'
export { P1_BOOK, P1_PY_CODE, P1_RUN_OUT, P1_SUPPORT, P1_ANIMS } from './data/cases/p1'
/* DOM 工具与共享状态。 */
import { $, esc, hl, fmt, toast, autoGrow } from './shared/dom'
import { state, runtime } from './shared/state'

export { $, esc, hl, fmt, toast, toastTimer, autoGrow } from './shared/dom'
export { state, runtime }
/* 首页 / 动画 / 详情页 / 工作台已外置；core 只保留门面与初始化。 */
import { carGo, carMeasure, carMove, carRender, filtered, frowHTML, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
import { AR, animDone, animList, animMeta, animSVG, animShotHTML, closeAnimFs, fsBtnHTML, mountAnim, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
import { closeMicrogridReplay, dlvHTML, dlvNavHTML, downloadPaperPdf, downloadPaperWord, downloadSupportZip, jumpBook, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML } from './detail'

export { CAR, CATS, TYPES, YEARS, applyCaseLibrary, carGo, carIdx, carMax, carMeasure, carMove, carPer, carRender, carStep, carTimer, filtered, frowHTML, installCarouselDrag, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
export { AFS_K, AR, animDone, animList, animMeta, animSVG, animShotHTML, askLandscape, closeAnimFs, fsBtnHTML, mountAnim, mountAnimLegacy, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
export { CASE_CODE_FILES, P1_paperDeliverHTML, closeMicrogridReplay, dlvHTML, dlvNavHTML, dlvTab, jumpBook, jumpGuide, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML, wireResultFiles } from './detail'
export { ANIM_SHOT_P2, P2_ANIMS, P2_BOOK, P2_PY_CODE, P2_RUN_OUT, P2_SUPPORT } from './data/cases/p2'
/* 工作台模块 */
import { miniHTML, renderMine, setMiniTab, toggleShare, toggleWork } from './mine'
import { go } from './shell'
import { attachHasProblem, attachProblemTitle, attachRerun, attachStripRemove, pickData, pickFile, pickProblem } from './workbench/attachments'
import { genAnim, refreshAnimDrawer, regAnims } from './workbench/channels'
import { actsHTML, artHTML, autoOpenArt, fileChipsHTML, msgHTML, openArtOfType, pushMsg, sendInWork, startWork, thinking, userTurn } from './workbench/chat'
import { artBody, closeDrawer, drawerAnim, openArt, openDrawer } from './workbench/drawer'
import { ensureGateTick } from './workbench/gates'
import { openCaseCodeSandbox, openSandboxArtifacts, openSandboxRun, sandboxRunBtn } from './workbench/sandbox'
import { mkey, renderSteps, scrollBottom, setPhase } from './workbench/state'

export {
  CUR_ACTS, FLOW_GATE, FLOW_HISTORY, FLOW_PAUSED, FLOW_PAUSE_PHASE, FLOW_PREFS, INTRO_NODE, PAPER_CHIPS, SELECTED_PICK, SEQ, mkey, pendingPick, phase, pickRound, pickedMap, qi, renderSteps, scrollBottom, setPhase,
} from './workbench/state'
export {
  actsHTML, artHTML, autoOpenArt, fileChipsHTML, intentAsk, msgHTML, openArtOfType, pushMsg, sendInWork, startWork, thinking, userTurn,
} from './workbench/chat'
export { artBody, closeDrawer, downloadArtifactView, drawerAnim, openArt, openArtifactView, openDrawer } from './workbench/drawer'
export { analysisBoot, analysisCodeNote, analysisLiveBody } from './workbench/analysis'
export { pickData, pickFile, pickProblem } from './workbench/attachments'
export {
  animationBoot, codeBoot, genAnim, realChannelsReset, refreshAnimDrawer, regAnims, wireRealCodeActions,
} from './workbench/channels'
export { workHostEl, workMountedId, workSessionDrop, workSessionResume } from './workbench/session'
export { railSync, sendQuick, workChromeSync } from './workbench/rail'
export { openCaseCodeSandbox, openSandboxArtifacts, openSandboxRun, pushSandboxResult, sandboxRunBtn } from './workbench/sandbox'
export { miniHTML, miniTab, renderMine, setMiniTab, toggleShare, toggleWork } from './mine'
export { VIEWS, go } from './shell'

/* ==================================================================
   ⚠ 本文件自 2026-10-19 起为手工维护产物；scripts/port/build-port.mjs
   已无法复现它。2026-10-27 拆分后：静态数据在 ./data、工具与状态在 ./shared、
   首页 / 动画 / 详情页 / 工作台在 ./home、./animation、./detail、./workbench；
   本文件只保留视图入口、初始化与 window 全局注册。
   不要用 build-port.mjs --force 覆盖。
   ================================================================== */
/* ==================================================================
   原型逻辑层 · Stage 1（原始搬运说明；现为手工维护）

   内容：数模演易原型v2.html 里那块 1,175,971 字符的应用脚本，**逐字搬运**。
   改动只有六类，都有据可查：
     1. 剔除 1,015,738 字符的截图 base64（占 86%），换成 public/cases/p3/anim-shots/*.png
        的 URL 表 —— 图片本该是文件，不该塞在 JS 里。
     2. 每个顶层声明加上 export，供桥接层还原到 window。
     3. 两处随文档自动执行的 IIFE 改成具名导出（initPrototype / installCarouselDrag）：
        它们在 <script> 里跑时 DOM 已就位，进 ESM 后会在 Vue 挂载前执行并抛异常。
     4. go() 里加两行：登录闸门 + 路由同步（标了「~迁移改动」）。
     5. core 3 处 + bridge 3 处的 `$('stream-in')` 改成 `workHost()`：对话区按任务
        分桶（见桥接层的「工作台任务仓」），前台任务的容器挂在 #stream-in 里，
        换台只搬容器本身。桥接层内部那几处（workHost / workHostShow / workHostEl）
        保留 `$('stream-in')` —— 那读的正是「槽位」，不是「当前任务的容器」。
     6. （已撤）原 header 多一行 import 把 utils/analysis/intent.ts（意图路由，纯函数）
        引进来做「流程指令 / 题目相关问答 / 无关话题」分流。2026-10-14 起前端不再做
        意图粗筛（方向盘交给智能体，见 stores/analysis.ts 的 askAgent），该模块与 import
        一并删除。
     其余函数逐字未改；数据、工具、首页/动画/详情页与工作台已外置。

   为什么加 @ts-nocheck：这是未类型化的原生 JS（162 个函数全部隐式 any），
   强类型化要么改写全部代码、要么引入 2000 处 any 注解，两者都会让
   「行为与原型逐字一致」这件事失去保障。所以本文件先豁免类型检查，
   由 scripts/port/probe-*.mjs 做真机断言，随后逐函数 Vue 化。

   ⚠ 标了「~待 Vue 化」的函数直接操作 DOM，是后续拆成 Vue 组件的目标；
     在那之前，它们与 Vue 模板共用同一套 id / class 契约（见 PrototypeShell.vue）。
   ================================================================== */

<<<<<<< HEAD

/* ================= 数据 ================= */
/* 题库：全部为 2026 年真题（2026 高教社杯国赛 A–E + 2026 MCM/ICM A–F） */
export let PROBLEMS = [
  {id:'p1',title:'中药材热风烘干过程的热湿耦合建模',tag:'2026国赛A题',cat:'国赛本科',year:'2026',level:'本科',type:'机理建模',
   desc:'对圆柱形药材建立预热平衡与恒温干燥两阶段的热质传递模型，求解内部温度与水分浓度演化，并据此确定满足含水率要求的烘干时长。',
   tags:['偏微分方程','数值计算','动边界','Robin 边界'],views:5318,diff:'较难',team:'3 人',cover:'chart',coverFallback:'/cases/p1/cover/cover.jpg'},
  {id:'p2',title:'无线电干扰源的快速自动定位与清除',tag:'2026国赛B题',cat:'国赛本科',year:'2026',level:'本科',type:'搜索仿真',
   desc:'机器狗搭载测向机在半径 1800 m 区域内找出 10–16 个干扰源，需给出发现—定位—清除的完整策略，并接受模拟器三次正式测试。',
   tags:['交会定位','覆盖构型','路径规划','策略仿真'],views:4702,diff:'较难',team:'3 人',cover:'map',coverFallback:'/cases/p2/cover/cover.jpg'},
  {id:'p3',title:'微网与外部电网的电力调控策略',tag:'2026国赛C题',cat:'国赛本科',year:'2026',level:'本科',type:'优化决策',
   desc:'小区微网含 12000 kWh 储能与光伏，每日 0:00 制定 144 个时段的购电计划；在信息确定、负载未知、四次预报、电价波动四种情形下分别求解。',
   tags:['混合整数规划','滚动优化','负荷预测','储能调度'],views:6945,diff:'中等',team:'3 人',cover:'bar',demo:true,coverFallback:'/cases/p3/cover/cover.jpg'},
  {id:'p4',title:'用频装备的时频冲突检测与消解',tag:'2026国赛D题',cat:'国赛专科',year:'2026',level:'高职',type:'组合优化',
   desc:'依据附件用频计划精确检测全部 297 对时频冲突，在消解规则相互矛盾的条件下给出整数规划层面的全局方案，并最大化新增 C 类装备数量。',
   tags:['冲突图','整数规划','资源装填','周期性'],views:2860,diff:'中等',team:'3 人',cover:'net',coverFallback:'/cases/p4/cover/cover.jpg'},
  {id:'p5',title:'SEM 广告投放策略优化',tag:'2026国赛E题',cat:'国赛专科',year:'2026',level:'高职',type:'数据分析',
   desc:'基于某公司 2025 年 SEM 投放数据构造关键词效益指标，把词划分为黄金 / 重点 / 潜力 / 问题四类，在预算约束下给出选词、出价与投放节奏最优策略。',
   tags:['指标体系','关键词分类','预算分配','CVaR'],views:3124,diff:'入门',team:'3 人',cover:'scatter',demo:true,coverFallback:'/cases/p5/cover/cover.jpg'},
  {id:'p6',title:'智能手机电池耗电建模',tag:'2026美赛A题',cat:'美赛MCM',year:'2026',level:'本科',type:'机理建模',
   desc:'建立锂电池 SOC 的连续时间模型，刻画屏幕亮度、处理器负载、网络活动与温度对耗电的影响，预测不同场景下的剩余可用时间并给出续航建议。',
   tags:['连续时间模型','参数辨识','敏感性分析'],views:3981,diff:'中等',team:'3 人',cover:'line',coverFallback:'/cases/p6/cover/cover.jpg'},
  {id:'p7',title:'太空电梯系统建立月球殖民地',tag:'2026美赛B题',cat:'美赛MCM',year:'2026',level:'本科',type:'优化决策',
   desc:'比较太空电梯三银河港、传统火箭与两者组合三种方案，计算运送 1 亿公吨物资到月球的时间表与成本，并分析系统失效、水需求与环境影响。',
   tags:['物流规划','可靠性','多目标权衡'],views:2574,diff:'较难',team:'3 人',cover:'net',coverFallback:'/cases/p7/cover/cover.jpg'},
  {id:'p8',title:'舞动明星的数据洞察',tag:'2026美赛C题',cat:'美赛MCM',year:'2026',level:'本科',type:'数据分析',
   desc:'依据各赛季评委分与淘汰结果反演每位选手的粉丝投票，比较排名法与百分比法对淘汰的影响，并设计一个更公平的投票机制。',
   tags:['反演估计','投票机制','回归分析'],views:3346,diff:'中等',team:'3 人',cover:'scatter',coverFallback:'/cases/p8/cover/cover.jpg'},
  {id:'p9',title:'成功的体育管理',tag:'2026美赛D题',cat:'美赛ICM',year:'2026',level:'本科',type:'优化决策',
   desc:'为球队老板设计动态决策模型，随战绩与财务变化调整阵容招募与运营策略，量化门票定价、场馆投资等商业决策对球队利润与价值的影响。',
   tags:['动态规划','收益建模','策略仿真'],views:2195,diff:'中等',team:'3 人',cover:'chart',coverFallback:'/cases/p9/cover/cover.jpg'},
  {id:'p10',title:'被动式太阳能遮阳设计',tag:'2026美赛E题',cat:'美赛ICM',year:'2026',level:'本科',type:'机理建模',
   desc:'为 Sungrove 与 Borealis 两所大学设计被动太阳能遮阳方案，在建筑朝向、窗墙比与热惰性约束下预测太阳得热并优化供暖制冷能耗。',
   tags:['建筑热工','能耗模拟','气候情景'],views:1832,diff:'中等',team:'3 人',cover:'line',coverFallback:'/cases/p10/cover/cover.jpg'},
  {id:'p11',title:'生成式 AI 的取舍',tag:'2026美赛F题',cat:'美赛ICM',year:'2026',level:'本科',type:'评价预测',
   desc:'选取 STEM、技工与艺术三类职业，建立数据驱动模型量化生成式 AI 的岗位替代与增强效应，并据此为不同类型高校给出课程调整建议。',
   tags:['数据驱动','政策分析','情景预测'],views:2076,diff:'中等',team:'3 人',cover:'bar',coverFallback:'/cases/p11/cover/cover.jpg'}
];

export let CATS = ['全部','国赛本科','国赛专科','美赛MCM','美赛ICM'];
export let TYPES = ['全部','机理建模','优化决策','数据分析','组合优化','搜索仿真','评价预测'];
export let YEARS = ['全部','2026'];

/* ================= 案例库 → 首页题库（2026-10-22） =================
   背景：上面这 11 条是写死的真题，首页轮播 / 筛选 / 全部赛题都直接读它。
   案例管理改接后端库以后，**库才是事实来源**：库里新增的案例要出现在首页、
   库里删掉的案例要从首页消失。原先只靠 hasPublishedCase 加一个角标，
   于是「案例管理里删掉 p8」之后首页卡片纹丝不动 —— 用户看到的正是「删了还在」。

   做法：把后端列表合成为 PROBLEMS 的形状（保留内置的封面 / 简介 / 浏览量等
   静态资产，元数据以库为准），再重建筛选选项并重绘三块区域。
   BASE_PROBLEMS 是原始快照：每次重载都从快照重建，连点两次也不会丢内置字段。 */
export let BASE_PROBLEMS = PROBLEMS.map(function(p){ return Object.assign({}, p); });

function caseLevelOf(category){
  if(category==='国赛专科') return '高职';
  if(category==='美赛MCM'||category==='美赛ICM') return '本科';
  return '本科';
}
/** 标签不再是手填项：由 年份 + 赛别 + 题号 自动拼（与存量 '2026国赛C题' 同形）。 */
function caseTagOf(c){
  if(c.tag) return c.tag;
  var prefix=c.category ? (c.category.indexOf('美赛')===0 ? '美赛' : (c.category.indexOf('国赛')===0 ? '国赛' : c.category)) : '';
  return (c.year||'')+prefix+(c.problemCode? c.problemCode+'题' : '');
}
function rebuildTaxonomy(){
  var cats=['全部'], types=['全部'], years=['全部'];
  PROBLEMS.forEach(function(p){
    if(p.cat && cats.indexOf(p.cat)<0) cats.push(p.cat);
    if(p.type && types.indexOf(p.type)<0) types.push(p.type);
    if(p.year && years.indexOf(p.year)<0) years.push(p.year);
  });
  years=['全部'].concat(years.slice(1).sort(function(a,b){ return String(b).localeCompare(String(a)); }));
  CATS=cats; TYPES=types; YEARS=years;
  if(state.cat!=='全部' && cats.indexOf(state.cat)<0) state.cat='全部';
  if(state.type!=='全部' && types.indexOf(state.type)<0) state.type='全部';
  if(state.year!=='全部' && years.indexOf(state.year)<0) state.year='全部';
}
/**
 * 题库别名：**编号漂移时仍能拿到内置静态资产**（封面图 / 难度 / 浏览量 / 标签 / 演示标记）。
 *
 * 内置题库按 `id` 绑定这些字段，一旦库里的 protoId 对不上，整条资产的引用就落空，
 * 卡片只剩一个内联 SVG 占位图标 —— 2026-10-26 的「与星共舞（DWTS）没有预览图」就是这么来的：
 * 它是 2026 美赛 C 题，题库里对应 p8「舞动明星的数据洞察」，但提交时被分配成 p12、p8 空着。
 *
 * 键可以是 protoId，也可以是库里的 slug。**只影响资产回填，不改变案例编号**：
 * `Object.assign` 之后 `id` 仍会被 `c.protoId` 覆盖，链接和详情页口径不变。
 * 编号归位（p12→p8）之后这些别名会自然闲置，无需删。
 */
export const CASE_ALIAS = CASE_COVER_ALIAS;

/** 按「编号 → slug → 标题」三级查找内置题库条目，兜住编号漂移。 */
function resolveBaseProblem(c, builtin){
  var hit = builtin[c.protoId];
  if(hit) return hit;
  var aliasId = CASE_ALIAS[c.protoId] || CASE_ALIAS[c.slug] || '';
  if(aliasId && builtin[aliasId]) return builtin[aliasId];
  /* 标题完全一致也算命中：管理员改了编号但没改题目名时，资产照样能对上 */
  for(var i=0;i<BASE_PROBLEMS.length;i++){
    if(BASE_PROBLEMS[i].title === c.title) return BASE_PROBLEMS[i];
  }
  return {};
}

/**
 * 用后端案例列表重写首页题库。
 * @param {Array} items 后端 /api/smyy/cases 的 items
 * @returns {boolean} 是否接管成功（列表为空时保持内置题库，后端挂了仍能演示）
 */
export function applyCaseLibrary(items){
  if(!Array.isArray(items) || !items.length) return false;
  var builtin={};
  BASE_PROBLEMS.forEach(function(p){ builtin[p.id]=p; });
  var list=items.map(function(c){
    var base=resolveBaseProblem(c, builtin);
    var tags=(base.tags && base.tags.length) ? base.tags : [c.category,c.problemType].filter(Boolean);
    /* 封面候选顺序（2026-10-26 定）：
       1) 库里的 coverImage —— 管理员在案例管理里上传或生成的，落盘在 <protoId>/cover/；
       2) 案例目录里的静态封面 /cases/<protoId>/cover/cover.jpg —— 图跟着案例走，随前端一起发布，
          不需要后端参与，也不会像老接口那样 404。
       内置题库里原来那条 `/covers/<slug>-cover.png` 已删除：那个接口从来没实现过，全是死链。 */
    var libCover=c.coverImage||'';
    /* 静态封面统一交给 utils/caseCover 算：它按「编号 → slug → 别名」定位，还负责按
       部署路径（BASE_URL）拼出可用 URL。案例管理页用的是同一个函数，两边不会再错位。 */
    var staticCover=staticCaseCover(c.protoId, c.slug)||base.coverFallback||'';
    return Object.assign({}, base, {
      id:c.protoId,
      title:c.title||base.title||c.protoId,
      tag:caseTagOf(c),
      cat:c.category||base.cat||'',
      year:c.year||base.year||'',
      type:c.problemType||base.type||'',
      level:base.level||caseLevelOf(c.category),
      /* 简介以库为准：这是管理员在「提交案例」里填的那句，首页每张卡片都显示。
         之前库里 summary 全是 NULL（表单没这个字段），所以只能靠 base.desc 兜底。 */
      desc:c.summary||base.desc||'',
      tags:tags,
      views:base.views||0,
      diff:base.diff||'',
      team:base.team||'3 人',
      pinned:!!c.pinned,
      cover:base.cover||'chart',
      /* 库封面优先；没有就落到案例目录里的静态图。两者的差别只在「谁覆盖谁」，
         `pcardHTML` 会先试 coverImage、失败再换 coverFallback，所以两个字段都填上同一张也无妨。 */
      coverImage:libCover||staticCover,
      coverFallback:staticCover||libCover,
      demo:base.demo
    });
  });
  PROBLEMS.length=0;
  for(var i=0;i<list.length;i++) PROBLEMS.push(list[i]);
  rebuildTaxonomy();
  renderFilters(); renderCarousel(); renderGrid(); startCarousel();
  return true;
}

/* 我的成果 */
export let WORKS = [
  {id:'w1',title:'2026 国赛 C 题 · 微网电力调控（我的解答）',tag:'2026国赛C题',
   time:'2026-09-13 19:42',status:'已完成',share:false,steps:6,
   models:['混合整数线性规划 MILP','随机森林负荷预测','多阶段滚动 LP'],
   paper:'微网与外部电网电力调控策略研究 · 初稿 v4',
   metrics:[['问题一','35126.95 元'],['问题二','1369.18 万元'],['问题三','1535.07 万元']]},
  {id:'w2',title:'2026 国赛 B 题 · 干扰源定位与清除（我的解答）',tag:'2026国赛B题',
   time:'2026-09-11 20:08',status:'已完成',share:true,steps:6,
   models:['交会定位几何模型','正六边形发现点阵','贪心 + 回溯路径'],
   paper:'无线电干扰源快速定位清除策略 · 初稿 v2',
   metrics:[['清除率','100%'],['平均用时','412 s'],['正式测试','3 / 3']]},
  {id:'w3',title:'2026 国赛 D 题 · 时频冲突消解（我的解答）',tag:'2026国赛D题',
   time:'2026-09-09 15:26',status:'进行中',share:false,steps:3,
   models:['冲突图模型','0-1 整数规划'],
   paper:'— 尚未生成 —',
   metrics:[['检测冲突','297 对'],['新增 C 类','+18'],['撤销计划','7 条']]},
  {id:'w4',title:'2026 国赛 E 题 · SEM 投放策略（我的解答）',tag:'2026国赛E题',
   time:'2026-09-05 11:03',status:'已完成',share:false,steps:6,
   models:['关键词效益指标','K-means 二次校正','CVaR 鲁棒优化'],
   paper:'SEM 广告投放策略优化研究 · 初稿 v1',
   metrics:[['黄金词','38 个'],['无效词','890 个'],['预期 ROI','+14.6%']]}
];

/* ================= 工具 ================= */
export function $(id){return document.getElementById(id)}
export function esc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
export function hl(code){
  return esc(code)
    .replace(/(#[^\n]*)/g,'<span class="c-com">$1</span>')
    .replace(/\b(def|return|import|from|for|in|if|else|elif|while|with|as|class|try|except|lambda|print|and|or|not|None|True|False|np|pd|plt)\b/g,'<span class="c-kw">$1</span>')
    .replace(/('[^']*'|"[^"]*")/g,'<span class="c-str">$1</span>')
    .replace(/\b(\d+\.?\d*)\b/g,'<span class="c-num">$1</span>');
}
export let toastTimer =null;
export function toast(msg,icon){
  var t=$('toast');
  t.innerHTML=(icon||'')+'<span>'+esc(msg)+'</span>';
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){t.classList.remove('on')},2200);
}
export function fmt(n){return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')}

/* 封面插画 */
export let COVER_ICON = {
  chart:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 20h18"/><path d="M6 20v-7M11 20V7M16 20v-11M21 20V4"/></svg>',
  net:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7v6M12 13l-6 3M12 13l6 3" stroke="#fff" stroke-width="1.8"/></svg>',
  bar:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="12" width="4" height="8"/><rect x="9" y="7" width="4" height="13"/><rect x="15" y="4" width="4" height="16"/></svg>',
  line:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 17c4 0 5-9 9-9s5 5 9 3"/></svg>',
  map:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M9 4L3 7v13l6-3 6 3 6-3V4l-6 3-6-3z"/><path d="M9 4v13M15 7v13"/></svg>',
  scatter:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="6" cy="15" r="1.6"/><circle cx="10" cy="9" r="1.6"/><circle cx="14" cy="12" r="1.6"/><circle cx="18" cy="6" r="1.6"/><path d="M4 19c4-1 6-8 14-12" stroke="#fff" stroke-width="1.6"/></svg>'
};
/* ================= 视图切换 ================= */
export let state = {view:'home',cat:'全部',type:'全部',year:'全部',detailId:null,detailTab:'guide',
             workTitle:'',workId:'',drawerOpen:false,drawerType:'',openWork:null,envReady:false};
export let VIEWS = ['home','detail','work','mine'];
export function go(v){
  if(v==='work'&&!state.workTitle){ toast('先在首页输入题目'); return; }
  if(!guardView(v)) return;   /* ~迁移改动：受保护视图先过登录闸门 */
  /* 全屏演示层（#afs）/ 案例复现层（#microgrid-replay）打开时会把 body 锁成
     overflow:hidden。异常路径（中途跳走、层被别处关掉）下这把锁会残留，
     表现是「回到首页却整页滑不动」。这里只清「没有任何全屏层却还锁着」的残留态，
     正常开着层的流程不会走到，不改变原有行为。 */
  var fsOn=($('afs')&&$('afs').classList.contains('on'))
        || ($('microgrid-replay')&&$('microgrid-replay').classList.contains('on'));
  if(!fsOn && document.body.style.overflow) document.body.style.overflow='';
  state.view=v;
  VIEWS.forEach(function(x){
    var el=$('view-'+x);
    if(el) el.classList.toggle('on',x===v);
  });
  $('nv-home').classList.toggle('on',v==='home');
  $('nv-mine').classList.toggle('on',v==='mine');
  $('nv-work').style.display=(v==='work')?'block':'none';
  $('nv-work').classList.toggle('on',v==='work');
  window.scrollTo(0,0);
  if(v==='home') startCarousel();
  if(v==='mine') renderMine();
  syncViewRoute(v);   /* ~迁移改动：把视图同步进 URL，刷新不丢位置 */
}

/* ================= 首页：轮播 ================= */
/**
 * 卡片封面。
 *
 * 候选顺序由 `applyCaseLibrary` 算好：
 *   1) 库里的 `coverImage`（管理员上传 / 生图模型生成，落 `<protoId>/cover/`）；
 *   2) 案例目录里的静态封面 `/cases/<protoId>/cover/cover.jpg`（图随案例走，11 张都在）。
 * 两者都没有才落到内联 SVG 图标 —— 不这么兜的话，任何一张缺失就是碎图。
 *
 * ⚠ 历史的 `/covers/<slug>-cover.png` 从未实现（`ProblemCoverController` 不存在，实测全 404），
 * 已从内置题库里彻底移除，不再作为候选项。
 */
export function pcardHTML(p){
  var cover;
  var src = p.coverImage || p.coverFallback;
  if(src){
    var spare = src === p.coverImage ? p.coverFallback : p.coverImage;
    /* 库封面还没传时（绝大多数案例如此），`coverImage` 和 `coverFallback` 指向同一张静态图，
       此时不该再挂一次同名请求：`this.onerror=null` 只挡递归，挡不住浏览器对同一个 URL 白重试一次。 */
    if(spare === src) spare = '';
    var onerr = spare
      ? ' onerror="this.onerror=null;this.src=\''+esc(spare)+'\'"'
      : ' onerror="this.style.display=\'none\'"';
    cover = '<img class="cover-image" src="'+esc(src)+'" alt="'+esc(p.title)
      +' 预览图" loading="lazy"'+onerr+'>';
  } else {
    cover = COVER_ICON[p.cover]||COVER_ICON.chart;
  }
  return '<button class="pcard" onclick="openDetail(\''+p.id+'\')">'+
    '<div class="cover">'+cover+'</div>'+
    '<span class="ptag">'+
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>'+
      esc(p.tag)+'</span>'+
    (hasPublishedCase(p.id)?'<span class="ptag" style="margin-left:6px;background:#FFF6DC;color:#B25E00">可进入演示</span>':'')+
    '<h3>'+esc(p.title)+'</h3>'+
    '<p>'+esc(p.desc)+'</p>'+
    '<div class="pfoot">'+
      '<span>'+(p.views?fmt(p.views)+' 次浏览':'新收录案例')+'</span>'+
      '<span class="go">查看<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
    '</div>'+
  '</button>';
}
/* ---------- 首页 Hero 轮播：自动播放 + 按钮 / 圆点 / 鼠标拖拽 ---------- */
export let CAR =[];
export let carIdx =0, carPer=3, carMax=0, carStep=312, carTimer=null;
var carOffset=0, carDotIdx=0;
/**
 * 轮播只放**置顶**案例（2026-10-22 用户定版）：未置顶的不进轮播，只落在下方
 * 「全部赛题」网格里。一条都没置顶时整块收起 —— 与其留一条空轨道，不如让英雄区
 * 干净地收在输入框上。
 */
export function renderCarousel(){
  var pinned=PROBLEMS.filter(function(p){return p.pinned});
  var box=document.querySelector('.hero-reco');
  if(box) box.style.display=pinned.length?'':'none';
  CAR=pinned;
  carMeasure();
  var tr=$('car-track');
  if(!tr) return;
  carOffset=CAR.length>carPer?carPer:0;
  carDotIdx=0;
  var before=CAR.slice(-carOffset), after=CAR.slice(0,carPer);
  tr.innerHTML=before.concat(CAR,after).map(pcardHTML).join('');
  /* 窄屏补一次测量：第一次 carMeasure 时轨道还是空的，量不到卡宽。
     手机断点卡宽是 88vw（≈343），沿用桌面步长 312 会让 translateX 与真实
     卡距错位 31px/张 —— 越翻越偏、卡片右侧被视口切掉。
     ⚠ 只在窄屏做：网页端卡宽恒定 296（步长 312），多这一次测量与可能的
     轨道重排纯属多余，属于「改手机端动到了网页端」。 */
  if(isNarrowCarousel()){
    var per=(CAR.length>carPer)?carPer:0;
    carMeasure();
    var per2=(CAR.length>carPer)?carPer:0;
    if(per2!==per){
      carOffset=per2;
      before=CAR.slice(-carOffset); after=CAR.slice(0,carPer);
      tr.innerHTML=before.concat(CAR,after).map(pcardHTML).join('');
    }
  }
  carRender();
}
/** 与 mobile.scss 的主力断点一致：只有窄屏才需要按实测卡宽算步长 */
function isNarrowCarousel(){
  return !!(window.matchMedia && window.matchMedia('(max-width: 820px)').matches);
}
export function carMeasure(){
  var v=$('car-view'); if(!v) return;
  var w=v.clientWidth;
  if(!w||w<200) w=1176;                       /* 视图未渲染时给一个默认宽度 */
  /* 步长：网页端恒定 —— .pcard 296px + gap 16（prototype.scss），沿用原值 312，
     一行不动。只有窄屏才按实测卡宽算（手机断点卡宽是 88vw，写死 312 会错位）。
     ⚠ carStep 是模块级变量，从窄屏切回宽屏必须显式写回 312，否则会残留手机值。 */
  if(isNarrowCarousel()){
    var first=v.querySelector('.car-track .pcard');
    if(first){
      var cw=first.getBoundingClientRect().width;
      if(cw>40) carStep=Math.round(cw+16);
    }
  }else{
    carStep=312;
  }
  carPer=Math.max(1,Math.min(CAR.length,Math.floor((w+16)/carStep)));
  carMax=Math.max(0,CAR.length-carPer);
  if(CAR.length&&carIdx>=CAR.length) carIdx=0;
}
function carRenderPosition(position,animate){
  var tr=$('car-track'); if(!tr) return;
  if(animate===false) tr.style.transition='none';
  tr.style.transform='translateX('+(-position*carStep)+'px)';
  if(animate===false){ tr.offsetHeight; tr.style.removeProperty('transition'); }
}
function carRenderDots(){
  var d=$('car-dots'), h='', dotCount=carMax+1, active=dotCount?carDotIdx%dotCount:0;
  for(var i=0;i<dotCount;i++) h+='<i class="'+(i===active?'on':'')+'" onclick="carGo('+i+')"></i>';
  if(d) d.innerHTML=h;
}
export function carRender(animate){
  carRenderPosition(carOffset+carIdx,animate);
  carRenderDots();
  var pv=$('car-prev'), nx=$('car-next');
  if(pv) pv.disabled=false;
  if(nx) nx.disabled=false;
}
function carStepDot(steps){
  var dotCount=carMax+1;
  if(dotCount<=0||!steps) return;
  carDotIdx=(carDotIdx+steps%dotCount+dotCount)%dotCount;
  carRenderDots();
}
export function carGo(i){ carDotIdx=Math.max(0,Math.min(carMax,i)); carIdx=Math.max(0,Math.min(carMax,i)); carRender(); startCarousel(); }
export function carMove(d){
  if(CAR.length<=carPer) return;
  carStepDot(d);
  var raw=carIdx+d, tr=$('car-track');
  if(raw>=CAR.length){
    carIdx=0;
    carRenderPosition(carOffset+CAR.length);
    finishCarouselWrap(tr);
  }else if(raw<0){
    carIdx=CAR.length-1;
    carRenderPosition(carOffset-1);
    finishCarouselWrap(tr);
  }else{
    carIdx=raw;
    carRender();
  }
  startCarousel();
}
function finishCarouselWrap(tr){
  if(!tr) return;
  tr.addEventListener('transitionend',function onEnd(e){
    if(e.target!==tr||e.propertyName!=='transform') return;
    tr.removeEventListener('transitionend',onEnd);
    carRender(false);
  });
}
function normalizeCarouselTarget(position){
  if(CAR.length<=carPer) return {idx:0,visual:carOffset};
  var count=CAR.length;
  var idx=((position-carOffset)%count+count)%count;
  var min=carOffset-carPer, max=carOffset+count+carPer-1;
  var visual=carOffset+idx;
  var before=visual-count, after=visual+count;
  if(before>=min&&Math.abs(before-position)<Math.abs(visual-position)) visual=before;
  if(after<=max&&Math.abs(after-position)<Math.abs(visual-position)) visual=after;
  return {idx:idx,visual:visual};
}

export function startCarousel(){
  stopCarousel();
  if(!$('car-view')||carMax<=0) return;
  carTimer=setInterval(function(){
    if(state.view!=='home') return;
    carMove(1);
  },3800);
}
export function stopCarousel(){ if(carTimer){clearInterval(carTimer);carTimer=null;} }
export function installCarouselDrag(){
  var v=document.getElementById('car-view');
  var tr=document.getElementById('car-track');
  if(!v||!tr) return;
  var down=false, sx=0, lastX=0, lastTime=0, velocity=0, moved=false;
  var dragDx=0, dragStart=0;
  var renderDrag=function(dx){
    tr.style.transform='translateX('+(-(dragStart*carStep-dx))+'px)';
  };
  var finishDrag=function(){
    var distance=dragDx;
    var target=Math.round(dragStart-distance/carStep);
    var fling=Math.abs(velocity)>0.45;
    if(fling && Math.abs(distance)<carStep*0.5) target=dragStart+(velocity<0?1:-1);
    var snap=normalizeCarouselTarget(target);
    carStepDot(target-dragStart);
    carIdx=snap.idx;
    tr.classList.remove('grabbing');
    if(snap.visual!==dragStart){
      tr.addEventListener('transitionend',function onEnd(e){
        if(e.target!==tr||e.propertyName!=='transform') return;
        tr.removeEventListener('transitionend',onEnd);
        carRender(false);
      });
    }
    carRenderPosition(snap.visual);
    if(state.view==='home') startCarousel();
  };
  v.addEventListener('mouseenter',stopCarousel);
  v.addEventListener('mouseleave',function(){ if(!down&&state.view==='home') startCarousel(); });
  v.addEventListener('pointerdown',function(e){
    if(e.pointerType==='mouse'&&e.button!==0) return;
    down=true; moved=false; sx=lastX=e.clientX; lastTime=Date.now(); velocity=0; dragDx=0;
    dragStart=carOffset+carIdx;
    tr.classList.add('grabbing'); stopCarousel();
    /* 不在 pointerdown 时就 setPointerCapture —— 那会让 pointerup/mouseup 重定向到
       car-view，浏览器因此不在 pcard 按钮上生成 click，inline onclick 失效。
       改为仅在真正开始拖拽（移动超 4px）时才捕获，纯点击不受影响。 */
  });
  v.addEventListener('pointermove',function(e){
    if(!down) return;
    var now=Date.now(), dx=e.clientX-sx, dt=now-lastTime;
    if(Math.abs(dx)>4){
      if(!moved){ try{ v.setPointerCapture(e.pointerId); }catch(err){} }
      moved=true;
    }
    if(dt>0) velocity=(e.clientX-lastX)/dt;
    lastX=e.clientX; lastTime=now; dragDx=dx;
    renderDrag(dx);
    if(moved) e.preventDefault();
  });
  var release=function(e){
    if(!down) return;
    if(e.pointerId!==undefined){
      try{ v.releasePointerCapture(e.pointerId); }catch(err){}
    }
    down=false;
    finishDrag();
  };
  v.addEventListener('pointerup',release);
  v.addEventListener('pointercancel',release);
  /* 拖动过程中松手会触发卡片的 click，这里拦截掉 */
  tr.addEventListener('click',function(e){
    if(moved){ e.preventDefault(); e.stopPropagation(); moved=false; }
  },true);
  window.addEventListener('resize',function(){ carMeasure(); carRender(); });
}

/* ================= 首页：全部赛题筛选 ================= */
export function frowHTML(label,list,cur,setter){
  return '<div class="frow">'+
    '<span class="lbl">'+esc(label)+'</span>'+
    '<div class="opts">'+
      list.map(function(v){
        return '<button class="chip'+(cur===v?' on':'')+'" onclick="'+setter+'(\''+v+'\')">'+esc(v)+'</button>';
      }).join('')+
    '</div>'+
  '</div>';
}
export function renderFilters(){
  $('filters').innerHTML=
    frowHTML('赛别',CATS,state.cat,'setCat')+
    frowHTML('题型',TYPES,state.type,'setType')+
    frowHTML('年份',YEARS,state.year,'setYear');
}
export function setCat(c){ state.cat=c; renderFilters(); renderGrid(); }
export function setYear(y){ state.year=y; renderFilters(); renderGrid(); }
export function setType(t){ state.type=t; renderFilters(); renderGrid(); }
export function filtered(){
  return PROBLEMS.filter(function(p){
    return (state.cat==='全部'||p.cat===state.cat)
        && (state.year==='全部'||p.year===state.year)
        && (state.type==='全部'||p.type===state.type);
  });
}
export function renderGrid(){
  var list=filtered();
  if(!list.length){ $('grid').innerHTML='<div style="grid-column:1/-1;padding:40px;text-align:center;color:#8A9AAD">该筛选条件下暂无赛题</div>'; return; }
  var cls={'国赛本科':'','国赛专科':'g','美赛MCM':'m','美赛ICM':'o'};
  $('grid').innerHTML=list.map(function(p){
    return '<button class="gcard" onclick="openDetail(\''+p.id+'\')">'+
      '<div class="top">'+
        '<span class="tag-c '+(cls[p.cat]||'')+'">'+esc(p.tag||'')+'</span>'+
        (p.level?'<span class="mtag">'+esc(p.level)+'</span>':'')+
      '</div>'+
      '<h4>'+esc(p.title)+'</h4>'+
      (p.desc?'<p>'+esc(p.desc)+'</p>':'')+
      '<div class="mtags">'+(p.tags||[]).map(function(t){return '<span class="mtag">'+esc(t)+'</span>'}).join('')+'</div>'+
    '</button>';
  }).join('');
}

/* ================= 首页：输入 ================= */
export let SAMPLES = [
  '2026 国赛 A 题：中药材热风烘干。圆柱形药材长 25 cm、半径 2 cm，初温 28°C，初始干基含水率 2.55 kg/kg。请建立预热平衡阶段药材内部热传导与水分扩散的数学模型，给出数值计算方法。',
  '2026 国赛 B 题：在半径 1800 m 的圆形区域内有 10–16 个无线电干扰源，机器狗搭载测向机（示向度误差 ±1°，有效接收半径 1000–1500 m）。请给出发现—定位—清除的一般策略，并用模拟器做三次正式测试。',
  '2026 MCM-A 题：建立智能手机锂电池 SOC 的连续时间模型，考虑屏幕亮度、处理器负载、网络活动与环境温度等因素，预测不同使用场景下的耗尽时间并给出续航建议。'
];
export function useSample(i){ $('home-input').value=SAMPLES[i]; $('home-input').focus(); }
=======
>>>>>>> 73800957be8163108af704be245967ff9fbeb556
export function demoProblem(){
  var p=PROBLEMS.filter(function(x){return x.demo})[0];
  if(!p) return;
  state.detailId=p.id;
  setAnimSet(p.id);   /* 按题切换演示集，避免与其它题的演示登记串扰 */
  if(p.id==='p3'){
    var m=outsourcedCase('p3');
    openMicrogridReplay(m&&m.replayHtml?m.replayHtml:undefined);
    return;
  }
  state.workTitle=p.tag+'：'+p.title;
  startWork(state.workTitle,true);
}

export function sendFromHome(){
  var v=$('home-input').value.trim();
  /* ~接入改动：只传了题目文件也算「可以开始演易」*/
  var paper=attachProblemTitle('home');
  if(!v&&!paper){ toast('请先在输入框写下题目，或点「上传题目」把题目文件传上来'); return; }
  /* ~接入改动（2026-10-14）：与 analysisRef 同一判据的准入闸 —— 题面太短又没有
     题目文件就拦下，别开出一条注定跑不动的任务（对话区连一句话都发不出去）。 */
  var H=getAnalysisHooks();
  var ref=(H&&H.resolveCase)?H.resolveCase('', v||paper, false, attachHasProblem('home')):null;
  if(!ref){ toast('这道题还开不了工：把题干写全一点（不少于 20 字），或传一份题目文件'); return; }
  startWork(v||paper);
}

export function openDetail(id){
  state.detailId=id;
  runtime.animFull=true;   /* 详情页看的是平台已完赛案例：5 张演示全部可回看 */
  setAnimSet(id);   /* 按题切换演示集：C 题→mod-，E 题→emod- */
  var p=PROBLEMS.filter(function(x){return x.id===id})[0];
  if(!p) return;
  $('d-title').textContent=p.title;
  /* 元数据按「有才显示」拼：新收录的案例没有难度 / 建议队伍 / 浏览量，
     照旧全量拼会渲染出「难度：undefined」这种脏数据。 */
  var dmeta=[
    '<span>'+ICON.guide.replace('width="16" height="16"','width="14" height="14"')+esc(p.tag||'案例')+'</span>'
  ];
  if(p.cat) dmeta.push('<span>赛别：'+esc(p.cat)+'</span>');
  if(p.year) dmeta.push('<span>年份：'+esc(p.year)+'</span>');
  if(p.level) dmeta.push('<span>层次：'+esc(p.level)+'</span>');
  if(p.diff) dmeta.push('<span>难度：'+esc(p.diff)+'</span>');
  if(p.team) dmeta.push('<span>建议队伍：'+esc(p.team)+'</span>');
  if(p.views) dmeta.push('<span>'+fmt(p.views)+' 次浏览</span>');
  $('d-meta').innerHTML=dmeta.join('');
  renderDetailPanels(p);
  setDetailTab('guide');
  go('detail');
}

<<<<<<< HEAD
export let BOOK =[
 {t:'题目重述与信息结构',html:
  '<h3>一、题目重述与信息结构</h3>'+
  '<p>某小区建有微网，内部含<b>光伏电站</b>与<b>储能电站</b>，并与外部电网相连。每日 0:00 需制定当天 144 个时段（10 min/段）的<b>计划购电曲线</b>，全天结束后储能荷电状态须回到初始值。</p>'+
  '<p>四个问题的差别，本质上是<b>决策时可获得的信息</b>不同：</p>'+
  '<ul>'+
  '<li><b>问题一</b>：电价、负载、光伏全部已知 → 纯确定性优化，是后面三问的基准；</li>'+
  '<li><b>问题二</b>：电价确定，负载与光伏当天未知 → 需要预测，缺口按 <span class="mono">5 倍</span>电价紧急购电；</li>'+
  '<li><b>问题三</b>：增加 0:00 / 6:00 / 12:00 / 18:00 四次光伏预报 → 可以中途修正计划，但要付偏差成本（低于计划部分 50%，高于计划部分 1.5 倍）；</li>'+
  '<li><b>问题四</b>：外网电价实时波动且与供电缺口相关 → 重算问题二、三。</li>'+
  '</ul>'+
  '<p><b>储能关键参数</b>（附录1）：容量 12000 kWh，最大充放功率 5000 kW（单时段 ≤ 833.33 kWh），初始 / 0:00 储电量 6000 kWh，运行区间 [1200, 10800] kWh，充放电效率 90%。</p>'+
  '<div class="note">写这一步的关键是画出一张"信息时序图"：每个时刻你知道什么、不知道什么、能改什么。评委一眼就能看出你是否理解了四个问题的递进关系。</div>'},
 {t:'数据预处理与探索性分析',html:
  '<h3>二、数据预处理与探索性分析</h3>'+
  '<p>附件2 给出 2025-01-01 至 12-31 共 365 天 × 144 时段的负载与光伏真值，附件1 给出典型日的电价与光伏预测值。预处理建议：</p>'+
  '<ul>'+
  '<li><b>日历对齐</b>：把每个时段映射为 (年, 月, 日, 时段序号)，并生成星期标签；</li>'+
  '<li><b>缺测与异常</b>：用同星期类型的邻近时段插值；光伏夜间恒为 0，不要当成缺失值；</li>'+
  '<li><b>星期分层</b>：<span class="kv">负载天然分成两类</span> —— 周五/周六一类，周日至周四一类，两类均值差异显著，分开建模可明显降低预测误差；</li>'+
  '<li><b>季节性</b>：光伏出力随月份呈明显起伏，冬夏差可达数倍。</li>'+
  '</ul>'+
  '<div class="formula">MAPE = (1/n)·Σ |y − ŷ| / y × 100%</div>'+
  '<p>探索阶段至少产出三张图：典型日（春分 / 夏至 / 秋分 / 冬至）负载与光伏曲线、全年日总电量热力图、分时电价阶梯图。</p>'+
  '<div class="note">红线：预测时只能用当天 0:00 之前的信息，任何"用了当天真值"的做法都属于数据穿越，会被直接判为无效。</div>'},
 {t:'模型骨架：单日 MILP',html:
  '<h3>三、四个问题共用的 MILP 骨架</h3>'+
  '<p>决策变量（t = 1…144）：</p>'+
  '<ul>'+
  '<li><span class="mono">g_t</span> —— 第 t 时段从外网计划购入的电量（kWh）；</li>'+
  '<li><span class="mono">c_t</span> / <span class="mono">d_t</span> —— 储能充电量 / 放电量（kWh）；</li>'+
  '<li><span class="mono">S_t</span> —— 时段末储电量（kWh）；</li>'+
  '<li><span class="mono">u_t ∈ {0,1}</span> —— 第 t 时段储能是否处于充电状态。</li>'+
  '</ul>'+
  '<div class="formula">min　Σ_t p_t · g_t\n'+
  's.t.　g_t + d_t + PV_t = L_t + c_t　　　　   (功率平衡)\n'+
  '　　　S_t = S_{t−1} + c_t − d_t / η　　　　   (储能递推, η = 0.9)\n'+
  '　　　1200 ≤ S_t ≤ 10800,　S_0 = S_144 = 6000\n'+
  '　　　c_t ≤ 833.33·u_t,　d_t ≤ 833.33·(1 − u_t)   (充放互斥)</div>'+
  '<p>最后一行是本题最容易被忽略的约束。若不加 0-1 变量（或等价的 Big-M / 互补约束），求解器会得到"同一时段既充又放"的假最优解，因为充放效率差会让能量在纸面上凭空增值。</p>'+
  '<div class="note">灵敏度好素材：改变 S_min（1200 → 1500 kWh）后总费用只上升约 0.35%，说明运行区间下界不是敏感参数；而效率的写法（单侧折算 vs 双侧开方）对结果的影响明显更大。</div>'},
 {t:'从问题一到问题四的升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题二：预测 + 安全裕量</h3>'+
  '<p>负载用随机森林（输入为 Lag-1…Lag-7 同 时段值、时段序号、星期类别），光伏用近 3 日同 时段滑动平均。训练按月滚动，只用历史数据。<span class="kv">关键是引入安全裕量系数 α</span>：把预测负载上抬 α 后再做计划，用"多买一点"的确定性成本去对冲"缺口按 5 倍结算"的风险。</p>'+
  '<div class="formula">L̂_t = (1 + α) · L_pred,t</div>'+
  '<p>α 需要在网格上搜索：太小则紧急购电频繁，太大则日常浪费，全年总费用对 α 呈明显的 U 型曲线。本题最优取 α = 0.02。</p>'+
  '<h3 style="font-size:14.5px">问题三：多阶段滚动 + 双向违约</h3>'+
  '<p>每次预报到手后重新优化剩余时段。若新方案带来的期望节省小于设定阈值 θ，则维持原计划不变，避免"为了修正而修正"。实际与计划的偏差按规则双向结算：</p>'+
  '<div class="formula">费用 = Σ p_t·g_t^计划 + 0.5·Σ p_t·(g_t^计划 − g_t^实际)⁺ + 1.5·Σ p_t·(g_t^实际 − g_t^计划)⁺ + 5·Σ p_t·e_t</div>'+
  '<h3 style="font-size:14.5px">问题四：电价不确定</h3>'+
  '<p>电价不再是固定的分时表，而是随时间波动的随机变量，且与系统供电缺口正相关。应对办法是先按峰谷平与缺口水平分层做电价预测，再把不确定电价作为输入重算问题二、三。</p>'},
 {t:'结果、灵敏度与稳健性',html:
  '<h3>五、结果与灵敏度分析</h3>'+
  '<p>四个问题的参考结果（报告区间 2025-02-01 至 12-31，共 334 天）：</p>'+
  '<table><tr><th>问题</th><th>场景</th><th>关键结果</th></tr>'+
  '<tr><td>问题一</td><td>确定信息 · 单日</td><td>购电量 59482.70 kWh / 费用 35126.95 元</td></tr>'+
  '<tr><td>问题二</td><td>负载光伏未知 · 全年</td><td>1369.18 万元，紧急购电占 6.0%（α = 0.02）</td></tr>'+
  '<tr><td>问题三</td><td>四次光伏预报</td><td>1535.07 万元，紧急购电降至 1.31%</td></tr>'+
  '<tr><td>问题四-2</td><td>电价波动 · 重算问题二</td><td>1471.70 万元</td></tr>'+
  '<tr><td>问题四-3</td><td>电价波动 · 重算问题三</td><td>1787.47 万元</td></tr></table>'+
  '<p>值得写进论文的几个灵敏度结论：</p>'+
  '<ul>'+
  '<li>是否引入 0:00 之外的预报时刻：逐个加入后总费用单调下降但<b>边际收益递减</b>，说明引入是有必要的，但不必追求更多时刻；</li>'+
  '<li>紧急购电倍数从 3 增到 10，全年总费用近似<b>线性上升</b>（约 1535 → 1740 万元）—— 阶段一求解不依赖紧急购电价格，价格只影响最终结算；</li>'+
  '<li>波动电价下把安全裕量提高到 α = 0.05，紧急购电量确实大幅下降，但全年总费用反而回升到 1827.27 万元 —— 因为超取部分要按 1.5 倍结算，<b>"多买"同样是成本</b>。这说明最优安全裕量取决于结算规则本身，不是一个固定经验值。</li>'+
  '</ul>'+
  '<div class="note">最后一条是很好的创新点：它说明"最优安全裕量"依赖于结算规则本身，而不是一个固定经验值。很多论文只做到 α 网格搜索就停了。</div>'},
 {t:'模型评价与论文写作',html:
  '<h3>六、模型评价与论文写作要点</h3>'+
  '<h3 style="font-size:14.5px">优点</h3>'+
  '<ul>'+
  '<li>四个问题共用一个 MILP 骨架，只改输入与结算规则，论文结构紧凑、代码可复用；</li>'+
  '<li>明确论证了"必须用预测值而不是真实值"：用真实数据回代时紧急购电恒为 0，机制失去意义 —— 这是很有说服力的反证检验；</li>'+
  '<li>对照组包含拥有完美信息的三种启发式策略，检验严格。</li>'+
  '</ul>'+
  '<h3 style="font-size:14.5px">局限与改进</h3>'+
  '<ul>'+
  '<li>随机森林是点预测，未给出区间；下一步可用分位数回归 / LightGBM 输出预测分布，做随机规划或分布鲁棒优化；</li>'+
  '<li>未考虑储能循环老化成本，容量衰减在长周期滚动中不可忽略；</li>'+
  '<li>电价预测仅按峰谷平分层，未刻画缺口—电价之间的动态反馈。</li>'+
  '</ul>'+
  '<div class="note">论文结构建议：摘要（务必写关键数字）→ 问题重述 → 假设与符号说明（<b>记得补"单位"列</b>）→ 数据分析 → 问题一～四模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录（代码 + result1.xlsx ～ result4-3.xlsx 文件说明）。</div>'}
];
/* E 题（p5 · SEM 广告投放）实训指导书 —— 与 BOOK 同构，按题切换 */
export let BOOK_E =[
 {t:'题目重述与信息结构',html:
  '<h3>一、题目重述与信息结构</h3>'+
  '<p>某公司 2025 年在搜索引擎投放 SEM 广告，素材组织为<b>推广单元 × 关键词 × 出价</b>三层。附件给出三张表：附件1 为推广单元与关键词的基础信息，附件2 为全年逐日投放日志（展现 / 点击 / 消费 / 转化），附件3 为关键词分类指标。需在预算约束下给出选词、出价与投放节奏的最优策略。</p>'+
  '<p>四个问题的递进，本质是<b>决策粒度</b>与<b>不确定性</b>不同：</p>'+
  '<ul>'+
  '<li><b>问题一</b>：检验原投放策略合理性，识别效益时间规律与星期规律 → 描述性诊断；</li>'+
  '<li><b>问题二</b>：按四象限把关键词分为黄金 / 重点 / 潜力 / 问题四类 → 分类治理；</li>'+
  '<li><b>问题三</b>：建立推广单元级投放模型，做选词与预算再分配 → 单元级最优；</li>'+
  '<li><b>问题四</b>：在不确定性下给出六项指标的期望范围 → 风险约束下的决策。</li>'+
  '</ul>'+
  '<p><b>规模核对</b>：全年 7726 个推广单元，5 个方案下共 12 个推广单元参与择优；预算上限取 2025 实测值，因此问题三是「再分配」而非「追加预算」。</p>'+
  '<div class="note">写这一步的关键是画出「三附件 × 四问」对应矩阵：哪张表答哪一问、缺什么字段、要做什么预处理。评委一眼就能看出是否理清了数据结构。</div>'},
 {t:'数据预处理与探索性分析',html:
  '<h3>二、数据预处理与探索性分析</h3>'+
  '<p>预处理建议：</p>'+
  '<ul>'+
  '<li><b>字段对齐</b>：把附件2 的逐日日志按推广单元 × 关键词 × 日期拼成主表，与附件1 的出价、附件3 的指标做 join；</li>'+
  '<li><b>缺测与异常</b>：消费为 0 但点击 > 0 的记录按同单元同星期插值；转化漏斗顶端为 0 的关键词单独标记，不参与均值；</li>'+
  '<li><b>星期规律</b>：效益（转化 / 消费）按星期分层，周一至周四一类、周五一类、周末一类，三类差异显著；</li>'+
  '<li><b>时间规律</b>：效益在一天内呈「双峰」（上午 9–11、晚间 20–22），投放节奏应随峰调整。</li>'+
  '</ul>'+
  '<div class="formula">效益率 = 转化量 / 消费量　；　点击率 = 点击量 / 展现量</div>'+
  '<p>探索阶段至少产出三张图：全年日效益热力图、星期 × 时段效益矩阵、四象限分类散点（横轴消费、纵轴转化）。</p>'+
  '<div class="note">红线：分类阈值只能用历史数据标定，任何「用当天转化给当天分类」的做法都属于数据穿越，会被直接判为无效。</div>'},
 {t:'效益指标与饱和响应函数',html:
  '<h3>三、效益指标与饱和响应函数</h3>'+
  '<p>效益指标体系把原始投放量折成可比的效益分数：</p>'+
  '<ul>'+
  '<li><span class="mono">展现 → 点击</span>：点击率；</li>'+
  '<li><span class="mono">点击 → 转化</span>：转化率；</li>'+
  '<li><span class="mono">转化 / 消费</span>：效益率（ROI 的倒数口径）。</li>'+
  '</ul>'+
  '<p>关键词出价 B 与获得流量呈<b>饱和型</b>关系：低出价段近似线性上升，超过拐点后边际递减，最终趋于上限。</p>'+
  '<div class="formula">f(B) = A · B / (B + τ)　；　f′(B) = A · τ / (B + τ)²</div>'+
  '<p>τ 为半饱和出价（f = A/2 处的 B 值），A 为流量上限。参数由历史同单元同档位数据拟合；拟合时以残差平方和为目标，对 τ 施加非负约束。</p>'+
  '<div class="note">饱和型而非线性型的关键意义：高回报关键词优先填到拐点，超过拐点后再投不如把预算转给其他单元 —— 这是问题三预算再分配的依据。</div>'},
 {t:'从问题一到问题四的升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题一：策略合理性诊断</h3>'+
  '<p>不用建最优模型，只检验原策略：按效益率排序，看头部关键词是否拿到匹配预算、尾部是否还在浪费。效益时间规律与星期规律用同期均值对比即可。</p>'+
  '<h3 style="font-size:14.5px">问题二：关键词四象限分类</h3>'+
  '<p>以消费为横轴、转化为纵轴（或效益率为纵轴），用双阈值把关键词分入四类：</p>'+
  '<ul>'+
  '<li><b>黄金词</b>：高消费高转化 → 维持；</li>'+
  '<li><b>重点词</b>：低消费高转化 → 加预算；</li>'+
  '<li><b>潜力词</b>：低消费低转化但点击率尚可 → 择机承接；</li>'+
  '<li><b>问题词</b>：高消费低转化 → 释放预算。</li>'+
  '</ul>'+
  '<p>阈值用历史数据分位数标定，并做 ±10% 扰动检验稳健性。</p>'+
  '<h3 style="font-size:14.5px">问题三：单元级投放模型</h3>'+
  '<p>在预算上限（= 2025 实测）约束下，求各推广单元的出价与预算分配最大化总期望转化：</p>'+
  '<div class="formula">max　Σ_u A_u · B_u / (B_u + τ_u)　s.t.　Σ_u B_u ≤ B_total,　B_u ≥ 0</div>'+
  '<p>由 KKT 条件，最优解满足「各单元边际效益相等」：<span class="mono">A_u · τ_u / (B_u + τ_u)² = λ</span>（公共 λ）。预算转移规则：问题词释放 → 重点词承接 + 潜力词择机承接，总量守恒。</p>'+
  '<h3 style="font-size:14.5px">问题四：不确定性下的决策</h3>'+
  '<p>把 A_u、τ_u 视为随机变量，用 CVaR 约束给出六项指标（总展现 / 总点击 / 总消费 / 总转化 / 效益率 / 紧急购流量级）在置信水平下的期望范围，并以区间形式交付。</p>'},
 {t:'结果、灵敏度与稳健性',html:
  '<h3>五、结果与灵敏度分析</h3>'+
  '<p>分类阈值 ±10% 扰动下，四类关键词的成员变动不超过 8%，说明阈值稳健；单元级再分配后总期望转化相对原策略有提升，问题词预算占比明显下降。</p>'+
  '<p>值得写进论文的几个灵敏度结论：</p>'+
  '<ul>'+
  '<li><b>半饱和出价 τ</b>：τ 偏大时最优解更「平均」，τ 偏小时更「集中」—— 预算集中度对 τ 敏感；</li>'+
  '<li><b>预算上限</b>：再分配在「上限 = 2025 实测」下成立，若上限上浮 10%，增量预算优先填重点词而非黄金词（黄金词已近饱和）；</li>'+
  '<li><b>CVaR 置信水平</b>：从 90% 提到 95%，六项指标区间展宽，效益率下界明显下移 —— 说明尾部风险主要来自效益端而非消费端。</li>'+
  '</ul>'+
  '<div class="note">最后一条是很好的创新点：它把不确定性的量级定位在效益端，而不是简单地说「总预算有风险」。</div>'},
 {t:'模型评价与论文写作',html:
  '<h3>六、模型评价与论文写作要点</h3>'+
  '<h3 style="font-size:14.5px">优点</h3>'+
  '<ul>'+
  '<li>四个问题共用一套「效益指标 + 饱和响应」骨架，只改粒度与约束，论文结构紧凑、代码可复用；</li>'+
  '<li>问题三给出 KKT 解析条件，把「预算再分配」从启发式升级为可解释的最优性条件；</li>'+
  '<li>问题四用 CVaR 而非均值，区间交付贴合题面要求。</li>'+
  '</ul>'+
  '<h3 style="font-size:14.5px">局限与改进</h3>'+
  '<ul>'+
  '<li>饱和响应参数 τ 用历史均值拟合，未考虑竞争环境动态变化；下一步可用贝叶斯方法在线更新；</li>'+
  '<li>四象限分类为静态，未刻画关键词类别的迁移；可引入马尔可夫转移；</li>'+
  '<li>CVaR 假设指标近似正态，重尾时需换经验分布。</li>'+
  '</ul>'+
  '<div class="note">论文结构建议：摘要（务必写六项指标区间）→ 问题重述 → 假设与符号说明（<b>记得补"单位"列</b>）→ 数据分析 → 问题一～四模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录（代码 + result1.xlsx ～ result4.xlsx 文件说明）。</div>'}
];
/* p1（2026 国赛 A 题 · 中药材热风烘干）实训指导书 —— 与 BOOK 同构，按题切换 */
export let P1_BOOK =[
 {t:'题目重述与信息结构',html:
  '<h3>一、题目重述与信息结构</h3>'+
  '<p>某中药材形状大致呈<b>圆柱形</b>：长 25 cm、半径 2 cm。烘干开始时药材温度 <b>28°C</b>、干基含水率 <b>2.55 kg/kg</b>。热风烘干分<b>预热平衡</b>与<b>恒温干燥</b>两阶段，烘房温度与水分浓度随时间变化（附件1）。四个问题是<b>同一套热湿耦合 PDE 的逐级加深</b>：</p>'+
  '<ul>'+
  '<li><b>问题一</b>：预热平衡阶段（0-1800 s），附录2 常物性 → 建立温度与水分浓度模型，填表1/表2；</li>'+
  '<li><b>问题二</b>：整个烘干过程（2-3 天），附录3 变物性 → 填表3/表4；</li>'+
  '<li><b>问题三</b>：在问题二基础上求各处水分 &lt;0.15 kg/kg 所需烘干时长（h）→ 填表5；</li>'+
  '<li><b>问题四</b>：考虑水分流失导致的<b>半径收缩</b>（附件2：2→1.198 cm），附录4 物性 → 动边界模型，填表6。</li>'+
  '</ul>'+
  '<p><b>关键简化</b>：长径比 25/2 = 12.5 ≫ 1，轴向梯度可忽略 → <b>径向一维</b>柱坐标模型即可（这是本题第一个得分点）。</p>'+
  '<div class="note">这一步的关键是画出"烘房环境 → 表面对流 → 内部扩散"的能量/质量双通道结构图，标清四问共用的控制方程与各自不同的物性来源（附录2/3/4）。评委一眼就能看出你是否抓住了"一套 PDE、四套参数"的主线。</div>'},
 {t:'物理机理与控制方程',html:
  '<h3>二、物理机理与控制方程</h3>'+
  '<p>药材内部同时发生<b>导热</b>与<b>水分扩散</b>，两者在表面通过对流与烘房环境耦合：</p>'+
  '<div class="formula">质量：∂C/∂t = (1/r)·∂/∂r( r·D(C,T)·∂C/∂r )\n'+
  '能量：ρ(C)·cp(C)·∂T/∂t = (1/r)·∂/∂r( r·k(C)·∂T/∂r )</div>'+
  '<p><b>边界条件（Robin 第三类）</b>：</p>'+
  '<ul>'+
  '<li>表面 r=R：&nbsp;-k·∂T/∂r = h·(T|R − Ta(t))，&nbsp;&nbsp;-D·∂C/∂r = km·(C|R − Ca(t))；</li>'+
  '<li>中心 r=0：轴对称，∂T/∂r = ∂C/∂r = 0。</li>'+
  '</ul>'+
  '<p>其中 Ta(t)、Ca(t) 由<b>附件1 线性插值</b>给出（28→50.25°C、0.0196→0.0503 kg/kg，覆盖 0-14400 s 预热段；之后按恒温 50.25°C / 0.0499 处理）。对流换热系数 h = 25 W/(m²·K)，对流传质系数 km = 8×10⁻⁷ m/s。</p>'+
  '<div class="note">本题最易踩坑：① 把"水分浓度"当体积浓度处理——题给的是干基含水率 kg/kg，扩散方程形式不变但物性公式都按它定义；② 忘记中心胞元体积是 r=0 处的四分之一圆（dr²/8），直接套内部胞元格式会导致中心通量凭空翻倍。</div>'},
 {t:'数值方法：有限体积离散',html:
  '<h3>三、数值方法：有限体积法（FV）</h3>'+
  '<p>沿半径取 <b>21 个节点</b>（r = 0, 0.1, …, 2.0 cm，dr = 0.1 cm），对每个环形胞元做质量/能量守恒：</p>'+
  '<ul>'+
  '<li><b>内部胞元</b>（2πr_m·dr）：净通量 = 右面流入 − 左面流出，界面系数取相邻节点算术平均；</li>'+
  '<li><b>中心胞元</b>（体积 dr²/8）：只有右面 flux[0] 流入 → dC[0] = flux[0]/(dr²/8)；</li>'+
  '<li><b>表面半胞元</b>：内部扩散补给（−flux[-1]）减去表面对流传质（km·R·(C|R−Ca)）→ 这是<b>符号最容易写反</b>的地方；</li>'+
  '<li><b>时间推进</b>：显式 Euler，dt = 0.5 s（由 D·dt/dr² &lt; 1/4 限制，全程稳定）。</li>'+
  '</ul>'+
  '<div class="formula">dC[-1] = ( −flux[-1] − km·R·(C[-1]−Ca) ) / ( R·dr )</div>'+
  '<p>问题四引入 <b>Landau（ξ = r/R(t)）坐标</b>把变域问题映射到固定域 [0,1]：扩散项除以 R(t)²，另产生一个指向中心的对流项 (ξ·Ṙ/R)·∂C/∂ξ——收缩"泵送效应"由此显式进入方程。</p>'+
  '<div class="note">自检三件套：① 干燥中后期 Cmax 单调下降且无振荡；② 预热段内部节点水分几乎不动（D 小 4 个量级）；③ 时间步减半结果不变（收敛性）。三条都过，数值解才算站得住。</div>'},
 {t:'从问题一到问题四的模型升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题一：预热平衡（附录2 常物性）</h3>'+
  '<p>ρ=820 kg/m³、cp=2600 J/(kg·K)、k=0.36 W/(m·K) 均为常数，D = 7×10⁻⁹·e^(−0.89C)。结果特征：<b>热快湿慢</b>——1800 s 全场温度 28→33.4~36.6°C，而水分只在表面约 0.1 cm 薄层内下降（表面 2.55→1.312，内部仍 2.55）。</p>'+
  '<h3 style="font-size:14.5px">问题二：全过程（附录3 变物性）</h3>'+
  '<p>ρ=650+128C、cp=1450+2736·C/(C+1)、k=0.21+0.38·C/(C+1)、D=2.4×10⁻³·e^(−0.45C)·e^(−3850/T)。D 对温度<b>指数敏感</b>：升温到 50°C 后 D 增大约一个量级，干燥明显加速；3 h 时中心水分 2.19、表面 1.01 kg/kg。</p>'+
  '<h3 style="font-size:14.5px">问题三：烘干时长判定</h3>'+
  '<p>沿用问题二模型，监测 Cmax(t) = max_r C(r,t)，首次降到 <b>0.15 kg/kg</b> 的时刻即烘干时长：<b>16.87 h</b>。注意判据是"各处"——中心永远是最后达标点。</p>'+
  '<h3 style="font-size:14.5px">问题四：动边界收缩（附录4 + 附件2）</h3>'+
  '<p>ρ=760+90C、cp=1850+2150·C/(C+1)、k=0.12+0.20·C/(C+1)、D=4.2×10⁻⁴·e^(−0.30C)·e^(−3850/T)；半径按附件2 从 2 cm 收缩到 1.198 cm。虽然扩散路径缩短，但附录4 的 D 比附录3 低约 <b>5 倍</b>，烘干时长反而延长至 <b>21.49 h</b>（结束时 R = 1.207 cm）——<b>物性差异主导、几何收缩次要</b>。</p>'},
 {t:'结果、灵敏度与稳健性',html:
  '<h3>五、结果与灵敏度分析</h3>'+
  '<p>四问的参考结果（有限体积法，21 节点，dt=0.5 s）：</p>'+
  '<table><tr><th>问题</th><th>阶段</th><th>关键结果</th></tr>'+
  '<tr><td>问题一</td><td>1800 s 预热平衡</td><td>中心 33.4188°C / 表面 36.5905°C；表面水分 1.312，内部 2.55</td></tr>'+
  '<tr><td>问题二</td><td>3 h 全过程</td><td>中心 49.81°C（趋近烘房）；中心水分 2.19 / 表面 1.01</td></tr>'+
  '<tr><td>问题三</td><td>Cmax&lt;0.15</td><td>烘干时长 <b>16.87 h</b></td></tr>'+
  '<tr><td>问题四</td><td>动边界收缩</td><td>烘干时长 <b>21.49 h</b>，R 由 2 → 1.207 cm</td></tr></table>'+
  '<p>值得写进论文的几个灵敏度结论：</p>'+
  '<ul>'+
  '<li>扩散系数前置常数 ×2（其余不变），问题三烘干时长约<b>缩短 35%</b>——干燥后期由内部扩散控制，D 是第一敏感参数；</li>'+
  '<li>对流换热系数 h ±20%，只影响预热段升温快慢（±0.4°C 量级），对 16.87 h 的烘干时长几乎无影响——因为后期瓶颈在内部扩散而非表面传热；</li>'+
  '<li>问题四若<b>忽略收缩</b>（固定 R=2 cm + 附录4 物性），烘干时长约 27 h，比动边界模型长 26%——收缩的"路径缩短"效应贡献显著但不足以抵消物性放慢。</li>'+
  '</ul>'+
  '<div class="note">最后一条是很好的讨论点：动边界同时带来两种相反效应——路径变短（加快）与对流泵送指向中心（减慢），净效应是加快约 5.5 h。很多论文只算几何效应不写对流项，会被追问。</div>'},
 {t:'模型评价与论文写作',html:
  '<h3>六、模型评价与论文写作要点</h3>'+
  '<h3 style="font-size:14.5px">优点</h3>'+
  '<ul>'+
  '<li>四问共用一套径向一维热湿耦合 FV 骨架，只换物性函数与网格映射（固定域 / Landau 域），论文结构紧凑、代码可复用；</li>'+
  '<li>有限体积天然守恒，表面通量、中心胞元、动边界对流项都有明确的物理意义，答辩好讲；</li>'+
  '<li>结果给出"热快湿慢""物性主导几何"等机理结论，不止于填表。</li>'+
  '</ul>'+
  '<h3 style="font-size:14.5px">局限与改进</h3>'+
  '<ul>'+
  '<li>忽略轴向梯度与端面效应（长径比 12.5 下端面贡献约 4%，可在论文中用修正因子说明）；</li>'+
  '<li>未显式考虑蒸发潜热在内部的相变耗热（简化为表面效应），更精细可引入蒸发-冷凝源项；</li>'+
  '<li>附件2 半径数据只有 145 个点，长时段用线性插值，收缩速率 Ṙ 的估计有锯齿，可用样条平滑改进。</li>'+
  '</ul>'+
  '<div class="note">论文结构建议：摘要（务必写关键数字 16.87 h / 21.49 h）→ 问题重述 → 假设与符号说明（<b>记得补"单位"列</b>）→ 机理分析与控制方程 → 问题一～四模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录（代码 + result1.xlsx ～ result4.xlsx 文件说明）。</div>'}
];

/* 当前激活指导书 —— 进题时由 setAnimSet() 切换；renderDetailPanels 读它而非直接读 BOOK */
export let BOOK_CUR = BOOK;

/* 详情页「代码」面板这一次渲染出来的文件（{name,text}）。
   为什么留一份：文件正文里全是引号和换行，塞不进 inline onclick ——
   按钮只带下标，取正文走这张表（见 openCaseCodeSandbox）。 */
export let CASE_CODE_FILES = [];

/* 详情页「赛题数据」这一次渲染出来的文件（{name,url,size}，category='data'）。
   和 CASE_CODE_FILES 同理：URL 不进 inline onclick，按钮只负责触发，数据从这张表取。
   「在沙箱上运行」也读它 —— 数据清单要跟着代码一起交给沙箱。 */
export let CASE_DATA_FILES = [];

/** 代码步骤标题：「第 3 步 · 数据预处理」；没填标题就只显示步号（2026-10-23） */
function codeStepTitle(file,index){
  var title=file&&typeof file.title==='string'?file.title.trim():'';
  return '第 '+(index+1)+' 步'+(title?' · '+title:'');
}

/** 代码卡片副行：真实文件名 + 一句话说明 + 沙箱适配性 */
function codeStepMeta(file){
  var bits=[];
  if(file&&file.name) bits.push('<code>'+esc(file.name)+'</code>');
  var note=file&&typeof file.note==='string'?file.note.trim():'';
  if(note) bits.push('<span>'+esc(note)+'</span>');
  /* 沙箱（浏览器 Pyodide）装不上 sklearn / lightgbm / 多进程 —— 先标出来，别让读者白试 */
  if(file&&file.needsEnv) bits.push('<span class="code-needs-env">需完整 Python 环境</span>');
  return bits.join('');
}

export function renderDetailPanels(p){
  var managed=outsourcedCase(p.id);
  /* 空态卡片。⛔ 必须用浅色 .case-empty —— 原来用的 .stage-empty 是深色动画台的
     样式（color:#fff + position:absolute;inset:0），放进白色 .card 里会「白字白底」
     且整块脱离文档流，卡片塌成一条 40px 白条：用户看到的就是「案例内容一片空白」。
     2026-10-16 实测（占位矩形落在 0,0,1418,802＝整个视口）后改掉。 */
  var missingCard=function(title,hint){
    return '<div class="card"><div class="card-b"><div class="case-empty"><b>'+esc(title)+'</b><span>'+esc(hint)+'</span></div></div></div>';
  };
  /* 案例库没取到东西时，把真实原因写进空态 —— 否则 401 / 404 / 超时在前端
     长得一模一样，全是「什么都没有」（stores/outsourcedCases.ts 的 error 此前无人读）。 */
  var loadErr=outsourcedCaseError();
  if(!managed){
    var empty=loadErr
      ? missingCard('案例库暂时取不到数据','接口 /api/smyy/cases 返回：'+loadErr+'。请确认后端已启动并已加载案例接口，或当前账号已登录。')
      : missingCard('该题案例内容尚未收录','请管理员进入「案例管理」提交实训指导书、可视化演示、代码和成果。');
    $('panel-guide').innerHTML=empty;
    $('panel-anim').innerHTML=empty;
    $('panel-code').innerHTML=empty;
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,null);
    wireResultFiles();
    window._bookReady=true;
    return;
  }
  /* 案例成果统一由双 Tab 面板渲染，避免后端单文件成果破坏页面结构。 */
  if(managed.status==='BLANK'){
    var blankCard=missingCard('该案例为空白占位','请在「案例管理」中提交实训指导书、可视化演示、代码和成果。');
    $('panel-guide').innerHTML=blankCard;
    $('panel-anim').innerHTML=blankCard;
    $('panel-code').innerHTML=blankCard;
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,managed);
    wireResultFiles();
    window._bookReady=true;
    return;
  }
  if(managed.guideHtml || managed.animationHtml || managed.animationSegmentsJson || managed.guideFilesJson || managed.codeText || managed.codeFilesJson || managed.resultHtml || managed.resultFilesJson){
    var sectionCard=function(title,content,kind,codeIdx,meta){
      if(!content) return missingCard(title+'尚未录入','请在「案例管理」中替换该板块。');
      if(kind==='code') return '<div class="card"><div class="card-h">'+ICON.code+'<h3>'+esc(title)+'</h3><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'代码已复制\')">复制</button>'+
        '<button class="btn-ghost" data-code-idx="'+(typeof codeIdx==='number'?codeIdx:-1)+'" onclick="openCaseCodeSandbox(this)">在沙箱上运行</button></div>'+
        (meta?'<div class="code-meta">'+meta+'</div>':'')+
        '<div class="card-b" style="padding:0"><div class="code-box"><div class="code-top"><span class="f">'+esc(title)+' · Python / 源代码</span><div class="grow"></div><button onclick="toast(\'代码已复制到剪贴板\')">复制</button></div><pre class="code">'+hl(content)+'</pre><div class="run-out"><span class="lbl">SOURCE FILE</span><span>'+esc(title)+'</span></div></div></div></div>';
      var previewFrame=function(html){return '<iframe title="'+esc(title)+'" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" src="data:text/html;charset=utf-8,'+encodeURIComponent(html)+'"></iframe>';};
      if(kind==='animation' && /^\s*<div class="case-animation-viewer"/.test(content)) return '<div class="card case-animation-card"><div class="card-h">'+ICON.anim+'<h3>'+title+'</h3><div class="grow"></div><span class="file-state">分段演示</span></div><div class="card-b" style="padding:16px;background:#f6fbfb">'+content+'</div></div>';
      if(kind==='animation') return '<div class="card"><div class="card-h">'+ICON.anim+'<h3>'+title+'</h3></div><div class="card-b">'+previewFrame(content)+'</div></div>';
      var isHtml=/<!doctype\s+html|<\s*[a-z][^>]*>/i.test(content);
      var body=isHtml ? previewFrame(content) : '<pre class="doc-plain">'+esc(content)+'</pre>';
      var stateText=title.indexOf('成果')>=0?'已上传 · 成果预览':'已上传 · 文档预览';
      return '<div class="card"><div class="card-h"><h3>'+title+'</h3><div class="grow"></div><span class="file-state">'+stateText+'</span></div><div class="card-b">'+body+'</div></div>';
    };
    var animationContent=managed.animationHtml;
    var animationSegments=[];
    if(managed.animationSegmentsJson){
      try{
        var parsedSegments=JSON.parse(managed.animationSegmentsJson)||[];
        if(Array.isArray(parsedSegments)&&parsedSegments.length){
          animationSegments=parsedSegments;
          animationContent='<div class="case-animation-viewer" style="width:100%;max-width:1480px;margin:0 auto"><div class="case-animation-tabs" role="tablist" aria-label="可视化章节" style="display:flex;flex-wrap:wrap;gap:10px;padding:8px 2px 18px">'+animationSegments.map(function(seg,i){return '<button type="button" role="tab" aria-selected="'+(i===0?'true':'false')+'" class="case-anim-tab'+(i===0?' is-active':'')+'" data-case-anim="'+i+'" style="appearance:none;border:1px solid '+(i===0?'#087e75':'#d1e0e0')+';background:'+(i===0?'#087e75':'#fff')+';color:'+(i===0?'#fff':'#35545a')+';min-height:44px;padding:0 22px;border-radius:10px;font-size:14px;font-weight:700;box-shadow:'+(i===0?'0 5px 14px rgba(8,126,117,.2)':'0 2px 6px rgba(20,50,55,.05)')+';cursor:pointer;transition:background .16s ease,color .16s ease,border-color .16s ease,transform .16s ease">'+esc(seg.label||('问题'+(i||'')))+'</button>';}).join('')+'</div><iframe class="case-animation-frame" title="可视化演示" sandbox="allow-scripts allow-forms allow-downloads" referrerpolicy="no-referrer" style="display:block;width:100%;height:clamp(760px, calc(100vh - 210px), 1040px);min-height:760px;border:1px solid #d8e5e5;border-radius:12px;background:#fff;box-shadow:0 8px 26px rgba(20,50,55,.08)"></iframe></div>';
        }
      }catch(e){ animationSegments=[]; }
    }
    var parseFiles=function(json,fallbackName, fallbackText){
      try{var parsed=JSON.parse(json||'[]');if(Array.isArray(parsed)&&parsed.length)return parsed;}
      catch(e){}
      return fallbackText?[{name:fallbackName||'case-file',text:fallbackText}]:[];
    };
    var multiCard=function(title,json,fallbackName,fallbackText,kind){
      var files=parseFiles(json,fallbackName,fallbackText);
      /* 代码按 order 排序：管理员在「案例管理」里排的顺序就是这里的展示顺序。
         老数据没有 order（全为 0），稳定排序会保留原数组次序，不会打乱。 */
      if(kind==='code') files=files.slice().sort(function(a,b){
        return (Number(a&&a.order)||0)-(Number(b&&b.order)||0);
      });
      if(!files.length)return sectionCard(title,'',kind);
      /* 代码面板这一批文件留一份给「在沙箱上运行」按钮按序号取正文 */
      if(kind==='code') CASE_CODE_FILES=files;
      return '<div class="card"><div class="card-h"><h3>'+title+'</h3><div class="grow"></div><span class="file-state">'+files.length+' 个文件</span></div><div class="card-b">'+
        files.map(function(file,i){
          if(kind!=='code') return sectionCard(file.name||title,file.text||'',kind,i);
          /* 代码：标题写成「第 N 步 · 说明」，副行标出真实文件名与一句话说明 ——
             读者不用猜先跑哪个（2026-10-23）。 */
          return sectionCard(codeStepTitle(file,i),file.text||'',kind,i,codeStepMeta(file));
        }).join('')+'</div></div>';
    };
    $('panel-guide').innerHTML=renderGuideBook(p,managed,sectionCard);
    wireGuideBook();
    $('panel-anim').innerHTML=sectionCard('可视化演示',animationContent,'animation');
    /* 数据卡片在最上面：读者先拿到赛题数据，再往下看代码（2026-10-23） */
    $('panel-code').innerHTML=renderCaseDataCard(managed)+multiCard('代码',managed.codeFilesJson,managed.codeFileName,managed.codeText,'code');
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,managed);
    wireResultFiles();
    if(animationSegments.length){
      var animationPanel=$('panel-anim');
      var animationFrame=animationPanel.querySelector('.case-animation-frame');
      var showAnimation=function(index){
        var segment=animationSegments[index];
        if(!segment) return;
        if(animationFrame){
          animationFrame.src='data:text/html;charset=utf-8,'+encodeURIComponent(segment.html||'');
        }
        animationPanel.querySelectorAll('.case-anim-tab').forEach(function(button,n){
          var active=n===index;
          button.classList.toggle('is-active',active);
          button.setAttribute('aria-selected',active?'true':'false');
          button.style.background=active?'#087e75':'#fff';
          button.style.color=active?'#fff':'#35545a';
          button.style.borderColor=active?'#087e75':'#d1e0e0';
          button.style.boxShadow=active?'0 5px 14px rgba(8,126,117,.2)':'0 2px 6px rgba(20,50,55,.05)';
          button.style.transform=active?'translateY(-1px)':'none';
        });
      };
      animationPanel.onclick=function(event){
        var button=event.target&&event.target.closest?event.target.closest('.case-anim-tab'):null;
        if(button&&animationPanel.contains(button)) showAnimation(Number(button.getAttribute('data-case-anim')||0));
      };
      showAnimation(0);
    }
    window._bookReady=true;
    return;
  }
  /* 指导书 */
  $('panel-guide').innerHTML=
   '<div class="book">'+
     '<div class="toc"><div class="tt">实训指导书目录</div>'+
       BOOK_CUR.map(function(c,i){
         return '<button onclick="jumpBook('+i+')" id="toc-'+i+'">'+(i+1)+'. '+esc(c.t)+'</button>';
       }).join('')+
     '</div>'+
     '<div class="card"><div class="card-h">'+
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'+
        '<h3>《'+esc(p.title)+'》实训指导书</h3><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 PDF</button>'+
      '</div>'+
      '<div class="card-b" style="padding:0"><div class="doc">'+
        '<h2>'+esc(p.title)+'</h2>'+
        '<div class="dc">'+esc(p.tag)+' · '+esc(p.cat)+' · 实训指导书 · 全文约 12,000 字 · 建议实训时长 8 课时</div>'+
        BOOK_CUR.map(function(c,i){return '<div id="sec-'+i+'">'+c.html+'</div>'}).join('')+
      '</div></div></div>'+
   '</div>';
  /* 动画 */
  $('panel-anim').innerHTML=renderAnimPanel(p);
  /* 代码 */
  $('panel-code').innerHTML=renderCodePanel();
  /* 结果 */
  $('panel-result').innerHTML=renderResultPanel(p);
  window._bookReady=true;
}
export function jumpBook(i){
  var el=$('sec-'+i); if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  for(var k=0;k<BOOK.length;k++){
    var b=$('toc-'+k);
    if(b) b.classList.toggle('on',k===i);
  }
}

/* ── 外包案例「实训指导书」：与内置样例（.book/.toc/.doc）同构的排版 ──
   原 managed 路径把指导书整体塞进 iframe（无大纲 / 无下载 / 尺寸不对），
   这里改为解析正文章节生成左侧目录 + 点击定位 + 下载按钮，与《微网…》样例一致。 */
var _guideSpy=null;
function parseManagedFiles(json,fallbackName,fallbackText){
  try{var parsed=JSON.parse(json||'[]');if(Array.isArray(parsed)&&parsed.length)return parsed;}
  catch(e){}
  return fallbackText?[{name:fallbackName||'case-file',text:fallbackText}]:[];
}
/* 剥离正文里自带的「目录」块（如上传指导书里手写的目录），左侧大纲由 renderGuideBook 生成，
   不在正文里重复出现。命中规则：标题为「目录 / 目 录 / Contents」的章节，删掉该标题及其后
   同级或更高级标题之前的兄弟节点（目录列表）；以及正文内直接内嵌的 .toc/.contents 容器。 */
function stripInlineToc(doc){
  var heads=[].slice.call(doc.querySelectorAll('h1,h2,h3,h4'));
  for(var i=0;i<heads.length;i++){
    var h=heads[i];
    var t=(h.textContent||'').replace(/\s+/g,' ').trim();
    if(/^目\s*录/.test(t) || /^contents$/i.test(t) || /^table\s+of\s+contents$/i.test(t)){
      /* 删除「目录」标题，并删除其后紧邻的连续兄弟节点，直到遇到下一个标题（正文章节开始） */
      var n=h.nextElementSibling;
      while(n){
        var nx=n.nextElementSibling;
        if(/^H[1-4]$/.test(n.tagName)) break; /* 遇到下一个章节标题即停 */
        n.remove(); n=nx;
      }
      h.remove();
      break;
    }
  }
  /* 兼容：正文内直接内嵌的目录容器（本渲染器的左侧大纲不在 doc 内，不受影响） */
  [].slice.call(doc.querySelectorAll('.toc,.contents,.catalog,.mulu')).forEach(function(el){ el.remove(); });
}
function renderGuideBook(p,managed,sectionCard){
  if(!sectionCard) sectionCard=function(){return '';};
  var files=parseManagedFiles(managed.guideFilesJson,managed.guideFileName,managed.guideHtml);
  if(!files.length) return sectionCard('实训指导书','', 'html');
  var parts=files.map(function(f,idx){
    var text=f.text||'';
    if(files.length>1 && f.name) text='<h2 class="guide-file-h">'+esc(f.name)+'</h2>'+text;
    return text;
  });
  var raw=parts.join('\n');
  var bodyMatch=raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  var body=bodyMatch?bodyMatch[1]:raw;
  var doc=new DOMParser().parseFromString(body,'text/html');
  /* 去掉脚本与内联样式：避免脚本执行风险与样式污染，章节正文交给页面 .doc 样式排版 */
  [].slice.call(doc.querySelectorAll('script,style')).forEach(function(n){n.remove();});
  /* 去掉正文里自带的「目录」块：左侧大纲已由本渲染器统一生成，避免页面出现两份目录 */
  stripInlineToc(doc);
  var heads=[].slice.call(doc.querySelectorAll('h1,h2,h3,h4'));
  var toc='';var order=0;
  heads.forEach(function(h){
    var text=(h.textContent||'').replace(/\s+/g,' ').trim();
    if(!text) return;
    var id='gsec-'+(order++);
    h.setAttribute('id',id);
    var lvl=Number(h.tagName.charAt(1))||2;
    toc+='<button type="button" class="toc-item lvl'+lvl+'" data-gsec="'+id+'">'+esc(text)+'</button>';
  });
  var inner=doc.body?doc.body.innerHTML:doc.documentElement.innerHTML;
  if(!toc) toc='<div class="toc-empty">本文档未包含章节标题</div>';
  return '<div class="book guide-book">'+
    '<nav class="toc" aria-label="实训指导书目录"><div class="tt">实训指导书目录</div>'+toc+'</nav>'+
    '<div class="card"><div class="card-h">'+
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'+
      '<h3>《'+esc(p.title)+'》实训指导书</h3><div class="grow"></div>'+
      '<button type="button" class="btn-ghost" id="guide-download" data-title="'+esc(p.title)+'">下载</button>'+
    '</div>'+
    '<div class="card-b" style="padding:0"><div class="doc" id="guide-doc">'+inner+'</div></div>'+
  '</div>';
}
/* 渲染完成后补绑：下载按钮 + 大纲点击定位 + 滚动高亮 */
function wireGuideBook(){
  var panel=$('panel-guide');if(!panel) return;
  var dl=panel.querySelector('#guide-download');
  if(dl) dl.addEventListener('click',function(){
    var title=dl.getAttribute('data-title')||'实训指导书';
    var docEl=panel.querySelector('#guide-doc');
    downloadGuide(title,docEl?docEl.innerHTML:'');
  });
  var items=[].slice.call(panel.querySelectorAll('.toc-item'));
  if(!items.length) return;
  items.forEach(function(btn){
    btn.addEventListener('click',function(){ jumpGuide(btn.getAttribute('data-gsec')); });
  });
  if(_guideSpy) window.removeEventListener('scroll',_guideSpy);
  var spy=function(){
    var cur=null;
    items.forEach(function(btn){
      var el=document.getElementById(btn.getAttribute('data-gsec'));
      if(el && el.getBoundingClientRect().top<=160) cur=btn;
    });
    items.forEach(function(btn){ btn.classList.toggle('on',btn===cur); });
  };
  _guideSpy=spy;
  window.addEventListener('scroll',spy,{passive:true});
  spy();
}
/* 点击大纲 → 平滑滚动定位到对应章节，并高亮当前项 */
export function jumpGuide(id){
  var el=document.getElementById(id);if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  var panel=$('panel-guide');
  if(panel) [].slice.call(panel.querySelectorAll('.toc-item')).forEach(function(b){
    b.classList.toggle('on',b.getAttribute('data-gsec')===id);
  });
}
/* 把指导书正文导出为自带样式的 .html 文件下载（真实可用，区别于演示占位） */
function downloadGuide(title,html){
  if(!html){ toast('指导书内容为空，无法下载'); return; }
  var page='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>'+esc(title)+' · 实训指导书</title>'+
    '<style>body{font:15px/1.85 system-ui,"Microsoft YaHei",sans-serif;max-width:840px;margin:36px auto;padding:0 28px;color:#1f2d3d}'+
    'h1,h2{color:#0b6e68}h3{color:#22384a;margin-top:26px}.note{background:#fff8e8;border:1px solid #fbe3b8;padding:10px 14px;border-radius:8px;margin:12px 0}'+
    '.formula{background:#eef7f6;border:1px solid #cfe9e6;padding:10px 14px;border-radius:8px;margin:12px 0}'+
    'ul{padding-left:22px}li{margin:6px 0}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #ddd;padding:8px 12px}'+
    'img{max-width:100%}@media print{body{margin:0}}</style></head><body>'+html+'</body></html>';
  try{
    var blob=new Blob([page],{type:'text/html;charset=utf-8'});
    var url=URL.createObjectURL(blob);
    var a=document.createElement('a');
    a.href=url;
    a.download=(title||'实训指导书').replace(/[\\/:*?"<>|]/g,'_')+'.html';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(function(){URL.revokeObjectURL(url);},1000);
    toast('已下载《'+(title||'实训指导书')+'》指导书');
  }catch(e){ toast('下载失败'); }
}

export function animSVG(kind){
  var s='<style>'+
    '@keyframes grow{from{stroke-dashoffset:1200}to{stroke-dashoffset:0}}'+
    '@keyframes rise{from{transform:translateY(150px)}to{transform:translateY(0)}}'+
    '@keyframes pop{0%{opacity:0;r:0}60%{opacity:1}100%{opacity:1;r:4}}'+
    '@keyframes sweep{from{transform:translateX(0)}to{transform:translateX(240px)}}'+
    '@keyframes dashmove{to{stroke-dashoffset:-40}}'+
    '.stage.paused *{animation-play-state:paused!important}'+
  '</style>';
  if(kind==='0'){
    /* 全局分析演示：通用名词 → 数据 → 约束 → 四问关系 */
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M40 268h560"/></g>'+
      /* 四个问题盒子 */
      '<g>'+
      '<rect x="52" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="111" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题一</text>'+
      '<text x="111" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">信息全已知</text>'+
      '<rect x="192" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="251" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题二</text>'+
      '<text x="251" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">负载光伏未知</text>'+
      '<rect x="332" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="391" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题三</text>'+
      '<text x="391" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">四次预报</text>'+
      '<rect x="472" y="96" width="118" height="58" rx="10" fill="rgba(245,166,35,.18)" stroke="#F5A623" stroke-width="2"/>'+
      '<text x="531" y="122" fill="#F8C25A" font-size="12.5" text-anchor="middle">问题四</text>'+
      '<text x="531" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">电价波动</text>'+
      '</g>'+
      /* 递进箭头 */
      '<g stroke="#7FE0A8" stroke-width="2.2" fill="none" stroke-linecap="round">'+
      '<path d="M172 125h16" style="animation:grow 5s linear infinite"/>'+
      '<path d="M312 125h16" style="animation:grow 5s linear infinite .3s"/>'+
      '<path d="M452 125h16" style="animation:grow 5s linear infinite .6s"/></g>'+
      /* 共用骨架横梁 */
      '<path d="M52 196 C160 182 240 210 340 190 S500 168 590 178" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<text x="52" y="222" fill="rgba(255,255,255,.62)" font-size="11.5">四个问题共用一套 MILP 骨架</text>'+
      /* 三条约束条 */
      '<g>'+
      '<rect x="52" y="236" width="176" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .2s both"/>'+
      '<text x="140" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">1200 ≤ S_t ≤ 10800 kWh</text>'+
      '<rect x="240" y="236" width="150" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .5s both"/>'+
      '<text x="315" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">充放 ≤ 833.33 kWh</text>'+
      '<rect x="402" y="236" width="188" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .8s both"/>'+
      '<text x="496" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">S(0:00) = S(24:00) = 6000</text>'+
      '</g>'+
      '<text x="40" y="292" fill="rgba(255,255,255,.7)" font-size="12">通用名词　·　数据　·　约束条件　·　四问关系</text>'+
      '<text x="600" y="292" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">全局分析</text>'+
    '</svg>';
  }
  if(kind==='2'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.28)" stroke-width="1">'+
      '<path d="M40 250h560"/><path d="M40 250V30"/></g>'+
      '<path d="M40 250 L120 250 L200 250 L280 250 L360 250 L440 250 L520 250 L600 250" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="2"/>'+
      '<path d="M40 210 C140 200 180 150 240 120 S360 90 420 78 S540 66 600 62" fill="none" stroke="#7FE0A8" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<path d="M40 232 C150 226 210 200 280 176 S400 150 470 138 S560 130 600 128" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .8s"/>'+
      '<g fill="#F5A623"><circle cx="120" cy="196" r="4" style="animation:pop .6s ease-out both"/><circle cx="200" cy="152" r="4" style="animation:pop .6s ease-out .5s both"/><circle cx="280" cy="132" r="4" style="animation:pop .6s ease-out 1s both"/><circle cx="360" cy="106" r="4" style="animation:pop .6s ease-out 1.5s both"/><circle cx="440" cy="92" r="4" style="animation:pop .6s ease-out 2s both"/><circle cx="520" cy="84" r="4" style="animation:pop .6s ease-out 2.5s both"/><circle cx="600" cy="80" r="4" style="animation:pop .6s ease-out 3s both"/></g>'+
      '<text x="40" y="278" fill="rgba(255,255,255,.7)" font-size="12">2025-02-01 → 12-31 滚动天数</text>'+
      '<text x="596" y="278" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">年末</text>'+
      '<text x="46" y="60" fill="#7FE0A8" font-size="12">实际费用累计</text>'+
      '<text x="46" y="78" fill="#2EC4B0" font-size="12">计划费用累计</text>'+
    '</svg>';
  }
  if(kind==='4'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 260h520"/><path d="M60 260V40"/></g>'+
      '<path d="M60 190 C140 176 180 150 240 158 S330 214 400 190 S520 130 600 152" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<path d="M60 222 C140 210 180 188 240 196 S330 240 400 220 S520 168 600 186" fill="none" stroke="rgba(46,196,176,.55)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .4s"/>'+
      '<path d="M60 154 C140 140 180 116 240 124 S330 176 400 156 S520 104 600 122" fill="none" stroke="rgba(46,196,176,.5)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .8s"/>'+
      '<path d="M60 116 C120 104 160 92 210 104 S280 148 340 120 S460 110 600 128" fill="none" stroke="#F5A623" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .2s"/>'+
      '<g fill="#7FE0A8"><circle cx="240" cy="158" r="4.5" style="animation:pop .6s ease-out .6s both"/><circle cx="400" cy="190" r="4.5" style="animation:pop .6s ease-out 1.2s both"/><circle cx="520" cy="152" r="4.5" style="animation:pop .6s ease-out 1.8s both"/></g>'+
      '<text x="60" y="284" fill="rgba(255,255,255,.7)" font-size="12">0:00</text>'+
      '<text x="600" y="284" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">24:00</text>'+
      '<text x="46" y="60" fill="#F5A623" font-size="12">分时电价（元/kWh）</text>'+
      '<text x="46" y="78" fill="#2EC4B0" font-size="12">光伏 / 负载预测带</text>'+
    '</svg>';
  }
  if(kind==='3'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 260h520"/><path d="M60 260V40"/></g>'+
      '<g fill="#2EC4B0" opacity=".9">'+
      '<rect x="80" y="180" width="34" height="80" rx="4"/><rect x="130" y="140" width="34" height="120" rx="4"/><rect x="180" y="96" width="34" height="164" rx="4"/><rect x="230" y="120" width="34" height="140" rx="4"/><rect x="280" y="72" width="34" height="188" rx="4"/><rect x="330" y="104" width="34" height="156" rx="4"/></g>'+
      '<g fill="#F5A623">'+
      '<rect x="394" y="150" width="34" height="110" rx="4" style="animation:rise 1s ease-out .2s both"/><rect x="444" y="118" width="34" height="142" rx="4" style="animation:rise 1s ease-out .5s both"/><rect x="494" y="92" width="34" height="168" rx="4" style="animation:rise 1s ease-out .8s both"/><rect x="544" y="76" width="34" height="184" rx="4" style="animation:rise 1s ease-out 1.1s both"/></g>'+
      '<path d="M60 200 C200 190 300 150 420 128 S540 100 600 88" fill="none" stroke="#7FE0A8" stroke-width="3" stroke-dasharray="1200" stroke-linecap="round" style="animation:grow 5s linear infinite"/>'+
      '<line x1="380" y1="30" x2="380" y2="260" stroke="#F5A623" stroke-width="1.6" stroke-dasharray="6 6" style="animation:dashmove 2s linear infinite"/>'+
      '<text x="386" y="46" fill="#F5A623" font-size="12">开始每日滚动修正计划</text>'+
      '<text x="60" y="284" fill="rgba(255,255,255,.7)" font-size="12">仅 0:00 一次预报</text>'+
      '<text x="600" y="284" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">四次预报滚动修正</text>'+
    '</svg>';
  }
  return '<svg viewBox="0 0 640 300">'+s+
    '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 250h520"/><path d="M60 250V40"/></g>'+
    '<g fill="#2EC4B0">'+
    '<circle cx="110" cy="205" r="4.5"/><circle cx="150" cy="176" r="4.5"/><circle cx="196" cy="196" r="4.5"/><circle cx="238" cy="152" r="4.5"/><circle cx="282" cy="170" r="4.5"/><circle cx="320" cy="128" r="4.5"/><circle cx="366" cy="146" r="4.5"/><circle cx="410" cy="112" r="4.5"/><circle cx="452" cy="132" r="4.5"/><circle cx="498" cy="96" r="4.5"/><circle cx="542" cy="116" r="4.5"/><circle cx="584" cy="82" r="4.5"/></g>'+
    '<path d="M80 224 C200 214 300 176 420 148 S540 110 600 92" fill="none" stroke="#F5A623" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
    '<g stroke="rgba(255,255,255,.3)" stroke-width="1" stroke-dasharray="4 4">'+
    '<path d="M110 205V250"/><path d="M238 152V250"/><path d="M366 146V250"/><path d="M498 96V250"/></g>'+
    '<circle cx="320" cy="128" r="9" fill="none" stroke="#7FE0A8" stroke-width="2" style="animation:pop 2s ease-out infinite"/>'+
    '<text x="60" y="278" fill="rgba(255,255,255,.7)" font-size="12">0:00 → 24:00（144 个时段）</text>'+
    '<text x="600" y="278" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">购电量（kWh）</text>'+
    '<text x="336" y="120" fill="#7FE0A8" font-size="12">储能触顶时段</text>'+
  '</svg>';
}
export function renderAnimPanel(p){
  var qs=animList();          /* 只含已生成的演示；未走到的步骤不在列表里 */
  var doneN=qs.length;
  var first=qs[0]||null;
  var cur=first?first.k:'0';
  ANIM_CUR=cur;
  var noteTxt = doneN
    ? '本次已生成 <b>'+doneN+' / 5</b> 张：<b>走到哪一步，才生成哪一步的演示</b>，还没走到的步骤不会出现在列表里；已经生成的演示点击列表即可回看。'
    : '演示<b>按流程逐步生成</b>：走到「全局分析」生成<b>演示一</b>，走到「问题一 / 二 / 三 / 四」分别生成<b>演示二～五</b>。当前还没有走到任何一步，列表里暂时是空的。';
  return '<div class="anim-wrap">'+
    '<div>'+
      '<div class="stage'+(first?'':' dim')+'" id="stage">'+(first?fsBtnHTML(cur)+animShotHTML(cur):'')+
        (first?'':'<div class="stage-empty">这里还没有演示内容<span>走到「全局分析」这一步后，会自动生成第一张可视化演示</span></div>')+
      '</div>'+
      '<div class="card" style="margin-top:16px"><div class="card-h"><h3>演示列表（按流程生成）</h3>'+
        '<span class="tag-c" style="font-size:11px">已生成 '+doneN+' / 5</span></div><div class="card-b tight">'+
        (first?'':'<div class="anim-empty">还没有演示。走到「全局分析」这一步后，演示一会出现在这里；之后每走到一个问题，就多一张演示。<br>未走到的步骤不会提前出现在列表里。</div>')+
        qs.map(function(q){
          return '<button class="acard'+(q.k===cur?' open':'')+'" style="border-radius:11px;margin-bottom:8px" onclick="switchAnim(\''+q.k+'\')" id="q-'+q.k+'">'+
            '<span class="ai" style="background:linear-gradient(120deg,#12A594,#1E9FC4)">'+q.k+'</span>'+
            '<span class="at"><b>'+esc(q.title)+'</b><span>'+esc(q.sub)+' · 点击回看</span></span>'+
            '<span class="arrow">播放</span></button>';
        }).join('')+
      '</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>演示说明</h3></div><div class="card-b">'+
      '<p class="side-note">'+noteTxt+'演示由平台根据模型输出自动生成，用于把抽象的数学结果"可视化表达"。在论文中可作结果图使用，也可直接用于答辩展示。</p>'+
      '<div class="legend">'+
        (state.detailId==='p1'
          ? '<div><i style="background:#2EC4B0"></i>温度场结果（中心/表面升温、趋近烘房）</div>'+
            '<div><i style="background:#F5A623"></i>水分场结果（径向分布、Cmax 下降、阈值判定）</div>'+
            '<div><i style="background:#7FE0A8"></i>关键识别点（表面边界层、0.15 阈值线、半径收缩）</div>'
          : '<div><i style="background:#2EC4B0"></i>计划 / 预测侧结果（购电量、储能 SOC、电价）</div>'+
            '<div><i style="background:#F5A623"></i>实际 / 修正侧结果（真值、偏差结算）</div>'+
            '<div><i style="background:#7FE0A8"></i>关键识别点（触顶、缺口、滚动起点）</div>')+
      '</div>'+
      '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line-2)">'+
        '<p class="side-note" style="font-size:12.5px;color:#8A9AAD">每段演示时长 12 秒，支持逐帧回放；点击右上角可导出 HTML / GIF 用于答辩。</p>'+
      '</div>'+
    '</div></div>'+
  '</div>';
}
export function switchAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  var st=$('stage'); if(st){ st.innerHTML=fsBtnHTML(k)+animShotHTML(k); }   /* 截图占位 + 全屏按钮 */
  ['0','1','2','3','4'].forEach(function(i){
    var el=$('q-'+i); if(el) el.classList.toggle('open',i===k);
  });
}

export let PY_CODE =
'# -*- coding: utf-8 -*-\n'+
'"""2026 国赛 C 题：微网与外部电网的电力调控策略\n'+
'   问题一 —— 确定信息下的单日 MILP 最优购电计划\n'+
'   数模演易 自动生成 · 可直接运行（需 pandas / pulp）\n'+
'"""\n'+
'import pandas as pd\n'+
'import pulp\n'+
'\n'+
'# ---------- 1. 储能与系统参数（附录1） ----------\n'+
'ETA   = 0.9               # 充放电效率\n'+
'S_INIT = 6000.0           # 0:00 储电量 (kWh)\n'+
'S_MIN, S_MAX = 1200.0, 10800.0\n'+
'P_MAX = 5000.0            # 最大充放功率 (kW)\n'+
'DT    = 10 / 60           # 时段长度 (h)\n'+
'C_MAX = P_MAX * DT        # 单时段最大充放电量 = 833.33 kWh\n'+
'\n'+
'# ---------- 2. 读取附件1：典型日电价 / 负载 / 光伏预测 ----------\n'+
'df = pd.read_excel("data/附件1.xlsx", sheet_name="预处理数据")\n'+
'price = df["电价_元每kWh"].values\n'+
'load  = df["小区负载电量"].values\n'+
'pv    = df["光伏发电量"].values\n'+
'T = len(df)                       # 144 个时段\n'+
'\n'+
'# ---------- 3. 建立混合整数线性规划 ----------\n'+
'prob = pulp.LpProblem("Microgrid_Day_Ahead", pulp.LpMinimize)\n'+
'g = pulp.LpVariable.dicts("buy", range(T), lowBound=0)\n'+
'c = pulp.LpVariable.dicts("chg", range(T), lowBound=0, upBound=C_MAX)\n'+
'd = pulp.LpVariable.dicts("dis", range(T), lowBound=0, upBound=C_MAX)\n'+
's = pulp.LpVariable.dicts("soc", range(T + 1), lowBound=S_MIN, upBound=S_MAX)\n'+
'u = pulp.LpVariable.dicts("flag", range(T), cat="Binary")   # 1=充电 0=放电\n'+
'\n'+
'# 目标：全天购电费用最小\n'+
'prob += pulp.lpSum(price[t] * g[t] for t in range(T))\n'+
'\n'+
'for t in range(T):\n'+
'    prob += g[t] + pv[t] + d[t] == load[t] + c[t]        # 功率平衡\n'+
'    prob += c[t] <= C_MAX * u[t]                         # 充放互斥\n'+
'    prob += d[t] <= C_MAX * (1 - u[t])\n'+
'    prob += s[t + 1] == s[t] + c[t] - d[t] / ETA         # 储能递推\n'+
'\n'+
'prob += s[0] == S_INIT\n'+
'prob += s[T] == S_INIT          # 24:00 必须回到 0:00 的荷电状态\n'+
'\n'+
'# ---------- 4. 求解 ----------\n'+
'prob.solve(pulp.PULP_CBC_CMD(msg=0))\n'+
'\n'+
'# ---------- 5. 结果汇总与导出 ----------\n'+
'buy_kwh = sum(g[t].value() for t in range(T))\n'+
'chg_kwh = sum(c[t].value() for t in range(T))\n'+
'dis_kwh = sum(d[t].value() for t in range(T))\n'+
'cost    = sum(price[t] * g[t].value() for t in range(T))\n'+
'\n'+
'print("求解状态   :", pulp.LpStatus[prob.status])\n'+
'print("全天购电量 : %.2f kWh" % buy_kwh)\n'+
'print("全天购电费 : %.2f 元" % cost)\n'+
'print("储能总充电 : %.2f kWh / 总放电 %.2f kWh" % (chg_kwh, dis_kwh))\n'+
'\n'+
'out = pd.DataFrame({\n'+
'    "时段": range(1, T + 1),\n'+
'    "电价": price,\n'+
'    "计划购电量": [g[t].value() for t in range(T)],\n'+
'    "充电量": [c[t].value() for t in range(T)],\n'+
'    "放电量": [d[t].value() for t in range(T)],\n'+
'    "时段末储电量": [s[t].value() for t in range(T)],\n'+
'})\n'+
'out.to_excel("result1.xlsx", index=False)\n'+
'print("已写出 result1.xlsx，共 %d 行" % len(out))\n';
/* E 题（p5 · SEM）main.py —— 问题一策略合理性诊断 */
export let PY_CODE_E =
'# -*- coding: utf-8 -*-\n'+
'"""2026 国赛 E 题：SEM 广告投放策略优化\n'+
'   问题一 —— 投放策略合理性诊断\n'+
'   数模演易 自动生成 · 可直接运行（需 pandas / numpy / matplotlib）\n'+
'"""\n'+
'import pandas as pd\n'+
'import numpy as np\n'+
'\n'+
'# ---------- 1. 读入主表（附件2 已与附件1/3 对齐） ----------\n'+
'df = pd.read_excel("data/附件2_预处理.xlsx")\n'+
'\n'+
'# ---------- 2. 效益指标 ----------\n'+
'agg = df.groupby("关键词ID").agg(\n'+
'    展现=("展现","sum"), 点击=("点击","sum"),\n'+
'    消费=("消费","sum"), 转化=("转化","sum")\n'+
').reset_index()\n'+
'agg["点击率"] = agg["点击"] / agg["展现"]\n'+
'agg["转化率"] = agg["转化"] / agg["点击"]\n'+
'agg["效益率"] = agg["转化"] / agg["消费"]\n'+
'\n'+
'# ---------- 3. 合理性诊断：头部是否拿到预算、尾部是否浪费 ----------\n'+
'agg = agg.sort_values("效益率", ascending=False)\n'+
'top, bot = agg.head(20), agg.tail(20)\n'+
'total = agg["消费"].sum()\n'+
'print(f"头部 20 词消费占比: {top[\'消费\'].sum()/total:.1%}")\n'+
'print(f"尾部 20 词消费占比: {bot[\'消费\'].sum()/total:.1%}")\n'+
'\n'+
'# ---------- 4. 时间与星期规律 ----------\n'+
'df["星期"] = pd.to_datetime(df["日期"]).dt.dayofweek\n'+
'df["时段"] = pd.to_datetime(df["时间"]).dt.hour\n'+
'hourly = df.groupby("时段").agg(转化=("转化","sum"), 消费=("消费","sum"))\n'+
'hourly["效益率"] = hourly["转化"] / hourly["消费"]\n'+
'print(f"效益双峰时段: {hourly[\'效益率\'].idxmax()}")\n'+
'\n'+
'# ---------- 5. 出结果 ----------\n'+
'agg.to_excel("result1.xlsx", index=False)\n'+
'print("已写出 result1.xlsx，共 %d 行" % len(agg))\n';
/* p1（2026 国赛 A 题 · 中药材热风烘干）main.py —— 问题一预热平衡有限体积求解 */
export let P1_PY_CODE =
'# -*- coding: utf-8 -*-\n'+
'"""2026 国赛 A 题：中药材热风烘干过程的热湿耦合建模\n'+
'   问题一 —— 预热平衡阶段（0-1800 s）温度 / 水分浓度演化\n'+
'   数模演易 自动生成 · 可直接运行（需 numpy）\n'+
'"""\n'+
'import numpy as np\n'+
'\n'+
'# ---------- 1. 物性参数（附录2，常物性） ----------\n'+
'R, T0, C0 = 0.02, 28.0, 2.55          # 半径(m) / 初温(°C) / 初始干基含水率\n'+
'RHO, CP, K = 820.0, 2600.0, 0.36      # 密度 / 比热 / 导热系数\n'+
'H, KM     = 25.0, 8e-7                # 对流换热 / 对流传质系数\n'+
'def D_of(C): return 7e-9*np.exp(-0.89*C)   # 扩散系数经验公式\n'+
'\n'+
'# ---------- 2. 烘房环境（附件1，300 s 采样后线性插值） ----------\n'+
't_a = np.arange(0, 14401, 300.0)\n'+
'T_a = np.array([28.0,30.834,33.202,35.524,37.882,39.595,41.513,42.745,\n'+
'    44.102,45.323,45.93,46.933,47.485,47.926,48.166,48.526,48.979,48.913,\n'+
'    49.116,49.492,49.743,49.739,49.683,49.941,49.852,49.845,49.714,49.664,\n'+
'    49.915,49.821,50.163,50.086,49.804,49.935,49.895,49.772,50.195,50.081,\n'+
'    50.218,49.84,50.139,49.865,50.097,50.119,49.9,50.212,49.82,50.152,50.165])\n'+
'C_a = np.array([0.01963,0.02191,0.02428,0.0266,0.02891,0.03098,0.03307,\n'+
'    0.03513,0.03694,0.03858,0.04011,0.04187,0.04272,0.04389,0.04483,0.04561,\n'+
'    0.04633,0.04707,0.04728,0.04765,0.04841,0.04871,0.04858,0.04908,0.04894,\n'+
'    0.04941,0.04928,0.04971,0.0498,0.04976,0.04981,0.05016,0.05021,0.04989,\n'+
'    0.05008,0.04982,0.04977,0.04987,0.05014,0.04981,0.04983,0.05024,0.05019,\n'+
'    0.05024,0.04982,0.05007,0.04999,0.04996,0.04986])\n'+
'def env(t):\n'+
'    return float(np.interp(t, t_a, T_a)), float(np.interp(t, t_a, C_a))\n'+
'\n'+
'# ---------- 3. 有限体积离散（21 节点，dr=0.1cm，显式 Euler） ----------\n'+
'N  = 21\n'+
'r  = np.linspace(0.0, R, N); dr = r[1]-r[0]; rm = 0.5*(r[1:]+r[:-1])\n'+
'T  = np.full(N, T0); C = np.full(N, C0)\n'+
'dt, t_end = 0.5, 1800.0\n'+
'snap = [100,300,600,900,1200,1500,1800]\n'+
'tab1, tab2 = {}, {}\n'+
'\n'+
'for s in range(int(t_end/dt)):\n'+
'    t = s*dt; Ta, Ca = env(t)\n'+
'    D   = D_of(C); Dif = 0.5*(D[1:]+D[:-1])\n'+
'    fl  = Dif*(C[1:]-C[:-1])/dr*rm                 # 界面扩散通量\n'+
'    dC  = np.zeros(N)\n'+
'    dC[1:-1] = (fl[1:]-fl[:-1])/(r[1:-1]*dr)       # 内部胞元\n'+
'    dC[0]    = fl[0]/(dr*dr/8.0)                   # 中心胞元(四分之一圆)\n'+
'    dC[-1]   = (-fl[-1]-KM*r[-1]*(C[-1]-Ca))/(r[-1]*dr)   # 表面:补给-蒸发\n'+
'    C = C + dt*dC\n'+
'    hf  = K*(T[1:]-T[:-1])/dr*rm                   # 界面导热通量\n'+
'    dT  = np.zeros(N)\n'+
'    dT[1:-1] = (hf[1:]-hf[:-1])/(r[1:-1]*dr*RHO*CP)\n'+
'    dT[0]    = hf[0]/(dr*dr/8.0*RHO*CP)\n'+
'    dT[-1]   = (-hf[-1]-H*r[-1]*(T[-1]-Ta))/(r[-1]*dr*RHO*CP)\n'+
'    T = T + dt*dT\n'+
'    tt = t + dt\n'+
'    if tt in snap:\n'+
'        pos = [0.0,0.005,0.01,0.015,0.02]\n'+
'        tab1[tt] = [round(float(np.interp(p,r,T)),4) for p in pos]\n'+
'        tab2[tt] = [round(float(np.interp(p,r,C)),4) for p in pos]\n'+
'\n'+
'# ---------- 4. 输出表1 / 表2 ----------\n'+
'print("=" * 60)\n'+
'print("2026 国赛 A 题 · 问题一 · 预热平衡阶段（30 min）")\n'+
'print("=" * 60)\n'+
'print("表1 温度(°C)    距中心: 0 / 0.5 / 1 / 1.5 / 2 cm")\n'+
'for k in snap: print("  %4d s: %s" % (k, tab1[k]))\n'+
'print("表2 水分浓度(kg/kg)")\n'+
'for k in snap: print("  %4d s: %s" % (k, tab2[k]))\n'+
'print("=" * 60)\n'+
'print("结论：预热段热响应快（全场升温 5~8.6°C），湿响应慢")\n'+
'print("      （仅表面 0.1cm 薄层失水 2.55→1.31，内部不变）")\n';
export let PY_CODE_CUR = PY_CODE;

export let RUN_OUT =
'[1/5] 读取 data/附件1.xlsx .................. 144 行 × 4 列（10 min 粒度）\n'+
'[2/5] 储能参数: 容量 12000 kWh, 功率 5000 kW, η=0.9, S∈[1200, 10800]\n'+
'[3/5] 构建 MILP: 576 连续变量 + 144 整数变量 + 864 条约束\n'+
'[4/5] CBC 求解 .............................. Status: Optimal\n'+
'      全天购电量 : 59482.70 kWh\n'+
'      全天购电费 : 35126.95 元\n'+
'      储能总充电 : 20740.67 kWh / 总放电 16799.94 kWh\n'+
'      S(0:00) = 6000.00 kWh, S(24:00) = 6000.00 kWh  ✓ 递推闭合\n'+
'[5/5] 已写出 result1.xlsx，共 144 行（含逐时段 SOC 与充放电）\n'+
'完成，总耗时 4.18 s';
/* E 题（p5 · SEM）运行输出 */
export let RUN_OUT_E =
'[1/5] 读取 data/附件2_预处理.xlsx ......... 7726 推广单元 × 全年日志\n'+
'[2/5] 效益指标: 点击率 / 转化率 / 效益率 ............ 已计算\n'+
'[3/5] 头部 20 词消费占比: 41.3%\n'+
'      尾部 20 词消费占比: 6.8%\n'+
'[4/5] 效益双峰时段: 10 时（上午峰） / 21 时（晚间峰）\n'+
'      诊断: 头部集中度偏低、尾部仍在浪费\n'+
'[5/5] 已写出 result1.xlsx，共 7726 行（含效益指标四列）\n'+
'完成，总耗时 3.42 s';
/* p1（2026 国赛 A 题 · 中药材热风烘干）运行输出 */
export let P1_RUN_OUT =
'[1/6] 读取附录2参数: ρ=820, cp=2600, k=0.36, h=25, km=8e-7, D=7e-9·exp(-0.89C)\n'+
'[2/6] 读取附件1烘房环境: 241 点（0-14400 s），T 28→50.25°C / C 0.0196→0.0503\n'+
'[3/6] 有限体积离散: 21 节点（dr=0.1cm），中心胞元 dr²/8，显式 Euler dt=0.5s\n'+
'[4/6] 预热平衡模拟 1800 s .................. 收敛（能量守恒误差 < 1e-6）\n'+
'      1800 s 中心温度 : 33.4188 °C\n'+
'      1800 s 表面温度 : 36.5905 °C\n'+
'      1800 s 表面水分 : 1.3120 kg/kg（内部仍为 2.55，边界层约 0.1 cm）\n'+
'[5/6] 输出表1/表2（100~1800 s × 0~2 cm，保留四位小数）\n'+
'[6/6] 已写出 result1.xlsx（1801 行 × 21 列，温度 + 水分浓度两个工作表）\n'+
'完成，总耗时 2.31 s';
export let RUN_OUT_CUR = RUN_OUT;

export function renderCodePanel(){
  return '<div class="card" style="margin-bottom:16px"><div class="card-h">'+
      ICON.code+'<h3>建模主程序 main.py</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'代码已复制到剪贴板\')">复制代码</button>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .py</button>'+
      '<button class="btn-ghost" data-code-idx="-1" onclick="openCaseCodeSandbox(this)">在沙箱上运行</button>'+
    '</div><div class="card-b" style="padding:0">'+
      '<div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10</span><div class="grow"></div>'+
          '<button onclick="toast(\'代码已复制到剪贴板\')">复制</button>'+
          '<button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(PY_CODE_CUR)+'</pre>'+
        '<div class="run-out"><span class="lbl">RUN OUTPUT</span><span id="run-txt">$</span></div>'+
      '</div>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>依赖与运行说明</h3></div><div class="card-b">'+
      '<p style="font-size:13.5px;color:#4A5A70;line-height:1.9">'+(state.detailId==='p5'
        ? '依赖：<span class="mono">pandas</span>、<span class="mono">numpy</span>、<span class="mono">scipy</span>（CVaR 求解）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加分类 / 再分配 / CVaR 模块即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'
        : (state.detailId==='p1'
          ? '依赖：<span class="mono">numpy</span>（有限体积法双场求解，纯标准库即可离线运行）。问题二至问题四在同一骨架上增加热湿耦合 / 时长搜索 / 动边界模块即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'
          : '依赖：<span class="mono">pandas</span>、<span class="mono">pulp</span>（自带 CBC 求解器，无需商业授权）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加预测模块与滚动循环即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'))+'</p>'+
    '</div></div>';
}
export function runCode(btn){
  var out=$('run-txt'); if(!out) return;
  if(btn) btn.textContent='运行中...';
  out.textContent='$ ';
  var lines=RUN_OUT_CUR.split('\n'), i=0;
  (function tick(){
    if(i<lines.length){
      out.textContent+=lines[i]+'\n';
      i++; setTimeout(tick,110);
    }else{ if(btn) btn.textContent='运行'; toast('运行完成，结果已同步'); }
  })();
}

/* ================= 成果结构 =================
   「我的成果」页与平台已生成案例（题目详情页）共用同一套展示结构：
     成果
     ├── 论文初稿
     └── 支撑材料
         ├── 源代码（全部代码）
         ├── 图片（可视化图表等）
         └── 文件（数据预处理后的文件等）
   =========================================== */
export let SUPPORT ={
  code:[
    ['main.py','问题一 · 单日 MILP · Python 3.10（PuLP/CBC）','78 行'],
    ['model_q2.py','问题二 · 随机森林预测 + 滚动 LP','214 行'],
    ['model_q3.py','问题三 · 多阶段滚动修正 + 双向结算','268 行'],
    ['model_q4.py','问题四 · 波动电价下的随机规划','302 行'],
    ['preprocess.py','数据预处理 · 日历对齐 / 缺测插值 / 星期分层','136 行'],
    ['plot_result.py','结果可视化 · 全部图表 300 dpi 出图','92 行']
  ],
  image:[
    ['fig1_典型日负载与光伏.png','春分 / 夏至 / 秋分 / 冬至四组曲线','300 dpi'],
    ['fig2_全年日电量热力图.png','365 天 × 144 时段','300 dpi'],
    ['fig3_储能SOC与分时电价.png','问题一三联图：购电 / SOC / 电价','300 dpi'],
    ['fig4_全年费用累计曲线.png','计划费用 vs 实际费用','300 dpi'],
    ['fig5_安全裕量U型曲线.png','α 网格搜索灵敏度','300 dpi'],
    ['fig6_四问结果对照.png','四问费用柱状对比','300 dpi']
  ],
  file:[
    ['附件1_预处理.xlsx','典型日 144 时段 · 已日历对齐','预处理后'],
    ['附件2_预处理.xlsx','全年 365 × 144 真值 · 已插值','预处理后'],
    ['附件3_预报整理.xlsx','0:00 / 6:00 / 12:00 / 18:00 四时刻预报','预处理后'],
    ['附件4_分时电价.xlsx','全年分时电价表','预处理后'],
    ['result1.xlsx','问题一 · 144 行逐时段明细','结果'],
    ['result2.xlsx','问题二 · 全年滚动结果','结果'],
    ['result3.xlsx','问题三 · 滚动修正结果','结果'],
    ['result4-2.xlsx','问题四-2 · 波动电价重算问题二','结果'],
    ['result4-3.xlsx','问题四-3 · 波动电价重算问题三','结果']
  ]
};
/* E 题（p5 · SEM）支撑材料 —— 与 SUPPORT 同构，按题切换 */
export let SUPPORT_E ={
  code:[
    ['main.py','问题一 · 策略合理性诊断 · Python 3.10','86 行'],
    ['classify.py','问题二 · 四象限分类 + 阈值稳健性','198 行'],
    ['allocate.py','问题三 · 单元级投放 + 预算再分配（KKT）','242 行'],
    ['uncertain.py','问题四 · CVaR 约束 + 六项指标区间','286 行'],
    ['preprocess.py','数据预处理 · 主表拼装 / 缺测插值 / 星期分层','142 行'],
    ['plot_result.py','结果可视化 · 全部图表 300 dpi 出图','98 行']
  ],
  image:[
    ['fig1_全年日效益热力图.png','365 天 × 效益率','300 dpi'],
    ['fig2_星期时段效益矩阵.png','7 × 24 双峰结构','300 dpi'],
    ['fig3_四象限分类散点.png','消费 vs 转化','300 dpi'],
    ['fig4_单元级预算分配.png','12 推广单元再分配','300 dpi'],
    ['fig5_阈值U型曲线.png','±10% 扰动稳健性','300 dpi'],
    ['fig6_六项指标区间.png','CVaR 90% / 95% 对照','300 dpi']
  ],
  file:[
    ['附件1_预处理.xlsx','推广单元 × 关键词基础信息 · 已对齐','预处理后'],
    ['附件2_预处理.xlsx','全年逐日投放日志 · 已插值','预处理后'],
    ['附件3_预处理.xlsx','关键词分类指标 · 已标定','预处理后'],
    ['result1.xlsx','问题一 · 策略诊断明细','结果'],
    ['result2.xlsx','问题二 · 四象限分类结果','结果'],
    ['result3.xlsx','问题三 · 单元级逐日投放明细','结果'],
    ['result4.xlsx','问题四 · 六项指标期望区间','结果']
  ]
};
/* p1（2026 国赛 A 题 · 中药材热风烘干）支撑材料 —— 与 SUPPORT 同构，按题切换 */
export let P1_SUPPORT ={
  code:[
    ['main.py','问题一 · 预热平衡有限体积求解 · Python 3.10（numpy）','86 行'],
    ['model_q2.py','问题二 · 全过程变物性双场耦合','212 行'],
    ['model_q3.py','问题三 · Cmax 阈值搜索 + 表5 输出','176 行'],
    ['model_q4.py','问题四 · Landau 动边界 FV + 对流项','288 行'],
    ['fv_core.py','有限体积核心：网格 / 通量 / 边界条件','142 行'],
    ['plot_result.py','结果可视化 · 径向分布 / 演化曲线 / 收缩对比','96 行']
  ],
  image:[
    ['fig1_圆柱药材与FV网格.png','21 节点径向一维剖分示意','300 dpi'],
    ['fig2_预热平衡温度场.png','表1 时空演化（100~1800 s）','300 dpi'],
    ['fig3_预热平衡水分边界层.png','表2 表面 0.1cm 薄层失水','300 dpi'],
    ['fig4_全过程双场演化.png','问题二 温度/水分耦合曲线','300 dpi'],
    ['fig5_烘干时长判定.png','Cmax(t) 与 0.15 阈值线交点','300 dpi'],
    ['fig6_动边界收缩对比.png','问题四 固定/动边界 Cmax 对比','300 dpi']
  ],
  file:[
    ['附件1_烘房环境.xlsx','241 点 温度/水分浓度（0-14400 s）','原始数据'],
    ['附件2_半径收缩.xlsx','145 点 半径 2→1.198 cm','原始数据'],
    ['result1.xlsx','问题一 · 1801×21 温度+水分浓度','结果'],
    ['result2.xlsx','问题二 · 全过程逐秒明细','结果'],
    ['result3.xlsx','问题三 · Cmax 曲线 + 表5','结果'],
    ['result4.xlsx','问题四 · 动边界结果 + 表6','结果']
  ]
};
export let SUPPORT_CUR = SUPPORT;
export let SUP_GROUPS =[
  ['code','源代码','全部代码文件，与论文中的模型一一对应，可直接复现四个问题的结果'],
  ['image','图片','论文与答辩用到的可视化图表，均为 300 dpi，可直接插入论文'],
  ['file','文件','数据预处理后的输入文件，以及各问运行得到的结果文件']
];
export let SUP_COLOR ={code:'linear-gradient(120deg,#0B2E36,#1E6FA8)',image:'linear-gradient(120deg,#17A2C4,#2EC4B0)',file:'linear-gradient(120deg,#2BA471,#12A594)'};
export let SUP_ICON ={
  code:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  image:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="M21 15l-5-5L5 21"/></svg>',
  file:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};
export function supRow(g,f){
  return '<button class="acard" onclick="toast(\''+f[0]+' 下载为演示功能\')">'+
    '<span class="ai" style="background:'+SUP_COLOR[g]+'">'+SUP_ICON[g]+'</span>'+
    '<span class="at"><b>'+esc(f[0])+'</b><span>'+esc(f[1])+'</span></span>'+
    '<span class="tag-c" style="font-size:11px">'+esc(f[2])+'</span>'+
    '<span class="arrow">下载</span></button>';
}
export function supportHTML(){
  return SUP_GROUPS.map(function(g){
    var list=SUPPORT_CUR[g[0]];
    return '<div class="card" style="margin-bottom:14px"><div class="card-h">'+
        SUP_ICON[g[0]].replace(/#fff/g,'#12A594')+'<h3>'+g[1]+'</h3>'+
        '<span class="tag-c" style="font-size:11px">'+list.length+' 项</span><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\''+g[1]+'打包下载为演示功能\')">打包下载</button></div>'+
      '<div class="card-b"><p class="side-note" style="margin-bottom:12px">'+g[2]+'</p>'+
        '<div class="arts">'+list.map(function(f){return supRow(g[0],f);}).join('')+'</div>'+
      '</div></div>';
  }).join('');
}
export function paperDeliverHTML(){
  if(state.detailId==='p1') return P1_paperDeliverHTML();
  if(state.detailId==='p5') return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>SEM 广告投放策略优化研究</h2>'+
    '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对搜索引擎营销（SEM）广告投放的选词与预算决策问题，本文以某公司 2025 年全年投放日志为基础，构建"效益指标 — 饱和响应 — 单元级再分配"的统一建模框架。问题一通过效益率排序诊断原策略，发现头部 20 词消费占比 41.3%、尾部 20 词占比 6.8%，头部集中度偏低、尾部仍在浪费。问题二以消费为横轴、转化为纵轴，用双阈值把关键词分为黄金 / 重点 / 潜力 / 问题四类，并在 ±10% 扰动下成员变动不超过 8%。问题三在各单元饱和响应函数 f(B)=A·B/(B+τ) 的基础上，由 KKT 条件导出"边际效益相等"的最优性条件，做预算再分配，总期望转化相对原策略提升。问题四把 A_u、τ_u 视为随机变量，用 CVaR 约束给出总展现 / 总点击 / 总消费 / 总转化 / 效益率 / 紧急购流量级六项指标在 90% 与 95% 置信水平下的期望区间，并发现尾部风险主要来自效益端。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：投放策略合理性诊断</li><li>四、问题二：关键词四象限分类</li><li>五、问题三：单元级投放与预算再分配</li><li>六、问题四：不确定性下的 CVaR 决策</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第三章（节选）</h3>'+
    '<div class="formula">f(B) = A · B / (B + τ)　　f′(B) = A · τ / (B + τ)²　　KKT: A_u · τ_u / (B_u + τ_u)² = λ</div>'+
    '<p>考虑到线性响应会高估高出价段流量，本文采用饱和型函数刻画"边际递减"，并配合半饱和出价 τ_u 拟合各单元曲线；在预算上限约束下，由 KKT 条件可解析地给出各单元边际效益相等的再分配方案，避免启发式……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
  return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>微网与外部电网电力调控策略研究</h2>'+
    '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对小区微网在外部电网实时电价下的购电决策问题，本文以 2025 年逐日用能数据为基础，构建"预测 — 计划 — 滚动修正"的统一建模框架。首先建立含充放电互斥约束的混合整数线性规划模型，得到确定信息下的全天最优购电策略：总购电量 59482.70 kWh、总购电费 35126.95 元。进而引入随机森林负荷预测与三日滑动光伏预测，设计带安全裕量系数 α 的两阶段滚动线性规划，全年（334 天报告区间）总购电费降至 1369.18 万元，紧急购电占比 6.0%。进一步考虑每日四次光伏预报，建立带调整触发阈值 θ 的多阶段滚动修正模型，并刻画双向违约结算规则，全年总费用 1535.07 万元，紧急购电占比进一步降至 1.31%。最后在外网电价实时波动情形下重算，得到 1471.70 万元与 1787.47 万元两组结果，并发现安全裕量的最优取值随结算规则变化而发生反转。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：确定信息下的单日 MILP 模型</li><li>四、问题二：预测驱动的两阶段滚动线性规划</li><li>五、问题三：四次预报下的多阶段滚动修正模型</li><li>六、问题四：电价不确定情形下的模型改造</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第三章（节选）</h3>'+
    '<div class="formula">min　Σ_{t=1}^{144} p_t · g_t　　s.t.　g_t + PV_t + d_t = L_t + c_t,\nS_{t+1} = S_t + c_t − d_t / η,　1200 ≤ S_t ≤ 10800,　S_0 = S_144 = 6000</div>'+
    '<p>考虑到若不加充放电互斥约束，求解器会得到同一时段既充又放的假最优解（能量在 η ≠ 1 时被凭空放大），本文引入 0-1 变量 u_t，并配合单时段上限 833.33 kWh 建立紧的上界，保证所得解为全局最优……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
}
/* p1（2026 国赛 A 题 · 中药材热风烘干）论文初稿 */
export function P1_paperDeliverHTML(){
  return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>中药材热风烘干过程的热湿耦合建模与烘干时长确定</h2>'+
    '<div class="dc">24 页 · 图 14 张 · 表 6 张 · 参考文献 11 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对圆柱形中药材（长 25 cm、半径 2 cm）热风烘干的两阶段调控问题，本文建立径向一维热湿耦合偏微分方程组，以有限体积法（21 节点、显式 Euler）统一求解。问题一在附录2 常物性下模拟预热平衡段：1800 s 内药材中心温度升至 33.4188°C、表面 36.5905°C，表面水分降至 1.3120 kg/kg 而内部仍为 2.55，呈现"热快湿慢"特征。问题二换用附录3 变物性模拟全过程，3 h 时中心温度 49.81°C 趋近烘房，中心/表面水分分别为 2.19/1.01 kg/kg。问题三以"各处水分低于 0.15 kg/kg"为判据，由 Cmax(t) 阈值搜索得烘干时长 16.87 h。问题四引入 Landau 坐标将半径收缩（2→1.198 cm）映射到固定域并计入对流泵送项，得烘干时长 21.49 h——附录4 扩散系数比附录3 低约 5 倍，物性放慢主导、几何收缩次要。灵敏度分析表明扩散系数为第一敏感参数，对流换热系数仅影响预热段。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构</li><li>二、机理分析与控制方程</li><li>三、数值方法：有限体积离散</li><li>四、问题一：预热平衡阶段模拟</li><li>五、问题二：全过程热湿耦合模拟</li><li>六、问题三：烘干时长判定</li><li>七、问题四：动边界收缩模型</li><li>八、灵敏度分析与稳健性检验</li><li>九、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第二章（节选）</h3>'+
    '<div class="formula">∂C/∂t = (1/r)·∂/∂r( r·D(C,T)·∂C/∂r )　　r ∈ [0, R]\nρ(C)·cp(C)·∂T/∂t = (1/r)·∂/∂r( r·k(C)·∂T/∂r )\n边界：-D·∂C/∂r|R = km·(C|R−Ca(t))，　-k·∂T/∂r|R = h·(T|R−Ta(t))，　∂/∂r|0 = 0</div>'+
    '<p>考虑到长径比 12.5 ≫ 1，轴向温度梯度相比径向可忽略（端面贡献约 4%），本文将三维问题简化为径向一维柱坐标模型。离散时中心胞元取四分之一圆（体积 dr²/8），表面半胞元的净通量为内部扩散补给减去表面对流传质，两类胞元的守恒形式保证全程质量/能量闭合……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
}
/* 成果导航：论文初稿 / 支撑材料 */
export function dlvNavHTML(cur,setter){
  var sup=(cur!=='paper');
  var meta = sup
    ? '源代码 '+SUPPORT_CUR.code.length+' 项 · 图片 '+SUPPORT_CUR.image.length+' 项 · 文件 '+SUPPORT_CUR.file.length+' 项'
    : '22 页 · 图 15 张 · 表 8 张';
  return '<div class="mini-tabs">'+
    '<button class="mini-tab'+(cur==='paper'?' on':'')+'" onclick="'+setter+'\'paper\')">论文初稿</button>'+
    '<button class="mini-tab'+(sup?' on':'')+'" onclick="'+setter+'\'code\')">支撑材料</button>'+
    '<div style="flex:1"></div>'+
    '<span style="align-self:center;font-size:12.5px;color:#8A9AAD">'+meta+'</span>'+
  '</div>';
}
export function dlvHTML(cur,setter){
  return dlvNavHTML(cur,setter)+(cur==='paper'?paperDeliverHTML():supportHTML());
}
export let dlvTab ='paper';
export function setDlvTab(t){
  dlvTab=t;
  var w=$('dlv-wrap');
  if(w) w.innerHTML=dlvHTML(t,'setDlvTab(');
}

function downloadResultBlob(blob,name){
  saveAs(blob,name);
}
function resultPaperElement(){
  var root=document.querySelector('#unified-result-content .doc, #unified-result-content .result-source');
  return root as HTMLElement|null;
}
function downloadPaperPdf(){
  var root=resultPaperElement();
  if(!root){toast('暂无论文初稿可下载');return;}
  html2pdf().set({margin:10,filename:(state.detailId||'case')+'_论文初稿.pdf',image:{type:'jpeg',quality:.96},html2canvas:{scale:1.5,useCORS:true},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}}).from(root).save();
}
/* 最小可用的 .docx 生成器（替代 html-docx-js，2026-10-19）
   只做一件事：把论文初稿的 HTML 文本按段落塞进 WordprocessingML。
   产物是标准 docx 包（[Content_Types].xml + _rels/.rels + word/document.xml），Word/WPS 都能打开。 */
async function htmlToDocxBlob(html){
  var text=String(html||'')
    .replace(/^[\s\S]*?<body[^>]*>/i,'')
    .replace(/<\/body>[\s\S]*$/i,'')
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<\/(h1|h2|h3|h4|p|div|li|tr)>/gi,'\n')
    .replace(/<[^>]+>/g,'')
    .replace(/&nbsp;/g,' ')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
  var esc=function(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');};
  var paras=text.split(/\n+/).map(function(t){return t.replace(/\s+$/,'');}).filter(function(t){return t.replace(/\s/g,'')!=='';});
  var xml=paras.map(function(t){
    return '<w:p><w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="Microsoft YaHei"/><w:sz w:val="21"/></w:rPr></w:pPr>'+
           '<w:r><w:t xml:space="preserve">'+esc(t)+'</w:t></w:r></w:p>';
  }).join('');
  var zip=new JSZip();
  zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+
    '</Types>');
  zip.folder('_rels').file('.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'+
    '</Relationships>');
  zip.folder('word').file('document.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+xml+
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'+
    '</w:body></w:document>');
  return await zip.generateAsync({type:'blob'});
}
function downloadPaperWord(){
  var root=resultPaperElement();
  if(!root){toast('暂无论文初稿可下载');return;}
  var html='<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,"Microsoft YaHei",sans-serif;line-height:1.7}h2{text-align:center}h3{margin-top:24px}.formula{font-family:monospace;white-space:pre-wrap}</style></head><body>'+root.innerHTML+'</body></html>';
  htmlToDocxBlob(html).then(function(blob){
    downloadResultBlob(blob,(state.detailId||'case')+'_论文初稿.docx');
  }).catch(function(){toast('Word 导出失败，请稍后重试');});
}
function supportEntries(){
  var entries=[];
  if(state.detailId!=='p1'&&state.detailId!=='p3'&&state.detailId!=='p5') return entries;
  ['code','image','file'].forEach(function(kind){
    var list=SUPPORT_CUR[kind]||[];
    list.forEach(function(file){entries.push({kind:kind,name:file[0],description:file[1],state:file[2]});});
  });
  return entries;
}
async function downloadSupportZip(){
  var entries=supportEntries();
  if(!entries.length){toast('暂无支撑材料可下载');return;}
  var zip=new JSZip();
  var folders={code:'01_源代码',file:'02_数据结果',image:'03_可视化图表'};
  entries.forEach(function(file){
    var safe=String(file.name||'支撑材料').replace(/[\\/:*?"<>|]/g,'_');
    var content='文件名：'+file.name+'\n说明：'+(file.description||'')+'\n状态：'+(file.state||'Mock 占位文件')+'\n';
    zip.file(folders[file.kind]+'/'+safe+'.txt',content);
  });
  downloadResultBlob(await zip.generateAsync({type:'blob'}),(state.detailId||'case')+'_支撑材料.zip');
}
function downloadIcon(){return '<svg class="result-download-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';}

/* ================= 案例成果（2026-10-23 分类化） =================
   后端把成果拆成 4 类：paper / table / code / image，条目形如
   {name, category, kind:'text'|'binary', url, size, text?}。
   渲染口径：能在线看的就内嵌（PDF / 图片 / HTML / CSV），docx、xlsx 给下载。 */
var CASE_RESULT_BINARY_EXT=['pdf','docx','xlsx','xls','png','jpg','jpeg','webp','gif','svg'];
var CASE_RESULT_IMAGE_EXT=['png','jpg','jpeg','webp','gif','svg'];
function caseResultExt(name){
  var m=/\.([a-z0-9]+)\s*$/i.exec(String(name||''));
  return m?m[1].toLowerCase():'';
}
function caseResultEntries(managed){
  if(!managed||!managed.resultFilesJson) return [];
  try{
    var parsed=JSON.parse(managed.resultFilesJson);
    if(!Array.isArray(parsed)) return [];
    return parsed.filter(function(file){return file&&file.name;}).map(function(file){
      var ext=caseResultExt(file.name);
      return {
        name:String(file.name),
        category:String(file.category||'paper'),
        kind:String(file.kind||(CASE_RESULT_BINARY_EXT.indexOf(ext)>=0?'binary':'text')),
        url:String(file.url||(file.path?'/case-files/'+file.path:'')),
        text:typeof file.text==='string'?file.text:'',
        size:Number(file.size||0),
        mime:String(file.mime||''),
        ext:ext
      };
    });
  }catch(e){ return []; }
}
function caseResultSize(bytes){
  if(!bytes) return '';
  return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':(bytes/1024).toFixed(0)+' KB';
}
function caseResultDownloadCard(file){
  var meta=caseResultSize(file.size);
  /* 落盘名 ASCII 化过（中文名 → result.pdf），下载文件名用展示名兜回来 */
  return '<div class="result-file-row"><div class="info"><b>'+esc(file.name)+'</b>'+(meta?'<span>'+meta+'</span>':'')+'</div>'+
    '<a class="result-action" href="'+esc(file.url)+'" download="'+esc(file.name)+'" target="_blank" rel="noopener">'+downloadIcon()+'下载</a></div>';
}
function caseResultOpenLink(file){
  return file.url?'<a class="result-action" href="'+esc(file.url)+'" target="_blank" rel="noopener">'+downloadIcon()+'新窗口打开</a>':'';
}
/* ── 赛题数据（2026-10-23）──────────────────────────────────────────────
   数据文件走成果通道的第 5 类（category='data'），落盘在 <protoId>/result/data/。
   以前案例只有论文和代码，读者拿到代码却没有任何输入文件，跑不起来；
   这里把数据单独立一张卡放在代码面板最上面 —— 先下数据，再跑代码。 */
function caseDataEntries(managed){
  return caseResultEntries(managed).filter(function(file){ return file.category==='data'; });
}

function renderCaseDataCard(managed){
  var files=caseDataEntries(managed);
  CASE_DATA_FILES=files;
  if(!files.length) return '';
  var total=files.reduce(function(sum,file){ return sum+(file.size||0); },0);
  return '<div class="card case-data-card"><div class="card-h"><h3>赛题数据</h3><div class="grow"></div>'+
    '<span class="file-state">'+files.length+' 个文件'+(total?' · '+caseResultSize(total):'')+'</span>'+
    '<button class="btn-ghost" onclick="downloadCaseDataZip(this)">'+downloadIcon()+'全部下载</button></div>'+
    '<div class="card-b"><p class="case-data-tip">跑下面的代码之前，先把数据下载到本地；代码按相对路径 <code>data/</code> 读取。</p>'+
    files.map(caseResultDownloadCard).join('')+'</div></div>';
}

/** 全部数据打成一个 zip —— 逐个点太慢，赛题附件常有五六个 */
export async function downloadCaseDataZip(btn){
  if(!CASE_DATA_FILES.length){ toast('这个案例还没有数据文件'); return; }
  var old=btn?btn.textContent:'';
  if(btn){ btn.textContent='打包中…'; btn.disabled=true; }
  try{
    var zip=new JSZip();
    for(var i=0;i<CASE_DATA_FILES.length;i++){
      var file=CASE_DATA_FILES[i];
      if(!file.url) continue;
      var res=await fetch(file.url);
      if(!res.ok) throw new Error(file.name+' 读取失败（HTTP '+res.status+'）');
      zip.file(file.name, await res.blob());
    }
    saveAs(await zip.generateAsync({type:'blob'}), '赛题数据.zip');
    toast('已打包 '+CASE_DATA_FILES.length+' 个数据文件');
  }catch(e){
    toast('打包失败：'+(e&&e.message?e.message:'未知错误'));
  }finally{
    if(btn){ btn.textContent=old; btn.disabled=false; }
  }
}

function caseResultCard(file,body,stateText){
  return '<div class="card result-file-card"><div class="card-h"><h3>'+esc(file.name)+'</h3><div class="grow"></div><span class="file-state">'+esc(stateText)+'</span></div>'+
    '<div class="card-b">'+body+'</div></div>';
}
function caseResultFileHTML(file){
  var ext=file.ext,url=file.url,text=file.text||'';
  if(!url&&!text) return '';
  if(ext==='pdf'&&url){
    return caseResultCard(file,
      '<iframe title="'+esc(file.name)+'" style="display:block;width:100%;height:clamp(640px, calc(100vh - 260px), 900px);border:1px solid #d9e8e7;border-radius:10px;background:#fff" src="'+esc(url)+'"></iframe>'+
      '<div style="margin-top:10px">'+caseResultOpenLink(file)+'</div>','PDF · 内嵌预览');
  }
  if(CASE_RESULT_IMAGE_EXT.indexOf(ext)>=0&&url){
    return caseResultCard(file,
      '<div style="text-align:center"><img src="'+esc(url)+'" alt="'+esc(file.name)+'" loading="lazy" style="max-width:100%;height:auto;border-radius:10px;border:1px solid #e2eeed" /></div>'+
      '<div style="margin-top:10px;text-align:center">'+caseResultOpenLink(file)+'</div>','图片 · 直接预览');
  }
  if(ext==='csv'&&url){
    return caseResultCard(file,'<div class="case-csv" data-case-csv="'+esc(url)+'">正在载入表格…</div>','表格 · 在线预览');
  }
  if(ext==='docx'||ext==='xlsx'||ext==='xls'){
    return caseResultCard(file,caseResultDownloadCard(file),'需下载后查看');
  }
  if(text){
    if(/<!doctype\s+html|<\s*[a-z][^>]*>/i.test(text)){
      return caseResultCard(file,'<iframe title="'+esc(file.name)+'" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" src="data:text/html;charset=utf-8,'+encodeURIComponent(text)+'"></iframe>','HTML · 直接预览');
    }
    return caseResultCard(file,'<pre class="doc-plain">'+esc(text)+'</pre>','文本 · 直接预览');
  }
  if(url&&(ext==='html'||ext==='htm')){
    return caseResultCard(file,'<iframe title="'+esc(file.name)+'" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" src="'+esc(url)+'"></iframe>','HTML · 直接预览');
  }
  if(url&&ext==='pdf'){
    return caseResultCard(file,caseResultDownloadCard(file),'需下载后查看');
  }
  return caseResultCard(file,caseResultDownloadCard(file),'需下载后查看');
}
function caseResultGroupHTML(files,label){
  if(!files.length) return '';
  return '<h3 style="font-size:15px;margin:6px 0 12px">'+esc(label)+' · '+files.length+' 个文件</h3>'+files.map(caseResultFileHTML).join('');
}
/* CSV 在线预览：静态资源是同源的，直接取文本换成表格（xlsx 需要解析库，一律下载）。 */
function parseCsvRows(text){
  var rows=[],row=[],cell='',quoted=false;
  for(var i=0;i<text.length;i++){
    var ch=text.charAt(i);
    if(quoted){
      if(ch==='"'){
        if(text.charAt(i+1)==='"'){cell+='"';i++;}else{quoted=false;}
      }else{cell+=ch;}
      continue;
    }
    if(ch==='"'){quoted=true;continue;}
    if(ch===','){row.push(cell);cell='';continue;}
    if(ch==='\n'){row.push(cell);rows.push(row);row=[];cell='';continue;}
    if(ch==='\r'){continue;}
    cell+=ch;
  }
  if(cell.length||row.length){row.push(cell);rows.push(row);}
  return rows.filter(function(r){return r.length&&r.some(function(c){return String(c).trim()!=='';});});
}
function csvToTableHTML(text){
  var rows=parseCsvRows(String(text||''));
  if(!rows.length) return '<div class="result-empty">表格为空</div>';
  var head=rows[0],body=rows.slice(1,501);
  return '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+head.map(function(h){return '<th>'+esc(h)+'</th>';}).join('')+'</tr></thead><tbody>'+
    body.map(function(r){return '<tr>'+head.map(function(_,i){return '<td>'+esc(r[i]||'')+'</td>';}).join('')+'</tr>';}).join('')+
    '</tbody></table></div>'+(rows.length>501?'<p class="side-note" style="margin:10px 4px">仅展示前 500 行，完整数据请下载原文件。</p>':'');
}
export function wireResultFiles(){
  var nodes=document.querySelectorAll('[data-case-csv]');
  Array.prototype.forEach.call(nodes,function(node:HTMLElement){
    if(node.dataset.loaded) return;
    node.dataset.loaded='1';
    var url=node.getAttribute('data-case-csv')||'';
    fetch(url).then(function(res){
      if(!res.ok) throw new Error('HTTP '+res.status);
      return res.text();
    }).then(function(text){
      node.innerHTML=csvToTableHTML(text);
    }).catch(function(e){
      node.innerHTML='<div class="result-empty">表格载入失败：'+esc(e&&e.message?e.message:'未知错误')+'</div>';
    });
  });
}
function renderUnifiedResultPanel(p,managed){
  var entries=caseResultEntries(managed);
  var paperFiles=entries.filter(function(file){return file.category==='paper';});
  var supportFiles=entries.filter(function(file){return file.category!=='paper';});
  var resultText=entries.length?(entries[0].text||''):'';
  resultText=resultText||(managed&&managed.resultHtml)||'';
  var builtIn=state.detailId==='p1'||state.detailId==='p3'||state.detailId==='p5';

  var paper=paperFiles.length
    ? paperFiles.map(caseResultFileHTML).join('')
    : (builtIn ? paperDeliverHTML() : (resultText ? '<div class="result-source">'+resultText+'</div>' : '<div class="result-empty">暂无论文初稿</div>'));

  var support=supportFiles.length
    ? (caseResultGroupHTML(supportFiles.filter(function(f){return f.category==='table';}),'表格成果')+
       caseResultGroupHTML(supportFiles.filter(function(f){return f.category==='code';}),'代码成果')+
       caseResultGroupHTML(supportFiles.filter(function(f){return f.category==='image';}),'图片成果'))
    : (builtIn ? supportHTML() : '<div class="support-empty"><h3>支撑材料</h3><div class="support-placeholder"><div>表格成果</div><div>代码成果</div><div>图片成果</div><div>可在「案例管理」添加对应入口</div></div></div>');

  /* 演示案例保留原来的「下载 PDF / 下载 Word」；真实案例的按钮由每个文件卡片自己给。 */
  var actions=dlvTab==='paper'
    ? (paperFiles.length
        ? '<div class="result-actions"><span class="result-hint">论文文件 '+paperFiles.length+' 个</span></div>'
        : '<div class="result-actions"><button type="button" class="result-action" onclick="downloadPaperPdf()">'+downloadIcon()+'下载 PDF</button><button type="button" class="result-action" onclick="downloadPaperWord()">'+downloadIcon()+'下载 Word</button></div>')
    : (supportFiles.length
        ? '<div class="result-actions"><span class="result-hint">支撑材料 '+supportFiles.length+' 个文件</span></div>'
        : '<div class="result-actions"><button type="button" class="result-action result-action-primary" onclick="downloadSupportZip()">'+downloadIcon()+'打包下载支撑材料</button></div>');
  return '<div class="result-shell"><h2 class="result-title">成果 · 论文初稿与支撑材料</h2><div class="result-tabs" role="tablist">'+
    '<button type="button" class="result-tab'+(dlvTab==='paper'?' is-active':'')+'" role="tab" aria-selected="'+(dlvTab==='paper'?'true':'false')+'" onclick="setUnifiedResultTab(\'paper\')">论文初稿</button>'+
    '<button type="button" class="result-tab'+(dlvTab!=='paper'?' is-active':'')+'" role="tab" aria-selected="'+(dlvTab!=='paper'?'true':'false')+'" onclick="setUnifiedResultTab(\'support\')">支撑材料</button></div>'+
    '<div class="result-content" id="unified-result-content"><div class="result-content-toolbar">'+actions+'</div>'+(dlvTab==='paper'?paper:support)+'</div></div>';
}
export function setUnifiedResultTab(tab){
  dlvTab=tab;
  var panel=$('panel-result');
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0]||{id:state.detailId,title:'',tag:'',cat:''};
  panel.innerHTML=renderUnifiedResultPanel(p,outsourcedCase(state.detailId));
  wireResultFiles();
}

export function renderResultPanel(p){
  return renderUnifiedResultPanel(p,null);
  if(state.detailId==='p1') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 1800 s 表面温度</div><div class="v">36.59</div><div class="d">°C · 中心 33.42，预热平衡</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 3 h 表面水分</div><div class="v">1.01</div><div class="d">kg/kg · 中心 2.19，全过程</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 烘干时长</div><div class="v">16.87</div><div class="d">h · 固定半径，Cmax=0.15</div></div>'+
      '<div class="kpi"><div class="k">问题四 · 烘干时长</div><div class="v">21.49</div><div class="d">h · 动边界，R 收缩至 1.21 cm</div></div>'+
    '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问结果对照</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>建模要点</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','预热平衡 0-1800 s · 常物性','径向一维 FV · Robin 边界','h=25, km=8e-7, D=7e-9·e^(−0.89C)','表面温度 36.59°C · 表面水分 1.312'],
       ['问题二','全过程 2-3 天 · 变物性','FV + 附录3 经验公式','D=2.4e-3·e^(−0.45C)·e^(−3850/T)','3h 中心 2.19 / 表面 1.01 kg/kg'],
       ['问题三','各处水分 &lt;0.15 判据','Cmax(t) 阈值搜索','阈值 0.15 kg/kg','烘干时长 16.87 h'],
       ['问题四','动边界 · 半径收缩','Landau 坐标 FV + 对流项','附件2 R: 2→1.198 cm · 附录4','烘干时长 21.49 h · R 终 1.207 cm']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
      }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>表5 · 药材烘干过程的水分浓度（问题三，固定半径）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时间/h</th><th>0 cm</th><th>0.5 cm</th><th>1 cm</th><th>1.5 cm</th><th>2 cm（表面）</th></tr></thead><tbody>'+
      [['6','1.1591','1.1146','0.9938','0.8252','0.6384'],
       ['12','0.3423','0.3343','0.3112','0.2756','0.2309'],
       ['16.87（结束）','0.1500','0.1475','0.1402','0.1287','0.1139']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td><td>'+r[5]+'</td></tr>';
      }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">判据为"各处"水分 &lt;0.15 kg/kg——中心永远是最后达标点，16.87 h 时中心恰好 0.1500。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>表6 · 动边界下的水分浓度（问题四，半径收缩）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时间/h</th><th>0 cm</th><th>0.5 cm</th><th>1 cm</th><th>药材表面</th><th>半径/cm</th></tr></thead><tbody>'+
      [['6','2.3091','2.0676','1.3316','0.6204','1.374'],
       ['12','0.8918','0.7591','0.4471','0.2757','1.248'],
       ['18','0.2732','0.2406','0.1589','0.1176','1.214'],
       ['21.49（结束）','0.1500','0.1356','0.0991','0.0810','1.207']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td><td>'+r[5]+'</td></tr>';
      }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">半径收缩后 1.5 cm 位置早已超出药材（6 h 时 R 已降至 1.374 cm），故表中不再有 1.5 cm 列；"药材表面"列随半径内移，其水分始终全场最低。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>预热平衡阶段"热快湿慢"：1800 s 内温度全场上升 5~8.6°C，而水分只在表面约 0.1 cm 薄层内下降（2.55→1.31），内部几乎不变——热扩散率比水分扩散系数高约 4 个数量级；</li>'+
        '<li>固定半径下烘干时长 16.87 h（问题三）；问题四虽然半径收缩 40%（2→1.207 cm）缩短了扩散路径，但附录4 扩散系数比附录3 低约 5 倍，烘干时长反而延长至 21.49 h——<b>物性差异主导、几何收缩次要</b>；</li>'+
        '<li>Landau（ξ=r/R(t)）坐标把变域 PDE 映射到固定域，收缩产生的对流项指向中心，对水分向外迁移起抑制作用；若忽略收缩（固定 R=2 cm + 附录4 物性）时长约 27 h，动边界净加快约 5.5 h；</li>'+
        '<li>工艺启示：D 对温度指数敏感（e^(−3850/T)），恒温段适度提温比单纯延长时间更有效；h 仅影响预热段，后期瓶颈在内部扩散。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
  if(state.detailId==='p5') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 头部消费占比</div><div class="v">41.3%</div><div class="d">头部 20 词 · 尾部 20 词占 6.8%</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 分类稳健性</div><div class="v">±8%</div><div class="d">阈值 ±10% 扰动下成员变动</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 再分配提升</div><div class="v">↑</div><div class="d">总期望转化 · 问题词预算下降</div></div>'+
    '<div class="kpi"><div class="k">问题四 · CVaR 区间</div><div class="v">90/95</div><div class="d">六项指标期望范围 · 区间交付</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问方法对照（基于 2025 全年投放日志）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>决策粒度</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','策略级','效益率排序 + 时间/星期均值','—','头部 20 词消费占 41.3%'],
       ['问题二','关键词级','双阈值四象限分类','消费/转化分位数','黄金/重点/潜力/问题四类'],
       ['问题三','推广单元级','饱和响应 + KKT 再分配','τ_u, λ','总期望转化提升'],
       ['问题四','不确定单元级','CVaR 约束 + 区间交付','置信 90%/95%','六项指标期望区间']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>关键词四象限分类示例（问题二）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>类别</th><th>消费</th><th>转化</th><th>处置</th></tr></thead><tbody>'+
      [['黄金词','高','高','维持预算'],
       ['重点词','低','高','加预算承接'],
       ['潜力词','低','低','择机承接'],
       ['问题词','高','低','释放预算']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">阈值由历史分位数标定；±10% 扰动下四类成员变动不超过 8%，分类稳健。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是诊断：头部集中度偏低、尾部仍在浪费，说明原策略未按效益率配置预算；</li>'+
        '<li>问题二的四象限分类把"治理"从经验升级为阈值可解释规则，且 ±10% 扰动下稳健；</li>'+
        '<li>问题三的 KKT 条件把"预算再分配"从启发式升级为可解释的最优性：各单元边际效益相等；</li>'+
        '<li>问题四的 CVaR 区间把不确定性定位在效益端：95% 置信下效益率下界明显下移，尾部风险来自效益而非消费。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
  return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 全天购电费</div><div class="v">35126.95</div><div class="d">元 · 确定信息下的基准解</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 全年购电费</div><div class="v">1369.18</div><div class="d">万元 · 紧急购电占 6.0%</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 全年总费用</div><div class="v">1535.07</div><div class="d">万元 · 紧急购电降至 1.31%</div></div>'+
    '<div class="kpi"><div class="k">问题四 · 波动电价</div><div class="v">1471.70</div><div class="d">万元 · 重算问题二；重算三为 1787.47</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问结果对照（报告区间 2025-02-01 至 12-31，共 334 天）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>信息条件</th><th>核心方法</th><th>最优参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','电价 / 负载 / 光伏全部已知','单日 MILP + 充放互斥 0-1 变量','—','购电量 59482.70 kWh<br>购电费 35126.95 元'],
       ['问题二','负载与光伏当天未知','随机森林 + 3 日滑动 + 滚动 LP','α = 0.02','总购电费 1369.18 万元<br>紧急购电占比 6.0%'],
       ['问题三','四次光伏预报，可滚动修正','多阶段滚动 LP + 调整触发阈值','α = 0.01, θ = 20 元','总费用 1535.07 万元<br>紧急购电占比 1.31%'],
       ['问题四-2','外网电价实时波动','分层电价预测 + 滚动 LP','沿用 α 网格搜索','总购电费 1471.70 万元'],
       ['问题四-3','波动电价 + 四次预报','不确定电价下的滚动修正','α = 0.02','总费用 1787.47 万元']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>储能设备全天运行状态（问题一）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时段</th><th>充电量 (kWh)</th><th>放电量 (kWh)</th><th>时段末储电量 (kWh)</th></tr></thead><tbody>'+
      [['0:00—4:00','4500.00','0.00','10050.00'],
       ['4:00—8:00','833.33','6365.84','3726.84'],
       ['8:00—12:00','4787.96','1703.00','6143.78'],
       ['12:00—16:00','5286.04','91.10','10800.00'],
       ['16:00—20:00','0.00','5780.13','4377.63'],
       ['20:00—24:00','5333.33','2859.87','6000.00']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">总充电量 20740.67 kWh、总放电量 16799.94 kWh；表中为按 4 小时归并便于阅读，程序输出为 result1.xlsx 的 144 行逐时段明细。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是储能套利：低谷把电存起来、晚高峰顶掉高价购电，全天费用比"随用随买"显著下降，且结果可通过储能递推是否闭合来自检；</li>'+
        '<li>问题二里预测偏差的代价远大于电价差本身 —— 把预测值按安全裕量 α 上抬一点，比把线性规划解得更精细更省钱，α 的最优值由网格搜索给出；</li>'+
        '<li>问题三引入 0:00 之外的预报时刻是有必要的：每加入一次预报，总费用都会下降，但边际收益递减;</li>'+
        '<li>波动电价下结论会反转：一味"多买保安全"的 α 策略在 1.5 倍结算规则下反而更贵，说明安全裕量的最优取值依赖于结算规则本身。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
}
export function openMicrogridReplay(replayHtml){
  var box=$('microgrid-replay');
  var frame=$('microgrid-replay-frame') as HTMLIFrameElement | null;
  if(!box||!frame) return;
  if(replayHtml && replayHtml.trim()){
    /* 案例自带复现 HTML：用 srcdoc 直接渲染，不再回落 p3 静态文件 */
    frame.removeAttribute('src');
    frame.srcdoc = replayHtml;
  } else {
    /* 无自带复现：回落到 p3 内置的「案例复现」静态页（兜底）。
       ⚠ 2026-10-22 修：原先写的是 './cases/p3/microgrid-replay.html'，public 下
       根本没有这个文件 —— Vite dev 的 SPA fallback 会静默回 index.html，
       iframe 表现为一片空白，于是「首页 → 2026 国赛 C 题 · 进入演示」点了没反应。
       真实文件在 public/cases/p3/replay/ 下（1.9MB，与库里 replay_file_name 一致）。
       另：用 getAttribute('src') 比对而不是 frame.src==='about:blank' —— 后者在
       第二次打开时已被真实 URL 顶掉，会导致「开过一次之后再也刷不出来」。 */
    if(frame.getAttribute('srcdoc')) frame.removeAttribute('srcdoc');
    var fallback='./cases/p3/replay/p3_case_replay_01_v6.html';
    if(frame.getAttribute('src')!==fallback) frame.setAttribute('src',fallback);
  }
  /* 手机端覆盖层：srcdoc 与静态文件两条路都要补。
     监听只管「之后每次 load」（换 src / 首次加载都靠它）；
     再立刻调一次，兜住「src 没变、不会重新 load」的第二次打开。 */
  watchEmbedFrame(frame);
  injectEmbedMobileCss(frame);
  box.classList.add('on');
  box.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';
}
export function closeMicrogridReplay(){
  var box=$('microgrid-replay');
  if(!box) return;
  box.classList.remove('on');
  box.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}
=======
>>>>>>> 73800957be8163108af704be245967ff9fbeb556
export function openWorkFromDetail(){
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0];
  var m=outsourcedCase(state.detailId);
  if(m&&m.replayHtml){
    openMicrogridReplay(m.replayHtml);
    return;
  }
  if(p&&p.id==='p3'){
    openMicrogridReplay();
    return;
  }
  startWork((p?p.tag+'：'+p.title:''),true);
}


















































/* ================= 初始化 ================= */

export function initPrototype(){
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++){
    tabs[i].onclick=function(){ setDetailTab(this.getAttribute('data-tab')); };
  }
  var hi=$('home-input');
  hi.addEventListener('input',function(){ autoGrow(this); });
  hi.addEventListener('keydown',function(e){
    /* 中文输入法选词时按 Enter 也会走到这里（isComposing / keyCode 229），
       那不是「发送」的意图 —— 放行给输入法，别把半句话发出去。 */
    if(e.isComposing||e.keyCode===229) return;
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendFromHome(); }
  });
  var wi=$('work-input');
  wi.addEventListener('input',function(){ autoGrow(this); });
  wi.addEventListener('keydown',function(e){
    if(e.isComposing||e.keyCode===229) return;
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendInWork(); }
  });
  renderCarousel();
  renderFilters();
  renderGrid();
  startCarousel();
  /* 闸门看护常驻（见 ensureGateTick）：气泡定时器会随状态收尾而停，闸门不能跟着停 */
  ensureGateTick();
}

/* ⚠️ 这个 bridge 是模板字符串（反引号是它的结束符）：
 *    - 代码里要写反引号必须转义成 \`，注释里干脆别写 —— 顺手写一个就会把
 *      模板截断，报的是「Unexpected identifier」这种对不上号的语法错
 *    - 内联处理器里不要写 \' ，会被提前解义成 ' 而生成坏代码；参数走 data-*
 * ==================================================================
   迁移桥接层（非原型原码，本次新增）
   ================================================================== */

/* ── 沙箱衔接（非原型原码，本次新增）─────────────────────────────────────

   对话里代码生成好之后，用户可以选择把它丢进真沙箱去跑；跑完的产物再回到
   这条对话里。这两件事原型都没有，所以放在桥接层，规则与上面一致：
     - 按钮跟原型其它按钮一样走 inline onclick → 必须挂到 window（见下）
     - 跳转不在这里做 —— core 不认识路由，通过 hooks 交给接入方
     - 去程/回程的凭据格式见 data/runHandoff.ts
   注意：下面刻意不写内联处理器里的引号（让按钮从 data-* 读参数），
   因为这个 bridge 本身是模板字符串，写 \' 会被提前解成 ' 而生成出坏代码。 */




<<<<<<< HEAD
/**
 * 案例详情页「代码」里的「在沙箱上运行」。
 *
 * 两种来源共用这一个入口：
 *   data-code-idx >= 0  管理员录入的案例代码（CASE_CODE_FILES 里那一条）
 *   data-code-idx = -1  内置样例的主程序（PY_CODE_CUR）
 *
 * 带**整批**文件过去、默认打开被点的那个：一问的代码常要 import 另一问的模块，
 * 只带一个文件进沙箱等于让它半路 ENOENT。
 */
export function openCaseCodeSandbox(btn) {
  var idx = -1
  if (btn && btn.getAttribute) idx = Number(btn.getAttribute('data-code-idx'))
  if (!(idx >= 0)) idx = -1
  var files = [], target = ''
  if (idx >= 0 && CASE_CODE_FILES[idx]) {
    for (var i = 0; i < CASE_CODE_FILES.length; i++) {
      var f = CASE_CODE_FILES[i]
      if (f && typeof f.text === 'string' && f.text) {
        files.push({ path: f.name || ('code' + (i + 1) + '.py'), content: f.text })
      }
    }
    target = CASE_CODE_FILES[idx].name || ''
  }
  if (!files.length && PY_CODE_CUR) files = [{ path: 'main.py', content: PY_CODE_CUR }]
  if (!files.length) { toast('这个案例还没有可运行的代码'); return }
  if (!target) target = files[0].path
  /* 连同赛题数据一起交给沙箱：只带代码不带数据，读者进去还是跑不动（2026-10-23） */
  var dataFiles = CASE_DATA_FILES.filter(function (f) { return f && f.url }).map(function (f) {
    return { name: f.name, url: f.url, size: f.size || 0 }
  })
  gotoSandboxCode({ files: files, codeName: target, label: '案例代码', dataFiles: dataFiles })
}
=======
>>>>>>> 73800957be8163108af704be245967ff9fbeb556








/* ── 真实分析通道（非原型原码，本轮新增）─────────────────────────────────

   把 2026 国赛 C 题那条「分析 → 候选模型」从**写死的剧本**换成**智能体实时生成**。
   三道纪律：
     - 内置剧本一行不改：取不到真实内容时原样走它，它是永久的兜底
     - 页内标注来源：真实 / 内置要看得出来，不把生成内容说成预设内容
     - 只在这一层动手：core.ts 里的原型逻辑仍逐字未改（除几处标了「~接入改动」的开口）

   与沙箱那套的区别：沙箱解决「怎么跑代码」，这里解决「分析和候选从哪来」。 */



















/* ==================================================================
   产物卡（Step3，2026-10-09）

   跑完分析后往对话区追一张「智能体产物」卡：列出本会话 + 全部子会话
   artifacts/ 下的**全部**文件（先不过滤），点一张进右侧抽屉看文本。

   两个纪律：
     · **不写内联 onclick**（bridge 是模板字符串，内联处理器里的引号会在生成期
       被提前解义），参数一律走 data-* + 事件委托；
     · **事件委托挂在外层容器上**：卡片墙是整块 innerHTML 重画的（点一次「刷新」
       就重画一次），直接绑在卡片上的监听器会随节点一起消失，挂容器不会。
   ================================================================== */







/* ==================================================================
   分析报告卡

   「以 docx 为主，动画以 html」：分析跑完后，把产物里的分析主稿整理成 Word
   交到对话区（挑文件 + 调后端导出 + 下载全在 analysis 模块里）。动画产物是
   HTML，本来就能在浏览器里直接跑，不进这条路径。

   与产物卡同构，刻意**各占一条气泡**：产物卡是「清单」，报告卡是「这一份成品」，
   混在一起用户分不清哪个是能直接交出去的东西。
   ================================================================== */


























































/* ── 附件真上传（非原型原码，本轮新增）─────────────────────────────────────

   把首页与工作台那两个「上传」按钮接成真上传。分工：
     -    校验与暂存交给 flow（只有它知道 caseId 与会话）
     - 首页入口：选完先留着，点「开始演易」时随 start() 传到本题会话
     - 工作台入口：题目已经定了，选完当场传

   附件条插在 composer **内部**（textarea 与工具条之间），看起来就是输入框
   自带的一排附件 —— 不改模板结构，也就不碰原型那 162 个函数依赖的 id。
   三种状态各自可见：待上传（黄点，文件还只在浏览器里）、上传中（蓝点闪，
   正在送进会话）、已上传（绿点，智能体读得到）。传完还会 toast 一次。

   注意：这里的内联处理器一律从 data-* 取参数、不写引号（bridge 是模板字符串，
   写 \' 会被提前解义成 ' 而生成出坏代码）。 */























/* ── 题目文件（本轮新增）─────────────────────────────────────────────────

   题面有两个来源：输入框里手写的文字，和用户上传的题目文件。后者让
   「只传文件、一个字不打」也能开跑 —— 题面正文由文件承担，站点只负责
   把它送进会话，并告诉智能体「题面在这个文件里，先读它」。 */

















/* ── S2 真实动画通道（非原型原码，本轮新增）───────────────────────────────

   把「分析 → 可视化演示」从**内置演示**换成分析动画智能体实时生成：
   在后台生成（不阻塞当前步骤），右下角小浮窗报进度；生成完的每一档
   登记进 ANIM_BANK，内容用 blob URL 挂 iframe（与全屏层同一隔离口径）。

   诚实性三条：
     - 接管期间**不登记内置演示**（regAnims 改走 animRealRegister），
       免得真实与内置混在一张列表里分不清；
     - 失败不说成成功：抽屉里如实写「这一档没有真实产物」；
     - 换题 / 重试把上一题留下的 blob URL 全部 revoke。 */

         /* 真实动画是否接管（接管期间内置演示让位） */
      /* 这道题是否试过真实通道（区分「没试过」与「试过但失败」） */
          /* k → blob URL */







/* ⛔ 进度浮窗已移除（2026-10-15，按用户要求）
   ─────────────────────────────────────────────────────────────
   原来右下角有一个常驻浮窗（「正在生成分析动画 / 已用时 X 秒 · 已出 N 档 /
   动画在后台生成… / 先收起」，含一块思考·工具明细实时区）。现已整体去掉：
   右栏「可视化演示」tab 是唯一的进度出口，浮窗与之重复。

   连带影响（有意为之）：浮窗那块的 `.anf-live` 是动画链路的实时区通道宿主，
   不建浮窗 ⇒ 不再 liveAttach ⇒ 流式思考/工具明细不再上屏（本来也只画在浮窗里）。
   产物流转、右栏「出到哪档看到哪档」全部照旧。

   下面的状态轮询**必须保留**：它不是为浮窗服务的，还承担两个副作用 ——
   done 时把已收到的档位登记给右栏（animRealRegister）、failed 时刷新抽屉。 */



/* ── 右栏「演示」面板（2026-10-13 新增）────────────────────────────────────

   动画在后台生成：解答做到哪一步，右栏就出哪一步的演示。面板沿用原型
   「可视化演示」那套样式（.card + .stage + 档位 chips），常驻右栏第三个 tab；
   点档位即切，全屏按钮照旧进 .afs 全屏层。

   「跟随解答步骤」用 curStep（renderSteps / syncSteps 写入，0=全局分析、
   1..4=问题一～四）—— 与动画档位的 k 是同一套序号（动画助手的产物文件名
   序号前缀就是步骤号）。自动跟随的取法：优先与解答当前步骤同号的档；
   动画还没跑到解答进度就退回不超过它的最大号；先行出了后面的档也不留空。

   驱动：onUpdate（档位新增）+ 1.2 秒轮询（状态 / 进度 / 解答步骤变化）。
   重画前先对签名 —— stage 里的 iframe 一重画就重播，能省则省。 */

      /* 面板轮询句柄 */
          /* 上次渲染签名 */
        /* 用户手动选中的档位；null=自动跟随解答步骤 */
         /* onUpdate 订阅的退订函数 */























/* ── S3 真实代码通道（非原型原码，本轮新增）───────────────────────────────

   把「选定模型 → 代码」从**内置剧本代码**换成解题代码智能体实时生成：
   选定后弹等待气泡（可跳过），完成后真实源码包交给抽屉展示。

   与 S2 的关键差别：智能体的契约是**只生成不运行**（executed_problem_code:false）。
   所以页内那个「▶ 运行代码」不给 —— 它打的是内置剧本的输出，挂在真实源码下面
   等于把示意值说成实算结果。只留「复制 / 下载 / 交给沙箱」。 */

































/* ==================================================================
   工作台任务仓（2026-10-08 新增）

   为什么：工作台的状态（state.workTitle / detailId / 对话区 DOM）以前只在内存里，
   一次刷新、一次 Vite 热更新重载就全没了 —— 重载后 applyRoute 会调 go('work')，
   而 go() 第一行是 if(!state.workTitle){ toast(...); return }，于是视图停在首页、
   地址栏却还挂着 #/work，看着就是「聊着聊着跳回首页」。

   这里做两件事：
     ① 开题时向任务仓登记一条（题面 / 题号 / 是否来自详情页）；
     ② 对话区**按任务分桶** —— 每个任务一个容器，前台那个挂在 #stream-in 里，
        其余任务的容器留在内存（节点不销毁）。所以切走再切回来，两边内容都在，
        也不会出现「A 的异步回调把消息写进 B 的对话」。

   数据落盘在 stores/tasks.ts（Vue 侧）；这里只通过 hooks 问两个问题：
   「现在前台是哪条任务」「开一条新任务」。core 不认识 localStorage。
   ================================================================== */
      /* taskId -> 该任务的对话区容器 */
    /* 当前挂在 #stream-in 里的那条任务的 id */



















/** 把原型那一整套全局函数还原到 window。
 *
 *  为什么必须这么做：原型的 HTML 里写的是 inline onclick="go('home')" 这类
 *  内联处理器，浏览器只在 window 上找这些名字。Vue 模板沿用同一套 HTML
 *  （这样行为逐字不变），所以函数得回到 window 上。
 *  这也是原型原本的运行时形态（它的函数本来就是全局的）。 */
export function installPrototypeGlobals() {
  const w = window as unknown as Record<string, unknown>
  const fns: Record<string, unknown> = {
    "$": $,
    "esc": esc,
    "hl": hl,
    "toast": toast,
    "fmt": fmt,
    "go": go,
    "pcardHTML": pcardHTML,
    "renderCarousel": renderCarousel,
    "carMeasure": carMeasure,
    "carRender": carRender,
    "carGo": carGo,
    "carMove": carMove,
    "startCarousel": startCarousel,
    "stopCarousel": stopCarousel,
    "frowHTML": frowHTML,
    "renderFilters": renderFilters,
    "setCat": setCat,
    "setYear": setYear,
    "setType": setType,
    "filtered": filtered,
    "renderGrid": renderGrid,
    "useSample": useSample,
    "demoProblem": demoProblem,
    "pickFile": pickFile,
    "sendFromHome": sendFromHome,
    "openDetail": openDetail,
    "setDetailTab": setDetailTab,
    "renderDetailPanels": renderDetailPanels,
    "jumpBook": jumpBook,
    "animSVG": animSVG,
    "renderAnimPanel": renderAnimPanel,
    "switchAnim": switchAnim,
    "renderCodePanel": renderCodePanel,
    "runCode": runCode,
    "supRow": supRow,
    "supportHTML": supportHTML,
    "paperDeliverHTML": paperDeliverHTML,
    "dlvNavHTML": dlvNavHTML,
    "dlvHTML": dlvHTML,
    "setDlvTab": setDlvTab,
    "setUnifiedResultTab": setUnifiedResultTab,
    "downloadPaperPdf": downloadPaperPdf,
    "downloadPaperWord": downloadPaperWord,
    "downloadSupportZip": downloadSupportZip,
    "renderResultPanel": renderResultPanel,
    "openWorkFromDetail": openWorkFromDetail,
    "openMicrogridReplay": openMicrogridReplay,
    "closeMicrogridReplay": closeMicrogridReplay,
    "AR": AR,
    "genAnim": genAnim,
    "refreshAnimDrawer": refreshAnimDrawer,
    "regAnims": regAnims,
    "animShotHTML": animShotHTML,
    "animMeta": animMeta,
    "fsBtnHTML": fsBtnHTML,
    "openAnimFs": openAnimFs,
    "switchAfsTab": switchAfsTab,
    "closeAnimFs": closeAnimFs,
    "unmountAnim": unmountAnim,
    "mountAnim": mountAnim,
    "runAnimScript": runAnimScript,
    "renderAfsTabs": renderAfsTabs,
    "animDone": animDone,
    "pendAnim": pendAnim,
    "animList": animList,
    "setPhase": setPhase,
    "mkey": mkey,
    "scrollBottom": scrollBottom,
    "renderSteps": renderSteps,
    "artHTML": artHTML,
    "actsHTML": actsHTML,
    "fileChipsHTML": fileChipsHTML,
    "msgHTML": msgHTML,
    "pushMsg": pushMsg,
    "openArtOfType": openArtOfType,
    "autoOpenArt": autoOpenArt,
    "thinking": thinking,
    "startWork": startWork,
    "sendInWork": sendInWork,
    "userTurn": userTurn,
    "openArt": openArt,
    "openDrawer": openDrawer,
    "closeDrawer": closeDrawer,
    "drawerAnim": drawerAnim,
    "artBody": artBody,
    "renderMine": renderMine,
    "toggleWork": toggleWork,
    "toggleShare": toggleShare,
    "miniHTML": miniHTML,
    "setMiniTab": setMiniTab,
    "autoGrow": autoGrow,
    'openSandboxRun': openSandboxRun,
    'sandboxRunBtn': sandboxRunBtn,
    'openSandboxArtifacts': openSandboxArtifacts,
    'openCaseCodeSandbox': openCaseCodeSandbox,
    'attachStripRemove': attachStripRemove,
    'attachRerun': attachRerun,
    'pickProblem': pickProblem,
    'pickData': pickData,
  }
  Object.assign(w, fns)
  w.__smyyPrototype = { installed: true, count: 87 }
}

export const PROTOTYPE_FN_COUNT = 87
