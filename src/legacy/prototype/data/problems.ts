/* eslint-disable */
// @ts-nocheck
/* 静态数据外置（2026-10-27）：以下数据逐字迁自 src/legacy/prototype/core.ts。
   本文件只放数据，不放逻辑；对外仍由 core.ts import + re-export，
   现有引用方（PrototypeShell.vue / outsourcedCaseSeeds.ts）不用改。
   题库 / 我的成果 / 首页样例。注意 CATS、TYPES、YEARS 会被 rebuildTaxonomy() 重新赋值，仍留在 core.ts。 */

/* ================= 数据 ================= */
/* 题库：全部为 2026 年真题（2026 高教社杯国赛 A–E + 2026 MCM/ICM A–F） */
export let PROBLEMS = [
  {id:'p1',title:'中药材热风烘干过程的热湿耦合建模',tag:'2026国赛A题',cat:'国赛本科',year:'2026',level:'本科',type:'机理建模',
   desc:'对圆柱形药材建立预热平衡与恒温干燥两阶段的热质传递模型，求解内部温度与水分浓度演化，并据此确定满足含水率要求的烘干时长。',
   tags:['偏微分方程','数值计算','动边界','Robin 边界'],views:5318,diff:'较难',team:'3 人',cover:'chart',coverImage:'/covers/herb-drying-cover.png',coverFallback:'/hero-assets/herb-drying-cover-v1.png'},
  {id:'p2',title:'无线电干扰源的快速自动定位与清除',tag:'2026国赛B题',cat:'国赛本科',year:'2026',level:'本科',type:'搜索仿真',
   desc:'机器狗搭载测向机在半径 1800 m 区域内找出 10–16 个干扰源，需给出发现—定位—清除的完整策略，并接受模拟器三次正式测试。',
   tags:['交会定位','覆盖构型','路径规划','策略仿真'],views:4702,diff:'较难',team:'3 人',cover:'map',coverImage:'/covers/radio-interference-localization-cover.png',coverFallback:'/hero-assets/radio-interference-localization-cover-v1.png'},
  {id:'p3',title:'微网与外部电网的电力调控策略',tag:'2026国赛C题',cat:'国赛本科',year:'2026',level:'本科',type:'优化决策',
   desc:'小区微网含 12000 kWh 储能与光伏，每日 0:00 制定 144 个时段的购电计划；在信息确定、负载未知、四次预报、电价波动四种情形下分别求解。',
   tags:['混合整数规划','滚动优化','负荷预测','储能调度'],views:6945,diff:'中等',team:'3 人',cover:'bar',demo:true,coverImage:'/covers/microgrid-power-dispatch-cover.png',coverFallback:'/hero-assets/microgrid-power-dispatch-cover-v1.png'},
  {id:'p4',title:'用频装备的时频冲突检测与消解',tag:'2026国赛D题',cat:'国赛专科',year:'2026',level:'高职',type:'组合优化',
   desc:'依据附件用频计划精确检测全部 297 对时频冲突，在消解规则相互矛盾的条件下给出整数规划层面的全局方案，并最大化新增 C 类装备数量。',
   tags:['冲突图','整数规划','资源装填','周期性'],views:2860,diff:'中等',team:'3 人',cover:'net',coverImage:'/covers/frequency-conflict-resolution-cover.png',coverFallback:'/hero-assets/frequency-conflict-resolution-cover-v1.png'},
  {id:'p5',title:'SEM 广告投放策略优化',tag:'2026国赛E题',cat:'国赛专科',year:'2026',level:'高职',type:'数据分析',
   desc:'基于某公司 2025 年 SEM 投放数据构造关键词效益指标，把词划分为黄金 / 重点 / 潜力 / 问题四类，在预算约束下给出选词、出价与投放节奏最优策略。',
   tags:['指标体系','关键词分类','预算分配','CVaR'],views:3124,diff:'入门',team:'3 人',cover:'scatter',demo:true,coverImage:'/covers/sem-ad-optimization-cover.png',coverFallback:'/hero-assets/sem-ad-optimization-cover-v1.png'},
  {id:'p6',title:'智能手机电池耗电建模',tag:'2026美赛A题',cat:'美赛MCM',year:'2026',level:'本科',type:'机理建模',
   desc:'建立锂电池 SOC 的连续时间模型，刻画屏幕亮度、处理器负载、网络活动与温度对耗电的影响，预测不同场景下的剩余可用时间并给出续航建议。',
   tags:['连续时间模型','参数辨识','敏感性分析'],views:3981,diff:'中等',team:'3 人',cover:'line',coverImage:'/covers/smartphone-battery-cover.png',coverFallback:'/hero-assets/smartphone-battery-cover-v1.png'},
  {id:'p7',title:'太空电梯系统建立月球殖民地',tag:'2026美赛B题',cat:'美赛MCM',year:'2026',level:'本科',type:'优化决策',
   desc:'比较太空电梯三银河港、传统火箭与两者组合三种方案，计算运送 1 亿公吨物资到月球的时间表与成本，并分析系统失效、水需求与环境影响。',
   tags:['物流规划','可靠性','多目标权衡'],views:2574,diff:'较难',team:'3 人',cover:'net',coverImage:'/covers/space-elevator-moon-cover.png',coverFallback:'/hero-assets/space-elevator-moon-cover-v1.png'},
  {id:'p8',title:'舞动明星的数据洞察',tag:'2026美赛C题',cat:'美赛MCM',year:'2026',level:'本科',type:'数据分析',
   desc:'依据各赛季评委分与淘汰结果反演每位选手的粉丝投票，比较排名法与百分比法对淘汰的影响，并设计一个更公平的投票机制。',
   tags:['反演估计','投票机制','回归分析'],views:3346,diff:'中等',team:'3 人',cover:'scatter',coverImage:'/covers/dancing-stars-insight-cover.png',coverFallback:'/hero-assets/dancing-stars-insight-cover-v1.png'},
  {id:'p9',title:'成功的体育管理',tag:'2026美赛D题',cat:'美赛ICM',year:'2026',level:'本科',type:'优化决策',
   desc:'为球队老板设计动态决策模型，随战绩与财务变化调整阵容招募与运营策略，量化门票定价、场馆投资等商业决策对球队利润与价值的影响。',
   tags:['动态规划','收益建模','策略仿真'],views:2195,diff:'中等',team:'3 人',cover:'chart',coverImage:'/covers/sports-management-cover.png',coverFallback:'/hero-assets/sports-management-cover-v1.png'},
  {id:'p10',title:'被动式太阳能遮阳设计',tag:'2026美赛E题',cat:'美赛ICM',year:'2026',level:'本科',type:'机理建模',
   desc:'为 Sungrove 与 Borealis 两所大学设计被动太阳能遮阳方案，在建筑朝向、窗墙比与热惰性约束下预测太阳得热并优化供暖制冷能耗。',
   tags:['建筑热工','能耗模拟','气候情景'],views:1832,diff:'中等',team:'3 人',cover:'line',coverImage:'/covers/passive-solar-shading-cover.png',coverFallback:'/hero-assets/passive-solar-shading-cover-v1.png'},
  {id:'p11',title:'生成式 AI 的取舍',tag:'2026美赛F题',cat:'美赛ICM',year:'2026',level:'本科',type:'评价预测',
   desc:'选取 STEM、技工与艺术三类职业，建立数据驱动模型量化生成式 AI 的岗位替代与增强效应，并据此为不同类型高校给出课程调整建议。',
   tags:['数据驱动','政策分析','情景预测'],views:2076,diff:'中等',team:'3 人',cover:'bar',coverImage:'/covers/generative-ai-tradeoffs-cover.png',coverFallback:'/hero-assets/generative-ai-tradeoffs-cover-v1.png'}
];

