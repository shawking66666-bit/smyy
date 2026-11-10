"""The E-problem pilot scenes. Example amounts are teaching inputs."""
from html import escape


Q3 = "E 题题面第 1 页问题三；问题三分析 v1.0"
Q4 = "E 题题面第 1 页问题四；问题四分析"


def card(title, text):
    return {"type": "html", "html": f'<div class="card"><h3>{escape(title)}</h3><p>{escape(text)}</p></div>'}


def scene(title, heading, lead, source, blocks, conclusion):
    return {
        "title": title, "kicker": title, "h1": heading, "lead": lead, "source_anchor": source,
        "blocks": blocks, "takeaway": {"syllabus": source, "conclusion": conclusion},
    }


def flow(*steps):
    nodes = [{"key": str(i), "label": label, "sub": detail, "html": escape(detail)}
             for i, (label, detail) in enumerate(steps)]
    return {"type": "flow", "nodes": nodes,
            "edges": [[a["key"], b["key"]] for a, b in zip(nodes, nodes[1:])]}


def schedule(month, cap, keyword_a, keyword_b):
    budget = cap * 8
    total = sum(keyword_a) + sum(keyword_b)
    rows = []
    bars = []
    chart_floor, pixels_per_yuan = 110, 0.65
    for index, (a, b) in enumerate(zip(keyword_a, keyword_b), 1):
        daily = a + b
        day_check = f"超 {daily - cap} 元" if daily > cap else "通过"
        date = f"{month}-{index:02}"
        rows.append(
            f'<tr><td><time datetime="2025-{date}" style="white-space:nowrap">{date}</time></td><td>{a}</td><td>{b}</td>'
            f'<td>{daily}</td><td>{cap}</td><td>{day_check}</td></tr>'
        )
        x = 55 + (index - 1) * 46
        top = chart_floor - daily * pixels_per_yuan
        over = (f'<path d="M{x} {top:g} H{x+27} V{chart_floor-cap*pixels_per_yuan:g} H{x} Z" fill="#bd4051"/>'
                if daily > cap else "")
        bars.append(
            f'<g><title>{date} · 词 A {a} 元 · 词 B {b} 元 · 日上限 {cap} 元</title>'
            f'<rect x="{x}" y="{chart_floor - a * pixels_per_yuan:g}" width="27" height="{a * pixels_per_yuan:g}" fill="#2563eb"/>'
            f'<rect x="{x}" y="{top:g}" width="27" height="{b * pixels_per_yuan:g}" fill="#93c5fd"/>'
            f'{over}<text x="{x+13.5:g}" y="128" text-anchor="middle" font-size="11" fill="#334155">{index:02}</text></g>'
        )
    limit_y = chart_floor - cap * pixels_per_yuan
    grid = "".join(
        f'<path d="M44 {chart_floor-value*pixels_per_yuan:g} H416" stroke="#e0e8f5"/>'
        f'<text x="37" y="{chart_floor-value*pixels_per_yuan+4:g}" text-anchor="end">{value}</text>'
        for value in (0, 40, 80, 120)
    )
    if total < budget:
        budget_check = f"缺口 {budget - total} 元"
    elif total > budget:
        budget_check = f"超预算 {total - budget} 元"
    else:
        budget_check = "预算等式通过"
    passed = total == budget and all(a + b <= cap for a, b in zip(keyword_a, keyword_b))
    return (
        f'<section class="card schedule-example motion-enter"><h3>2025 年 {int(month)} 月 1–8 日</h3>'
        '<p class="small">教学示意 · 同一方案与单元 · 金额单位为元</p>'
        f'<p class="schedule-check"><b>{"两项检查通过" if passed else "检查未通过"}</b>'
        f' · 窗口投入 {total} / {budget} 元 · {budget_check}</p>'
        '<svg class="schedule-chart" viewBox="0 0 430 141" style="display:block;width:100%;height:auto"'
        ' role="img" aria-label="八天投入堆叠柱与每日上限">'
        f'<g fill="#334155" font-size="11"><text x="7" y="18">元</text>{grid}{"".join(bars)}'
        f'<line x1="44" x2="416" y1="{limit_y:g}" y2="{limit_y:g}"'
        ' stroke="#9f1239" stroke-width="1.5" stroke-dasharray="5 3"/></g></svg>'
        '<p class="small">深蓝为示例词 A，浅蓝为示例词 B，虚线为日上限，红色只标超额部分。</p>'
        '<table class="tb" aria-label="示例词逐日投入"><thead><tr>'
        '<th>日期</th><th>示例词 A</th><th>示例词 B</th><th>日汇总</th><th>日上限</th><th>日检查</th>'
        f'</tr></thead><tbody>{"".join(rows)}</tbody></table></section>'
    )


