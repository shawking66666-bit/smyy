"""Render source-bound evidence charts with the offline deck's shared controls."""
from html import escape
from math import ceil, floor, isfinite, log10


COLORS = ("#087d77", "#2458cb", "#7891ad", "#bd4051")


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("证据图缺少文字标签或来源")
    return escape(value, quote=True)


def number(value):
    if type(value) not in (int, float) or not 0 <= value <= 1e12 or not isfinite(value):
        raise ValueError("证据图数据须为 0 到 1e12 之间的有限数")
    return value


def rows(value, maximum):
    if not isinstance(value, list) or not 1 <= len(value) <= maximum or not all(isinstance(row, dict) for row in value):
        raise ValueError(f"证据图数据须为 1–{maximum} 条记录")
    return value


def reading(value):
    return f"{value:,.4f}".rstrip("0").rstrip(".")


def bars(data):
    groups = rows(data.get("groups"), 8)
    prepared = []
    for group in groups:
        points = [(text(row.get("label")), number(row.get("value")),
                   number(row["limit"]) if "limit" in row else None, text(row.get("detail") or row.get("label")))
                  for row in rows(group.get("rows"), 24)]
        prepared.append((text(group.get("label")), text(group.get("summary")), points))
    top = max((max(value, limit or 0) for _, _, points in prepared for _, value, limit, _ in points), default=0) or 1
    panels = []
    for index, (_, _, points) in enumerate(prepared):
        height = 48 + 30 * len(points)
        marks = []
        for i, (label, value, limit, detail) in enumerate(points):
            y = 20 + i * 30
            color = "#bd4051" if limit is not None and value > limit else "#2458cb"
            marks.append(f'<g data-viz-detail="{detail}"><title>{detail}</title><text x="4" y="{y+12}">{label}</text>'
                         f'<rect x="150" y="{y}" width="{350*value/top:.2f}" height="16" rx="3" fill="{color}"/>'
                         f'<text x="510" y="{y+12}">{reading(value)}</text>')
            if limit is not None:
                x = 150 + 350 * limit / top
                marks.append(f'<path d="M{x:.2f} {y-4} v24" stroke="#142748" stroke-width="2"/>')
            marks.append("</g>")
        panels.append(f'<div data-viz-panel="{index}"{" hidden" if index else ""}>'
                      f'<svg viewBox="0 0 620 {height}" role="img" aria-label="同尺度数值比较"><g font-size="15" fill="#344b70">'
                      f'{"".join(marks)}<text x="150" y="{height-6}">0</text>'
                      f'<text x="500" y="{height-6}" text-anchor="end">{reading(top)} {text(data.get("unit"))}</text>'
                      '</g></svg></div>')
    if len({tuple((value, limit) for _, value, limit, _ in points) for _, _, points in prepared}) < 2:
        raise ValueError("对照图至少需要两组有数值或阈值变化的状态")
    return "".join(panels), [(str(i), label, summary) for i, (label, summary, _) in enumerate(prepared)]


def scatter(data):
    groups = rows(data.get("groups"), 8)
    points = [(number(p.get("x")), number(p.get("y")), p.get("group"), text(p.get("detail") or p.get("label")))
              for p in rows(data.get("points"), 3000)]
    if any(type(g) is not int or not 0 <= g < len(groups) for _, _, g, _ in points) or len({g for _, _, g, _ in points}) < 2:
        raise ValueError("散点至少绑定两个有观测的类别")
    x_top = max(p[0] for p in points)
    y_top = max(p[1] for p in points)
    knee = number(data.get("y_knee", 1))
    if not knee:
        raise ValueError("纵轴尺度参数须为正数")
    x = lambda value: 69 + 495 * log10(1 + value) / (log10(1 + x_top) or 1)
    y = lambda value: 309 - 281 * log10(1 + value / knee) / (log10(1 + y_top / knee) or 1)
    grid = ['<path d="M69 28 V309 H564" stroke="#8195b3" fill="none"/>']
    for value in [0] + [10**i for i in range(1, 13) if 10**i <= x_top]:
        grid.append(f'<path d="M{x(value):.2f} 28 V309" stroke="#e1e9f7"/><text x="{x(value):.2f}" y="329" text-anchor="middle">{value:g}</text>')
    if y_top:
        for i in range(max(-6, floor(log10(knee))), min(12, ceil(log10(y_top))) + 1):
            value = 10**i
            if value <= y_top:
                grid.append(f'<path d="M69 {y(value):.2f} H564" stroke="#e1e9f7"/><text x="63" y="{y(value)+5:.2f}" text-anchor="end">{value:g}</text>')
    if "x_cut" in data and "y_cut" in data:
        grid.append(f'<path d="M{x(number(data["x_cut"])):.2f} 28 V309 M69 {y(number(data["y_cut"])):.2f} H564" '
                    'stroke="#273e66" stroke-dasharray="5 4"/>')
    dots = "".join(f'<circle cx="{x(a):.2f}" cy="{y(b):.2f}" r="3.1" fill="{COLORS[g % len(COLORS)]}" '
                   f'opacity=".66" data-viz-group="{g}" data-viz-detail="{detail}"><title>{detail}</title></circle>'
                   for a, b, g, detail in points)
    svg = ('<svg viewBox="0 0 603 374" role="img" aria-label="按数据绘制的散点分布">'
           f'<g font-size="13" fill="#425778">{"".join(grid)}{dots}<text x="69" y="18">{text(data.get("y_label"))}</text>'
           f'<text x="564" y="356" text-anchor="end">{text(data.get("x_label"))}</text></g></svg>')
    options = [("all", "全部", text(data.get("summary")))]
    options += [(str(i), text(g.get("label")), text(g.get("summary"))) for i, g in enumerate(groups)]
    return svg, options