/* ================= 案例库 → 首页题库（2026-10-22） =================
   背景：上面这 11 条是写死的真题，首页轮播 / 筛选 / 全部赛题都直接读它。
   案例管理改接后端库以后，**库才是事实来源**：库里新增的案例要出现在首页、
   库里删掉的案例要从首页消失。原先只靠 hasPublishedCase 加一个角标，
   于是「案例管理里删掉 p8」之后首页卡片纹丝不动 —— 用户看到的正是「删了还在」。

   做法：把后端列表合成为 PROBLEMS 的形状（保留内置的封面 / 简介 / 浏览量等
   静态资产，元数据以库为准），再重建筛选选项并重绘三块区域。
   BASE_PROBLEMS 是原始快照：每次重载都从快照重建，连点两次也不会丢内置字段。 */
export let BASE_PROBLEMS = PROBLEMS.map(function(p){ return Object.assign({}, p); });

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

/* ================= 首页：输入 ================= */
export let SAMPLES = [
  '2026 国赛 A 题：中药材热风烘干。圆柱形药材长 25 cm、半径 2 cm，初温 28°C，初始干基含水率 2.55 kg/kg。请建立预热平衡阶段药材内部热传导与水分扩散的数学模型，给出数值计算方法。',
  '2026 国赛 B 题：在半径 1800 m 的圆形区域内有 10–16 个无线电干扰源，机器狗搭载测向机（示向度误差 ±1°，有效接收半径 1000–1500 m）。请给出发现—定位—清除的一般策略，并用模拟器做三次正式测试。',
  '2026 MCM-A 题：建立智能手机锂电池 SOC 的连续时间模型，考虑屏幕亮度、处理器负载、网络活动与环境温度等因素，预测不同使用场景下的耗尽时间并给出续航建议。'
];
