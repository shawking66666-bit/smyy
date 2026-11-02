"""Generate a separately named paper revision from explicit P09 edits and verified local calculations."""
from pathlib import Path
import difflib
import hashlib
import json

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'outputs/p09-paper-consistency'
PAPER = 'paper_v1.1_P09_REVIEW.md'
BACKFILL = 'backfill_list_v1.1_P09_REVIEW.md'
SOURCE = Path('C:/Users/ASUS/Downloads/论文初稿.md')
LIST_SOURCE = ROOT / '.artifacts/verify/task-investigation-20261102/backfill_list_v1.0.preview.md'
LABELS = ['黄金词', '重点词', '潜力词', '问题词', '无效词']


def main():
    audit = json.loads((OUT / 'verification.json').read_text(encoding='utf-8'))
    original = SOURCE.read_text(encoding='utf-8-sig')
    paper = original
    source_list = LIST_SOURCE.read_text(encoding='utf-8-sig')
    edits = []
    def change(before, after):
        nonlocal paper
        assert paper.count(before) == 1, before[:100]
        paper = paper.replace(before, after, 1)
        edits.append(before.splitlines()[0])
    def section(start, end, body):
        before = paper[paper.index(start):paper.index(end)]
        change(before, start + '\n\n' + body.strip() + '\n\n')

    change('当前版本：paper_v1.0', '当前版本：paper_v1.1_P09_REVIEW')
    change('阶段：S5 论文完整初稿（空缺已用代码自检值补齐，标 E 级）', '阶段：S5 论文口径核对修订稿（非提交版）')
    change('本文为竞赛论文完整初稿。用户回传结果支持的数字标 A、B、C 级；未取得回传的空缺已用代码包隔离自检运行值补齐，一律标 E 级并在表注与段末声明，读者可据此区分实测与自检。少数必须由用户真机复现才能确认的事项仍列于附录 C。稿件不得直接提交，须经用户按当年赛事规则逐项复核。', '本文保留原完整初稿的结构。原稿的用户回传结果支持数字沿用 A、B、C 级；本轮问题二金额和敏感性数值为有输入哈希和执行记录的本地复算，标 E 级。其余原稿 E 级记录未在本轮重新验证，不能把原稿的“自检”标记视为本轮确认。必须由用户补充或确认的事项列于附录 C。稿件不得直接提交，须经用户按当年赛事规则逐项复核。')
    change('## 摘要', f'本轮仅核对并修订问题二分类口径、相关结果表和清单指针。新数值为本地复算，沿用 E 级性质，不视为用户新增回传；问题一、三、四的原稿内容未在本轮重新验收。旧自检来源与远端版本仍待核实，详见 `{BACKFILL}`。\n\n## 摘要')
    old_abstract = original[original.index('问题二先用硬规则'):original.index('\n\n问题三建立')]
    change(old_abstract, '问题二先以零消费且零点击识别无效词，再按成本与效益两轴进行四象限分类。本轮核对的本地脚本以非无效词总体的双轴 p60 为基准，效益为单位成本交互效率，并非原稿所写的熵权综合得分。2,227 条逐词类别及 12 个单元的分类成员与本地 result2 一致：无效词 890 个、潜力词 529 个、黄金词 273 个、问题词 273 个、重点词 262 个。新增金额汇总和敏感性结果为本地复算 E 级；这些核对不证明远端回传使用了同一代码版本。')
    change('成本维度用消费额的分位排名，效益维度用熵权合成的综合得分。熵权的作用是不依赖专家判断地给点击量、浏览量、跳出率、平均访问时长定权，避免等权时被量纲与绝对量主导。阈值主口径取中位数分位 0.5，另报 0.4 与 0.75 两档做敏感性。', '本轮可复核的分类脚本以消费额作为成本轴，以点击量、跳出率和词级浏览深度构造单位成本效益代理值。两轴阈值均取非无效词总体的 p60；p40、p50、p75 用于同口径敏感性对照。原稿的熵权效益属于另一套未复现的自检口径，不能用于解释这份分类明细。')
    change('用均值做阈值会把绝大多数词划入"高成本"', '均值容易受到少数高消费词影响，其对应的高低成本占比须由数据核对，不能预先断言')
    change('A3：浏览深度用全局每点击浏览数换算，附件无单元级浏览深度。', 'A3：问题二浏览深度按词级浏览量除以点击量计算，零点击时按脚本置 0；其他模块若另用全局折算，应在各自口径中另行核对。')
    change('A3 的全局折算抹平了单元间浏览深度差异，故浏览量一列只作量级参考。', 'A3 的词级比值是交互深度代理，不能直接解读为注册率或业务价值。')
    change('| e(u,k) | 关键词的效益综合得分 | 无量纲 |', '| e(u,k) | 问题二单位成本交互效益代理值 | 代理量/元 |')
    change('| F | 分位阈值（主口径 0.5，敏感性 0.4 与 0.75） | 分位 |', '| F | 已核对本地问题二双轴分位（基准 0.6，对照 0.4、0.5、0.75） | 分位 |')
    change('| 成本分位 | 效益得分 | 类别 | 运行含义 |', '| 消费额相对成本阈值 | 效益相对效益阈值 | 类别 | 运行含义 |')
    for before, after in [('低于 F | 高于中位', '低于阈值 | 大于等于阈值'), ('高于 F | 高于中位', '大于等于阈值 | 大于等于阈值'), ('低于 F | 低于中位', '低于阈值 | 低于阈值'), ('高于 F | 低于中位', '大于等于阈值 | 低于阈值')]:
        change(before, after)
    section('### 7.2 效益得分的熵权合成', '### 7.3', '''本轮核对的实际脚本使用以下单位成本交互效率，未执行原稿所述的四指标熵权合成：

```
depth(u,k) = 浏览量(u,k) / 点击量(u,k)
e(u,k) = 点击量(u,k) × (1 − 跳出率(u,k)) × ln(1 + depth(u,k)) / 消费额(u,k)
```

点击量或消费额为零时沿用原脚本的安全除处理，跳出率与浏览深度按既有输入清洗和取值约束计算。该量仅是单位消费对应的交互效益代理，不是词级注册率，也不提供因果效果证明。平均访问时长不进入这份脚本的效益公式。原稿另一套自检模型的熵权记录保留在核对报告中，其源码和逐词结果尚未取得。''')
    paper = paper.replace('### 7.2 效益得分的熵权合成', '### 7.2 已核对脚本的效益定义', 1)
    section('### 7.3 阈值口径与判定单位', '### 7.4', f'''先排除零消费且零点击的 890 条无效词。其余 {audit['valid_rows']:,} 条构成分位样本，两轴基准均取 p60：成本阈值 {audit['cost_cut']:.3f} 元，效益阈值 {audit['benefit_cut']:.12f}。消费额大于等于成本阈值归高成本，效益大于等于效益阈值归高效益；等号边界按原代码处理。

判定单位为“方案、推广单元、关键词”组合，同一词在不同单元独立判定。p40、p50、p75 对照同时移动两轴阈值，不能称为只调整成本门槛。另在 11.3 节固定效益 p60，仅改变成本分位，以区分单轴方向与双轴联动。''')
    section('### 7.4 求解步骤', '### 7.5', '读取附件表3并复用既有清洗函数，识别双零无效词，按 7.2 节计算单位成本交互效率，在非无效词总体上计算两轴分位后调用原 classify 分类。逐词结果与现有分类 CSV 按关联键比较，再调用原 build_result2 按单元汇总，与 result2 的每类关键词成员集合比较。全部 2,227 条类别及 12 个单元的分类成员一致。最后按相同方法计算双轴分位对照，并单独检验仅改变成本阈值时的集合包含关系。上述为本轮本地核对，不替代远端回传的运行版本确认。')
    t9 = '| 类别 | 词数 | 消费额（元） | 消费占比（%） |\n|---|---|---|---|\n'
    for row in audit['baseline']:
        t9 += f"| {row['类别']} | {row['词数']} | {row['消费额']:,.2f} | {row['消费占比'] * 100:.3f} |\n"
    section('### 7.5', '## 八、', f'''分类计数与原稿回传还原数一致，新增消费额与占比由附件表3和本轮分类逐词汇总，性质为本地复算 E 级，不是用户新增回传。原稿采用另一效益口径的 T9 已移入核对报告留存，不能与本表混用。

{t9}
表 T9 已核对本地 p60 口径的类别与消费结构。来源：附件表3、原分类函数及本轮 verification.json；证据等级 E（本地复算，未经用户新增回传确认）。

本表的词级消费分母为 {audit['sheet3_spend']:,.2f} 元；原稿采用的日级表1合计为 {audit['sheet1_spend']:,.2f} 元，两者相差 {audit['sheet3_spend'] - audit['sheet1_spend']:.2f} 元。此处不强行改平分母，差额需在最终口径对账中保留。重点词消费占比为 83.099%，这说明花费分布，不能据此声称该类词贡献了同等比例的注册或增量转化。''')
    paper = paper.replace('### 7.5\n', '### 7.5 分类与消费结构的本地核对\n', 1)
    legacy = [273, 262, 529, 273, 890]
    old_selftest = [412, 257, 255, 413, 890]
    t17 = '| 类别 | 原稿回传还原数（B级） | 原稿自检记录（E级，未复算） | 本轮p60复算（E级） |\n|---|---|---|---|\n'
    for label, returned, historical, row in zip(LABELS, legacy, old_selftest, audit['baseline']):
        t17 += f"| {label} | {returned} | {historical} | {row['词数']} |\n"
    section('### 10.7 两套分类结果的口径差异', '## 十一、', f'''{t17}
表 T17 保留历史结果并列核对。本轮本地脚本与分类 CSV、result2 的逐词/逐单元成员一致；这比仅核对总数更强，但仍不能证明原远端回传的代码版本。原稿自检源码及逐词结果未取得，412/257/255/413/890 只作为原稿记录保留。

原稿将回传差异直接归因于成本阈值，并称“阈值越低，越多词落入潜力池”，该方向写反。在样本和效益阈值固定时，成本阈值上升会扩大低成本集合：黄金词、潜力词不减少，重点词、问题词不增加。11.3 节给出了实际控制对照。

两套结果还可能存在效益公式、分位样本、双轴是否同步移动、清洗规则和运行版本等差异。无效词数同为 890 只能证明该类别数量相同，不能据此证明两套实现逐词完全一致。正文以已有回传还原数为历史结果，本轮复算单列 E 级，不混算、不平均；旧自检来源及远端运行标识仍列 C04。''')
    joint = '| 双轴分位 | 成本阈值（元） | 效益阈值 | 黄金词 | 重点词 | 潜力词 | 问题词 | 无效词 |\n|---|---|---|---|---|---|---|---|\n'
    fixed = '| 成本分位（效益固定p60） | 成本阈值（元） | 黄金词 | 重点词 | 潜力词 | 问题词 | 无效词 |\n|---|---|---|---|---|---|---|\n'
    for row in audit['joint_axis_sensitivity']:
        joint += f"| {row['quantile']:.2f}{'（本地基准）' if row['quantile'] == .6 else ''} | {row['cost_cut']:.3f} | {row['benefit_cut']:.12f} | " + ' | '.join(str(row[k]) for k in LABELS) + ' |\n'
    for row in audit['cost_only_sensitivity']:
        fixed += f"| {row['cost_quantile']:.2f} | {row['cost_cut']:.3f} | " + ' | '.join(str(row[k]) for k in LABELS) + ' |\n'
    section('### 11.3 问题二的阈值灵敏度', '### 11.4', f'''本轮对已核对脚本分别执行双轴同步分位和仅移动成本阈值两类对照。基准为 p60，另列 p40、p50、p75，不使用含义不明确的“放宽/收紧”。以下全部为本地复算 E 级，不是用户新增回传。

{joint}
表 T18 同一样本、同一单位成本效益公式下的双轴分位对照。来源：原 classify 实际运行及 verification.json；E 级。原稿 T18 使用的另一套自检结果尚未复现，已保存在核对报告，不再作为本表同口径数据引用。

从 p40 到 p75，潜力词由 387 增至 734，但此时成本和效益两个门槛都在变，不能把数量变化单独归因于成本阈值，更不能由分类数量推断预算将集中到少数高效词。

{fixed}
表 T18a 固定效益阈值 {audit['benefit_cut']:.12f}、仅改变成本分位。来源：同一批已算出的效益值与明确的四象限规则；E 级本地控制对照。黄金词 148→378、潜力词 387→624，重点词 387→157、问题词 415→178；对应的集合包含关系已逐档检验。该方向结论要求样本、效益阈值和其余规则固定，不等价于原稿两实现差异的完整归因。''')
    change('`backfill_list.md`', f'`{BACKFILL}`')
    change('| C02 | 问题二各类词消费额与占比 | 回传含消费额的逐词分类明细 | 7.5 节、10.7 节 |', '| C02 | 本地金额复算的正式确认及分母差额对账 | 回传同版本逐词分类明细与金额，确认表1/表3的0.02元差额 | 7.5 节、10.7 节 |')
    change('| C04 | 两套分类结果的差异成因 | 确认回传结果所用脚本的阈值档位 | 10.7 节 |', '| C04 | 旧自检来源与远端版本对应关系 | 补旧自检源码/逐词结果、输入哈希及远端运行版本 | 摘要、7.2–7.5、10.7、11.3 节 |')
    revised_list = source_list.replace('paper_v1.0', 'paper_v1.1_P09_REVIEW')
    revised_list = revised_list.replace('完整初稿版', '口径核对修订版')
    revised_list = revised_list.replace('E 级数值真实可复算，来源于代码包 `python main.py --stage all` 的隔离运行，但未经用户本机复现。论文中每一处 E 级数值都在表注或段末标明等级，读者可据此区分实测与自检。正式提交前，E 级数值应替换为用户回传值，或至少在提交说明中声明其性质。', '本轮问题二 E 级数值来自明确输入和原分类函数的本地复算，附执行记录及输入哈希，未经用户新增回传确认。其余原稿 E 级记录仍保留原先来源说明，但本轮没有重新验证。用户已说明未找到旧自检 JSON 与对应分类脚本，C04 保持未闭环。不得仅凭原稿“自检”字样把旧结果认定为本轮已复现。')
    revised_list = revised_list.replace('生成日期：2026-11-02', f'生成日期：2026-11-02\n对应论文：`{PAPER}`\n本清单版本：`{BACKFILL}`')
    revised_list = replace_section(revised_list, '## C02', '## C03', '''## C02 本地金额复算的正式确认

本轮已逐词匹配 2,227 条类别并核对 12 个单元的分类成员，7.5 表 T9 已改用同一 p60 口径的本地复算金额（E 级）。仍需用户确认同版本逐词分类和金额的正式回传，并对账表1/表3合计的 0.02 元差额。本地复算不自动成为用户正式结果。

回填影响：7.5、10.7。''')
    revised_list = replace_section(revised_list, '## C04', '## C05', '''## C04 旧自检来源与远端版本对应关系

本地可复核脚本使用非无效词总体、单位成本交互效益、双轴 p60，与现有本地 result2 的分类成员逐项一致。原稿写作采用的熵权效益/中位数自检源码和逐词结果仍缺，不能只补一个阈值档位就宣称差异成因已闭环。

需要补充：旧自检脚本及分类明细、输入与代码哈希、原远端回传的运行版本标识。原 T18 已完整留存在核对报告；新 T18/T18a 为明确分组的本地复算 E 级结果。

回填影响：摘要、7.2–7.5、10.7、11.3。''')
    revised_list = revised_list.replace('| B04 | 问题二各类词消费额与占比 | 用自检值补齐，E 级，见 7.5 表 T9 |', '| B04 | 问题二各类词消费额与占比 | 已按本地p60重新复算，E级，见7.5表T9；正式确认留C02 |')
    revised_list = revised_list.replace('| B05 | 阈值敏感性两档 | 用自检值补齐，E 级，见 11.3 表 T18 |', '| B05 | 阈值敏感性 | 已区分双轴四档与成本单轴对照，E级，见T18/T18a；旧来源留C04 |')
    old_t9 = original[original.index('### 7.5'):original.index('## 八、')]
    old_t18 = original[original.index('### 11.3'):original.index('### 11.4')]
    report = f'''# P09 分类口径核对报告

本轮从附件表3调用原始分类函数，2227条类别及12个单元的逐类关键词成员与本地结果一致。确认的是本地文件链，不是远端运行版本。

用户本轮已确认没有找到旧自检 JSON 及对应脚本，因此该来源缺口保留，不再推断旧表差异的具体成因。

当前可复核口径为非无效词总体上的双轴p60，单位成本交互效益公式见修订稿7.2。原稿的熵权/中位数口径无法与这份结果等同。仅成本阈值上升时潜力词不减少；双轴联动不能作单轴因果解释。

修订稿：[{PAPER}]({PAPER})\n配套清单：[{BACKFILL}]({BACKFILL})\n完整输入哈希、分类与控制对照：verification.json。

新增结果性质：E级本地复算。旧自检源码和逐词结果、远端版本对应关系、用户正式确认仍未闭环。本轮未验证问题一、三、四的数值正确性。

## 原7.5记录（保留追溯，不作为新稿同口径结果）

{old_t9}
## 原11.3记录（保留追溯，不声称已复现）

{old_t18}
## 可重跑流程

先执行 scripts/verify/p09_paper_consistency.py，再执行 scripts/verify/p09_paper_revision.py。两者只读原文件、输出本地核对和单独命名修订稿，不调用模型或远端接口。实际分类函数从原源文件AST加载，不复制业务实现；不加载问题二未使用的SciPy统计模块或输出写入入口。
'''
    (OUT / PAPER).write_text(paper, encoding='utf-8')
    (OUT / BACKFILL).write_text(revised_list, encoding='utf-8')
    (OUT / 'P09分类口径核对报告.md').write_text(report, encoding='utf-8')
    (OUT / 'paper-revision.diff').write_text(''.join(difflib.unified_diff(original.splitlines(True), paper.splitlines(True), fromfile='paper_v1.0', tofile=PAPER)), encoding='utf-8')
    assert '这与成本阈值档位直接相关' not in paper and '该方向写反' in paper
    assert '`backfill_list.md`' not in paper
    assert BACKFILL in paper and PAPER in revised_list
    assert paper[paper.index('## 六、'):paper.index('## 七、')] == original[original.index('## 六、'):original.index('## 七、')]
    assert paper[paper.index('## 八、'):paper.index('### 10.7')] == original[original.index('## 八、'):original.index('### 10.7')]
    assert paper[paper.index('### 11.4'):paper.index('## 附录 C')] == original[original.index('### 11.4'):original.index('## 附录 C')]
    for record in audit['inputs']:
        assert hashlib.sha256(Path(record['path']).read_bytes()).hexdigest() == record['sha256'], record['path']
    result = {'sourceInputsUnchanged': True, 'unrelatedSectionsUnchanged': True,
              'paperChecklistLinksValid': True, 'oldSelftestSourceVerified': False,
              'remoteRevisionVerified': False, 'replacements': edits,
              'outputs': [{'name': name, 'sha256': hashlib.sha256((OUT / name).read_bytes()).hexdigest()}
                          for name in [PAPER, BACKFILL, 'P09分类口径核对报告.md']]}
    (OUT / 'revision-validation.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))


def replace_section(text, start, end, body):
    return text[:text.index(start)] + body.strip() + '\n\n' + text[text.index(end):]


if __name__ == '__main__':
    main()