def question_three():
    schedule_options = [
        ("2 月 · 日超限", "02", 100, [80, 40] + [60] * 6, [40] * 8),
        ("2 月 · 预算缺口", "02", 100, [40] + [60] * 7, [40] * 8),
        ("2 月 · 通过", "02", 100, [60] * 8, [40] * 8),
        ("8 月 · 通过", "08", 80, [30] * 8, [50] * 8),
    ]
    return [
        scene(
            "问题三 · 变量", "逐日投入记录到每个关键词投放项",
            "投放项 j 由方案、推广单元和关键词共同确定。同名关键词出现在不同单元时，分别记录其投放项。",
            Q3 + " §1、§2.1、§3.2、§4.7",
            [flow(("选词 x(j)", "从本单元关联词中选择，未选项的投入为零"),
                  ("分配 m(j,t)", "按投放项与日期记录金额"),
                  ("汇总 M(p,u,t)", "把同方案、同单元的当天金额加总")),
             card("历史数据与决策输出", "历史表的日度消费为单元级。关键词年度汇总提供效率系数，关键词逐日金额由模型决定。")],
            "结果行的粒度是方案 × 推广单元 × 关键词 × 日期。单元日金额用于校验。",
        ),
        scene(
            "问题三 · 约束", "每日守上限 每个窗口对预算",
            "M-OPT-002 以选词和逐日金额为决策变量，按两个独立窗口求解。",
            Q3 + " §2.2–§2.4、§3.1",
            [flow(("只投本单元关联词", "C4 让未选词的窗口投入为零"),
                  ("逐日加总", "C2 汇总所选投放项，C3 检查单元日上限"),
                  ("逐窗加总", "C1 逐方案、单元和窗口核对历史预算")),
             card("预算口径", "主模型要求窗内投入等于同窗口历史预算。正预算且没有可用词时，按分析稿单列不可行或缺口。")],
            "某天超限时，即使整个窗口刚好花满预算，该方案也不能通过。",
        ),
        scene(
            "问题三 · 排期", "选词后把投入分到每一天",
            "切换排期，查看每个关键词的逐日投入、单元日上限和窗口预算如何同时对账。",
            Q3 + " §2.4 C1–C4、§4.2、§4.7；金额为教学示意",
            [{"type": "pills", "options": [
                {"label": label, "html": schedule(month, cap, a, b)}
                for label, month, cap, a, b in schedule_options
            ]},
             {"type": "story", "story": {
                 "title": "从选词到日汇总", "source": Q3 + " §2.1、§2.4；机制示意",
                 "nodes": [
                     {"id": "a", "label": "示例词 A", "note": "与示例词 B 属同一单元，独立登记每日投入。"},
                     {"id": "b", "label": "示例词 B", "note": "切换排期时，读取该词对应日期的投入。"},
                     {"id": "day", "label": "单元日汇总", "note": "先对当日的两个金额求和，再检查该日上限。"},
                     {"id": "window", "label": "窗口预算", "note": "对窗口内八天的单元日汇总求和。"},
                 ],
                 "beats": [
                     {"title": "选关联词", "caption": "两个示例词均来自同一推广单元。",
                      "positions": {"a": [30, 30], "b": [70, 30]}, "active": ["a", "b"], "edges": []},
                     {"title": "按日分配", "caption": "为每个词分别登记当天投入，再汇总检查日上限。",
                      "positions": {"a": [24, 25], "b": [76, 25], "day": [50, 57]},
                      "active": ["day"], "edges": [["a", "day"], ["b", "day"]]},
                     {"title": "核对窗口", "caption": "把八天日汇总相加，与当前窗口预算核对。",
                      "positions": {"a": [24, 20], "b": [76, 20], "day": [50, 48], "window": [50, 78]},
                      "active": ["window"], "edges": [["a", "day"], ["b", "day"], ["day", "window"]]},
                 ],
             }}],
            "2 月 1–8 日和 8 月 1–8 日分别检查。两个窗口的预算各自独立。",
        ),
    ]