def intervals(data):
    layers = rows(data.get("layers"), 4)
    names = [text(layer.get("label")) for layer in layers]
    colors = (COLORS[0], COLORS[1], COLORS[3], COLORS[2])
    prepared = []
    for group in rows(data.get("groups"), 8):
        rectangles = []
        for row in rows(group.get("rows"), 40):
            x0, x1, y0, y1 = (number(row.get(key)) for key in ("x0", "x1", "y0", "y1"))
            layer = row.get("layer")
            if x0 >= x1 or y0 >= y1 or type(layer) is not int or not 0 <= layer < len(names):
                raise ValueError("区间图须有非空区间与有效图层")
            rectangles.append((x0, x1, y0, y1, layer, text(row.get("detail"))))
        prepared.append((text(group.get("label")), text(group.get("summary")), rectangles))
    all_rectangles = [rect for _, _, rectangles in prepared for rect in rectangles]
    if len({frozenset(rect[:4] for rect in rectangles) for _, _, rectangles in prepared}) < 2:
        raise ValueError("区间图至少需要两组实际改变占用范围的状态")
    x_min, x_max = min(r[0] for r in all_rectangles), max(r[1] for r in all_rectangles)
    y_min, y_max = min(r[2] for r in all_rectangles), max(r[3] for r in all_rectangles)
    x = lambda v: 64 + 505 * (v - x_min) / (x_max - x_min)
    y = lambda v: 238 - 199 * (v - y_min) / (y_max - y_min)
    panels = []
    for index, (_, _, rectangles) in enumerate(prepared):
        marks = "".join(
            f'<rect x="{x(a):.2f}" y="{y(d):.2f}" width="{x(b)-x(a):.2f}" height="{y(c)-y(d):.2f}" '
            f'fill="{colors[layer]}" fill-opacity=".53" stroke="{colors[layer]}" data-viz-detail="{detail}">'
            f'<title>{detail}</title></rect>' for a, b, c, d, layer, detail in rectangles
        )
        legend = "".join(f'<tspan fill="{colors[i]}">{name}　</tspan>' for i, name in enumerate(names))
        panels.append(f'<div data-viz-panel="{index}"{" hidden" if index else ""}>'
                      '<svg viewBox="0 0 605 292" role="img" aria-label="二维区间占用对照">'
                      f'<g font-size="14" fill="#344b70"><text x="64" y="16">{text(data.get("y_label"))}</text>'
                      f'<path d="M64 39 V238 H569" stroke="#8195b3" fill="none"/>{marks}'
                      f'<text x="56" y="44" text-anchor="end">{reading(y_max)}</text>'
                      f'<text x="56" y="239" text-anchor="end">{reading(y_min)}</text>'
                      f'<text x="64" y="256">{reading(x_min)}</text><text x="569" y="256" text-anchor="end">{reading(x_max)}</text>'
                      f'<text x="569" y="281" text-anchor="end">{text(data.get("x_label"))}</text>'
                      f'<text x="64" y="281">{legend}</text></g></svg></div>')
    return "".join(panels), [(str(i), label, summary) for i, (label, summary, _) in enumerate(prepared)]


def resolve_evidence_chart(block, facts):
    ref = block.get("dataset")
    if not isinstance(ref, str) or not isinstance(facts.get("_evidence", {}).get(ref), dict):
        raise ValueError(f"找不到证据图数据集：{ref}")
    data = facts["_evidence"][ref]
    kind = data.get("kind")
    if kind == "bars":
        visual, options = bars(data)
    elif kind == "scatter":
        visual, options = scatter(data)
    elif kind == "intervals":
        visual, options = intervals(data)
    else:
        raise ValueError("证据图类型须为 bars、scatter 或 intervals")
    notes = "".join(f'<h3>{text(note.get("heading"))}</h3><p>{text(note.get("text"))}</p>'
                    for note in rows(block.get("notes"), 5))
    controls = "".join(f'<button type="button" data-viz-filter="{key}" data-viz-summary="{summary}" '
                       f'aria-pressed="{str(i == 0).lower()}">{label}</button>'
                       for i, (key, label, summary) in enumerate(options))
    return {"type": "html", "evidence_chart": ref, "html":
            f'<section class="evidence-board"><div class="evidence-kicker">数据与推理</div><h2>{text(block.get("title"))}</h2>'
            f'<div class="evidence-tools" role="group" aria-label="比较条件">{controls}</div>'
            f'<div class="evidence-deck"><div class="evidence-plot">{visual}</div><aside>'
            f'<p class="evidence-note" data-viz-readout aria-live="polite">{options[0][2]}</p>'
            f'<div class="evidence-detail">{notes}</div></aside></div>'
            f'<div class="evidence-foot">来源：{text(data.get("source"))}</div></section>'}
