/* eslint-disable */
// @ts-nocheck
/* p3 案例正文与演示数据。 */
import { caseEquation } from '../../detail/documentMath'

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
  caseEquation(String.raw`\mathrm{MAPE}=\frac{1}{n}\sum\frac{|y-\hat y|}{y}\times100\%`)+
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
  caseEquation(String.raw`\begin{aligned}
    \min\quad&\sum_t p_tg_t\\
    \text{s.t.}\quad&g_t+d_t+PV_t=L_t+c_t &&\text{（功率平衡）}\\
    &S_t=S_{t-1}+c_t-\frac{d_t}{\eta} &&\text{（储能递推，}\eta=0.9\text{）}\\
    &1200\le S_t\le10800,\quad S_0=S_{144}=6000\\
    &c_t\le833.33u_t,\quad d_t\le833.33(1-u_t) &&\text{（充放互斥）}
  \end{aligned}`)+
  '<p>最后一行是本题最容易被忽略的约束。若不加 0-1 变量（或等价的 Big-M / 互补约束），求解器会得到"同一时段既充又放"的假最优解，因为充放效率差会让能量在纸面上凭空增值。</p>'+
  '<div class="note">灵敏度好素材：改变 S_min（1200 → 1500 kWh）后总费用只上升约 0.35%，说明运行区间下界不是敏感参数；而效率的写法（单侧折算 vs 双侧开方）对结果的影响明显更大。</div>'},
 {t:'从问题一到问题四的升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题二：预测 + 安全裕量</h3>'+
  '<p>负载用随机森林（输入为 Lag-1…Lag-7 同 时段值、时段序号、星期类别），光伏用近 3 日同 时段滑动平均。训练按月滚动，只用历史数据。<span class="kv">关键是引入安全裕量系数 α</span>：把预测负载上抬 α 后再做计划，用"多买一点"的确定性成本去对冲"缺口按 5 倍结算"的风险。</p>'+
  caseEquation(String.raw`\hat L_t=(1+\alpha)L_{\mathrm{pred},t}`)+
  '<p>α 需要在网格上搜索：太小则紧急购电频繁，太大则日常浪费，全年总费用对 α 呈明显的 U 型曲线。本题最优取 α = 0.02。</p>'+
  '<h3 style="font-size:14.5px">问题三：多阶段滚动 + 双向违约</h3>'+
  '<p>每次预报到手后重新优化剩余时段。若新方案带来的期望节省小于设定阈值 θ，则维持原计划不变，避免"为了修正而修正"。实际与计划的偏差按规则双向结算：</p>'+
  caseEquation(String.raw`\begin{aligned}
    \text{费用}={}&\sum p_tg_t^{\text{计划}}+0.5\sum p_t(g_t^{\text{计划}}-g_t^{\text{实际}})^+\\
    &+1.5\sum p_t(g_t^{\text{实际}}-g_t^{\text{计划}})^++5\sum p_te_t
  \end{aligned}`)+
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

export let ALL_ANIMS =[
  ['0','全局分析 · 通用名词 / 数据 / 约束 / 四问关系'],
  ['1','问题一 · 确定信息下的储能套利轨迹'],
  ['2','问题二 · 全年滚动的计划 vs 实际费用累计'],
  ['3','问题三 · 四次预报下的计划修正效果'],
  ['4','问题四 · 波动电价与预测带宽叠加演示']
];

/* ===== 五个可视化演示：HTML / CSS / JS 全部内联在本文件里
       （见文件底部的 <template id="anim-tpl-0..4">），
       双击 file:// 打开即可播放，不依赖外部 HTML、不需要本地服务器、也不使用 iframe ===== */
/* 静态资源已按案例分目录：public/cases/<protoId>/{anims,anim-shots}/
   —— 详见 public/cases/README.md */
export const ANIM_SHOT: Record<string, string> = {
  '0': './cases/p3/anim-shots/0.png',
  '1': './cases/p3/anim-shots/1.png',
  '2': './cases/p3/anim-shots/2.png',
  '3': './cases/p3/anim-shots/3.png',
  '4': './cases/p3/anim-shots/4.png'
};