def question_four():
    investment, threshold = 100, 95
    budgets = [110, 120, 105, 95, 100, 115, 130]
    passed = sum(investment <= budget for budget in budgets)
    coverage = 100 * passed / len(budgets)
    sources = flow(("同窗日度观测", "2025 年同窗最多七个日观测"),
                   ("日情景", "逐日保留外生条件的组合，交给机会约束检查"),
                   ("均值区间", "对六项指标按分析稿 §2.4 分别估计"))
    sources["edges"] = [["0", "1"], ["0", "2"]]
    beats = []
    for day, budget in enumerate(budgets, 11):
        beats.append({
            "title": f"09-{day}",
            "caption": f"历史日期标签 2025-09-{day}。预算 {budget} 元为教学示意。"
                       f"整组等权检验为 {passed}/{len(budgets)}（{coverage:.1f}%），低于 {threshold}% 门槛。",
            "positions": {"plan": [26, 50], "budget": [74, 50]},
            "active": ["budget"], "edges": [["plan", "budget"]],
            "values": {"amount": investment, "limit": budget},
        })
    return [
        scene(
            "问题四 · 不确定量", "从外生情景推到投放效果",
            "2026 年 9 月 11–17 日沿用 2025 年的方案、推广单元与关键词集合。",
            Q4 + " §1、§3.2–§3.4",
            [flow(("外生情景输入", "竞价、展现量"),
                  ("投放决策", "按日期和单元内关键词分配投入"),
                  ("内生效果", "展现位、点击量、浏览量、注册量")),
             card("注册量的角色", "模型以情景期望注册量为目标。分析稿按浏览量份额分摊关键词注册量，属于建模假设。")],
            "外生情景和投放决策共同影响四项内生效果。",
        ),
        scene(
            "问题四 · 来源与区间", "日情景和均值区间回答不同问题",
            "2025 年 9 月 11–17 日的同窗日度观测为 2026 年建模提供基准。沿用该水平是分析稿的假设。",
            Q4 + " §2.1–§2.4、§4.1、§4.3",
            [sources,
             card("区间端点待计算", "样本适用时采用 t 区间，样本不足按分析稿口径降级并披露限制。日情景保留日期，区间端点属于估计结果。")],
            "六项指标的均值区间与预算约束的情景覆盖比例分别报告。",
        ),
        scene(
            "问题四 · 机会约束", "固定投入 切换情景预算",
            "机会约束检查单元投入不超过情景预算的概率是否达到 95%。"
            "点击日期后，投入条保持在 100 元，预算线、超额区与反馈同步变化。",
            Q4 + " §2.2、§3.3、§3.4 C1–C2；金额为教学示意",
            [{"type": "story", "story": {
                "title": "同一单元投入在各日情景中的表现",
                "source": Q4 + " §3.4 C2；金额为教学示意，各情景等权",
                "comparison": {"amount_label": "固定投入", "limit_label": "情景预算", "unit": "元", "scale_max": 140},
                "nodes": [
                    {"id": "plan", "label": "固定投入", "note": "投入金额跨情景保持一致。"},
                    {"id": "budget", "label": "情景预算", "note": "黑线是本情景预算，红色区段是超过预算的金额。"},
                ],
                "beats": beats,
            }},
             card("覆盖比例如何判断", "七个等权情景要全部通过才达到 95% 门槛。示例投入 100 元通过六个情景。"
                  "在相同示意预算下，投入 95 元可通过七个情景。实际情景权重、降级口径和结果以求解阶段为准。")],
            "投入等于预算时通过该情景。总投入硬上限仍需单独核对。",
        ),
    ]


def pilot_parts():
    return [{"name": "问题三分析", "scenes": question_three()}, {"name": "问题四分析", "scenes": question_four()}]
