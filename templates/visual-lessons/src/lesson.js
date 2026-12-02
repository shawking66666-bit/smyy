(() => {
  "use strict";

  const config = JSON.parse(document.getElementById("lesson-data").textContent);
  const sectionKey = document.body.dataset.section;
  const section = config[sectionKey];
  const scenes = section.scenes;
  const state = {
    index: 0,
    objectId: config.global.objects[0].id,
    questionId: config.global.questions[0].id,
    group: config.samples[1].group,
    traceStep: "batch",
    dups: false,
    processStep: 1,
    focusGroup: 2,
    judgment: null,
    reduced: false,
    spanCase: 0,
    pairIndex: 0,
    orderFocus: config.problem2 ? config.problem2.order_change.default_order : null,
    batchFocus2: 3,
    judgment2: null,
    p3Worker: config.problem3 ? config.problem3.workers[0].worker : 1,
    marginalStep: 1,
    lptStep: 1,
    batchFocus3: config.problem3 ? config.problem3.batch : null,
    reviewCase: 0,
    reviewStep: 0,
    chainFocus: config.problem4 ? config.problem4.chain[0].id : null,
    assumeFocus: config.problem4 ? config.problem4.assumptions[0].id : null,
    judgments4: {},
  };
  const $ = (selector) => document.querySelector(selector);
  const stage = $("#stage");
  const sourcePanel = $("#sourcePanel");

  function safe(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  // 幕内操作的反馈必须保持在舞台可视区内；不在则滚到最近可见位置。
  function ensureVisible(el) {
    if (!el) return;
    const box = stage.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const outside = rect.top < box.top || rect.bottom > box.bottom || rect.left < box.left || rect.right > box.right;
    if (outside) el.scrollIntoView({behavior: state.reduced ? "auto" : "smooth", block: "nearest", inline: "nearest"});
  }

  function heading(scene, number) {
    const eyebrow = section.eyebrow || (sectionKey === "global" ? "整题地图" : "问题一 · 分批");
    return `<header class="scene-heading"><span class="eyebrow">${safe(eyebrow)} · ${String(number + 1).padStart(2, "0")}</span>` +
      `<h1>${safe(scene.title)}</h1><p class="question">${safe(scene.question)}</p></header>`;
  }

  function sourceLine(scene) {
    const names = scene.sources.map((id) => config.source_refs[id]?.file).filter(Boolean);
    return `<div class="source-line">本幕使用：${safe(names.join(" · "))}。点击右上角“查看依据”核对字段和口径。</div>`;
  }

  function systemScene(scene, index) {
    const selected = config.global.objects.find((item) => item.id === state.objectId) || config.global.objects[0];
    const objects = config.global.objects.map((item, index) =>
      `<button class="object-button" type="button" data-object="${safe(item.id)}" aria-pressed="${item.id === selected.id}">` +
      `<span class="object-index">0${index + 1}</span><span class="object-label">${safe(item.label)}</span>` +
      `<span class="object-value"><strong>${safe(config.facts[item.fact])}</strong> ${safe(item.unit)}</span></button>`
    ).join("");
    return `${heading(scene, index)}<div class="lesson-panel system-panel"><span class="panel-label">一笔订单的处理路径</span>` +
      `<div class="system-flow">${objects}</div><div class="object-detail" id="objectDetail"><div><span class="panel-label">当前对象</span><h2>${safe(selected.label)}</h2></div><p>${safe(selected.detail)}</p></div>` +
      `<div class="fact-strip"><span class="fact-pill">${safe(config.facts.detail_rows)} 行原始明细</span><span class="fact-pill">每批至多 ${safe(config.facts.capacity)} 种货品</span><span class="fact-pill">${safe(config.facts.workers)} 名分拣工</span></div></div>` +
      `<p class="constraint-note">${safe(config.global.lead)}</p>${sourceLine(scene)}`;
  }

  function roadmapScene(scene, index) {
    const current = config.global.questions.find((item) => item.id === state.questionId) || config.global.questions[0];
    const buttons = config.global.questions.map((item, index) =>
      `<button class="roadmap-step" type="button" data-question="${safe(item.id)}" aria-pressed="${item.id === current.id}">` +
      `<span class="step-number">0${index + 1} / ${safe(item.file)}</span><strong>${safe(item.label)}</strong><span>${safe(item.action)}</span></button>`
    ).join("");
    return `${heading(scene, index)}<div class="lesson-panel roadmap">${buttons}` +
      `<div class="question-detail" id="questionDetail"><div><span class="panel-label">选中的问题</span><h2>${safe(current.label)}</h2></div>` +
      `<p>${safe(current.action)}</p><span class="output">交付：${safe(current.output)}</span></div></div>` +
      `<p class="constraint-note">前一步的结果为下一步提供输入；此图表达本题的实际依赖，不能套到所有题目。</p>${sourceLine(scene)}`;
  }

  const TRACE_STEPS = {
    batch: (trace) => ({
      title: `分批：${trace.order} 在第 ${trace.batch.group} 批`,
      body: `在 result1.csv 按 OrderNo 找到 ${trace.order}，读到 GroupNo=${trace.batch.group}；该批共 ${trace.batch.order_count} 笔订单。接下来分批与摆放都只在这一批内进行。`,
      evidence: `result1.csv · OrderNo=${trace.order} / GroupNo=${trace.batch.group}`,
      visual: `<div class="trace-flow"><span class="trace-chip">${safe(config.facts.orders)} 笔订单各归一批</span><span class="trace-arrow">→</span><span class="trace-chip on">第 ${trace.batch.group} 批 · ${trace.batch.order_count} 笔</span><span class="trace-arrow">→</span><span class="trace-chip">${safe(trace.order)}</span></div>`,
    }),
    place: (trace) => ({
      title: `摆放：${trace.order_kinds} 种货品 → 货架 ${trace.span.min_shelf}–${trace.span.max_shelf}`,
      body: `在 result2.csv 按 GroupNo=${trace.batch.group} 关联该订单 ${trace.order_kinds} 种货品的货架号：最左 ${trace.span.min_shelf}、最右 ${trace.span.max_shelf}，拣选距离 = ${trace.span.max_shelf} − ${trace.span.min_shelf} = ${trace.span.distance}。距离由区间端点决定，与货品件数无关。`,
      evidence: `result2.csv · GroupNo=${trace.batch.group} / ShelfNo min=${trace.span.min_shelf}, max=${trace.span.max_shelf}`,
      visual: `<div class="trace-axis"><div class="trace-track"><span class="trace-pin" style="left:${(trace.span.min_shelf / trace.span.max_shelf * 100).toFixed(2)}%">${trace.span.min_shelf}</span><span class="trace-span" style="left:${(trace.span.min_shelf / trace.span.max_shelf * 100).toFixed(2)}%;width:${((trace.span.max_shelf - trace.span.min_shelf) / trace.span.max_shelf * 100).toFixed(2)}%"><b>拣选距离 ${trace.span.distance}</b></span><span class="trace-pin" style="left:100%">${trace.span.max_shelf}</span></div><div class="trace-axis-label">货架 1 → 货架 ${trace.span.max_shelf}（本批全部货架号范围）</div></div>`,
    }),
    assign: (trace) => {
      const max = Math.max(...trace.workers.map((item) => item.distance));
      const bars = trace.workers.map((item) => {
        const width = (item.distance / max * 100).toFixed(2);
        const mark = (item.distance === max ? " top" : "") + (item.worker === trace.assign.worker ? " me" : "");
        return `<div class="trace-worker"><span class="trace-who">工人 ${item.worker}${item.worker === trace.assign.worker ? " · 含本单" : ""}</span>` +
          `<div class="trace-bar-track"><span class="trace-bar${mark}" style="width:${width}%"></span></div>` +
          `<span class="trace-dist">${item.distance}<small>（${item.orders} 单）</small></span></div>`;
      }).join("");
      return {
        title: `指派：第 ${trace.batch.group} 批 → 工人 ${trace.assign.worker} 的第 ${trace.assign.task} 单`,
        body: `在 result3.csv 查到 ${trace.order} 的 WorkerNo=${trace.assign.worker}、TaskNo=${trace.assign.task}。五人并行作业，第 ${trace.batch.group} 批完工距离取最大工人路径 ${trace.batch_makespan}，它是这一批的瓶颈。`,
        evidence: `result3.csv · OrderNo=${trace.order} / WorkerNo=${trace.assign.worker} / TaskNo=${trace.assign.task}；assignment_summary.csv · GroupNo=${trace.batch.group} / Makespan=${trace.batch_makespan}`,
        visual: `<div class="trace-workers">${bars}</div>`,
      };
    },
  };

  function traceScene(scene, index) {
    const trace = config.global.trace;
    const stepId = traceStepId(state.traceStep);
    const step = TRACE_STEPS[stepId](trace);
    const buttons = ["batch", "place", "assign"].map((id, number) =>
      `<button type="button" class="trace-step" data-trace="${id}" aria-pressed="${id === stepId}">` +
      `<span class="trace-step-no">${["①", "②", "③"][number]}</span>${["分批", "摆放", "指派"][number]}</button>`
    ).join("");
    return `${heading(scene, index)}<div class="trace-controls"><span class="control-label">同一订单的三步安排</span>${buttons}</div>` +
      `<div class="lesson-panel trace-panel"><span class="panel-label">追踪 ${safe(trace.order)}</span>` +
      `<h2 class="trace-title" id="traceTitle">${safe(step.title)}</h2>` +
      `<p class="trace-body" id="traceBody">${safe(step.body)}</p>` +
      `<div class="trace-visual" id="traceVisual">${step.visual}</div>` +
      `<div class="trace-evidence" id="traceEvidence">证据：${safe(step.evidence)}</div>` +
      `<p class="trace-note">${safe(trace.replay_note)}${safe(trace.boundary_note)}</p></div>${sourceLine(scene)}`;
  }

  function traceStepId(value) {
    return ["batch", "place", "assign"].includes(value) ? value : "batch";
  }

  function unionRuleScene(scene, index) {
    const rule = config.problem1.union_rule;
    const dup = state.dups;
    const sharedSet = new Set(rule.shared);
    const card = (order, kinds, side) => {
      const chips = Array.from({length: kinds}, (_, i) => `<span class="kind-chip${dup && i < rule.shared.length ? " dup" : ""}"></span>`).join("");
      return `<div class="union-card ${side}"><span class="panel-label">订单 ${safe(order)}</span><strong>${kinds} 种货品</strong><div class="kind-strip">${chips}</div><span class="union-card-note">${dup && side === "a" ? `其中 ${safe(rule.shared.join("、"))} 也出现在另一单` : dup && side === "b" ? `其中 ${safe(rule.shared.join("、"))} 也出现在另一单` : "货品按附件 1 逐行去重统计"}</span></div>`;
    };
    return `${heading(scene, index)}<div class="union-controls"><span class="control-label">第 ${rule.batch} 批的两笔真实订单（贪心放入顺序）</span>` +
      `<button type="button" class="choice" data-dup="toggle" aria-pressed="${dup}">${dup ? "隐藏重复货品" : "显示重复货品"}</button></div>` +
      `<div class="lesson-panel union-stage" id="unionStage">` +
      `<div class="union-row">${card(rule.order_a, rule.kinds_a, "a")}` +
      `<div class="union-middle"><span class="big-op">＋</span>${dup ? `<span class="dup-band">重复 ${rule.shared.length} 种<br><code>${safe(rule.shared.join(" "))}</code></span>` : `<span class="dup-band off">两单之间有重复货品</span>`}</div>` +
      `${card(rule.order_b, rule.kinds_b, "b")}</div>` +
      `<div class="union-eq" id="unionEquation"><strong>${rule.kinds_a} ＋ ${rule.kinds_b} − ${rule.shared.length} ＝ <span class="union-total">${rule.union_kinds}</span> 种</strong>` +
      `<p id="unionExplain">${dup ? `两单共出现 ${rule.kinds_a + rule.kinds_b} 次货品，其中 ${safe(rule.shared.join("、"))} 在两单里都被数了一次，减去 ${rule.shared.length} 次重复，并集为 ${rule.union_kinds} 种——只占 ${rule.union_kinds} 个货架位。` : `先看相加：${rule.kinds_a} ＋ ${rule.kinds_b} ＝ ${rule.kinds_a + rule.kinds_b} 次提及。打开“显示重复货品”，看哪几种被数了两次。`}</p></div></div>` +
      `<p class="constraint-note">${safe(rule.note)}</p>${sourceLine(scene)}`;
  }

  function processGeom(p) {
    const n = p.sequence.length;
    const W = 680; const H = 300; const padL = 46; const padR = 18; const padT = 16; const padB = 34;
    const plotW = W - padL - padR; const plotH = H - padT - padB;
    const yMax = Math.ceil((p.end_sum + 20) / 50) * 50;
    const xAt = (i) => padL + (n === 1 ? plotW / 2 : i / (n - 1) * plotW);
    const yAt = (v) => padT + (1 - v / yMax) * plotH;
    return { n, W, H, padL, padR, padT, padB, plotW, plotH, yMax, xAt, yAt };
  }

  function processPoints(values, upto, g) {
    return values.slice(0, upto).map((v, i) =>
      `${g.xAt(i).toFixed(1)},${g.yAt(v).toFixed(1)}`
    ).join(" ");
  }

  function paintSlider(step, n) {
    const slider = $("#processSlider");
    if (!slider) return;
    const pct = n <= 1 ? 100 : (step - 1) / (n - 1) * 100;
    slider.style.background = `linear-gradient(to right, var(--teal) 0%, var(--teal) ${pct.toFixed(1)}%, #dcebe8 ${pct.toFixed(1)}%, #dcebe8 100%)`;
  }

  function processExplainAt(p, step, n, sumNow, unionNow, kindsNow) {
    if (step < p.marker_full_at) return `第 ${step} 单带来 ${p.cum_union[step - 1] - (step > 1 ? p.cum_union[step - 2] : 0)} 种新货品，并集涨到 ${unionNow} 种；相加已 ${sumNow} 次。`;
    if (step === p.marker_full_at) return `第 ${p.marker_full_at} 单之后并集首次达到容量 ${config.facts.capacity}：剩下的订单不再引入新货品。`;
    if (step < n) return `该单的 ${kindsNow} 种货品全部已在批内，并集不涨（新增 0 种）；相加继续涨到 ${sumNow} 次。`;
    return `终点：${p.end_sum} 次提及 − ${p.end_duplicates} 次重复 ＝ ${p.end_union} 种，恰好 ${p.end_union <= config.facts.capacity ? "装满" : "超出"}容量 ${config.facts.capacity}。`;
  }

  function processScene(scene, index) {
    const p = config.problem1.process;
    const g = processGeom(p);
    const n = g.n;
    const step = Math.min(Math.max(state.processStep, 1), n);
    const sumPts = processPoints(p.cum_sum, n, g);
    const unionPts = processPoints(p.cum_union, n, g);
    const sumPlayed = processPoints(p.cum_sum, step, g);
    const unionPlayed = processPoints(p.cum_union, step, g);
    const ticks = [0, p.cum_union[p.marker_full_at - 1], Math.round(g.yMax / 2 / 50) * 50, g.yMax].filter((v, i, a) => a.indexOf(v) === i && v <= g.yMax);
    const grid = ticks.map((v) =>
      `<line x1="${g.padL}" y1="${g.yAt(v).toFixed(1)}" x2="${g.W - g.padR}" y2="${g.yAt(v).toFixed(1)}" class="grid-line"></line>` +
      `<text x="${g.padL - 8}" y="${(g.yAt(v) + 4).toFixed(1)}" class="axis-text" text-anchor="end">${v}</text>`
    ).join("");
    const fullX = g.xAt(p.marker_full_at - 1);
    const endX = g.xAt(p.marker_end_at - 1);
    const kindsNow = p.kinds[step - 1];
    const sumNow = p.cum_sum[step - 1];
    const unionNow = p.cum_union[step - 1];
    const dupNow = sumNow - unionNow;
    const explain = processExplainAt(p, step, n, sumNow, unionNow, kindsNow);
    return `${heading(scene, index)}<div class="lesson-panel process-panel"><div class="process-grid">` +
      `<div class="process-plot"><div class="process-legend"><span class="legend-item"><i class="swatch sum"></i>逐单种类数相加</span><span class="legend-item"><i class="swatch union"></i>去重并集</span><span class="legend-item"><i class="swatch cap"></i>容量 ${config.facts.capacity}</span></div>` +
      `<svg viewBox="0 0 ${g.W} ${g.H}" class="process-chart" role="img" aria-label="第 ${p.batch} 批 27 笔订单的累计曲线回放">${grid}` +
      `<line x1="${g.padL}" y1="${g.yAt(config.facts.capacity).toFixed(1)}" x2="${g.W - g.padR}" y2="${g.yAt(config.facts.capacity).toFixed(1)}" class="cap-line"></line>` +
      `<text x="${g.W - g.padR}" y="${(g.yAt(config.facts.capacity) - 6).toFixed(1)}" class="cap-label" text-anchor="end">容量 ${config.facts.capacity}</text>` +
      `<polyline points="${sumPts}" class="line ghost sum"></polyline><polyline points="${unionPts}" class="line ghost union"></polyline>` +
      `<polyline points="${unionPlayed}" class="line-case"></polyline>` +
      `<polyline points="${sumPlayed}" class="line sum" id="sumSolid"></polyline><polyline points="${unionPlayed}" class="line union" id="unionSolid"></polyline>` +
      `<line x1="${fullX.toFixed(1)}" y1="${g.padT}" x2="${fullX.toFixed(1)}" y2="${g.H - g.padB}" class="mark-line"></line>` +
      `<text x="${fullX.toFixed(1)}" y="${g.padT + 12}" class="mark-text" text-anchor="middle">第${p.marker_full_at}单·并集满${config.facts.capacity}</text>` +
      `<line x1="${endX.toFixed(1)}" y1="${g.padT}" x2="${endX.toFixed(1)}" y2="${g.H - g.padB}" class="mark-line end"></line>` +
      `<text x="${(endX - 6).toFixed(1)}" y="${g.padT + 12}" class="mark-text end" text-anchor="end">第${p.marker_end_at}单·终点</text>` +
      `<circle cx="${g.xAt(step - 1).toFixed(1)}" cy="${g.yAt(sumNow).toFixed(1)}" r="5" class="dot sum" id="sumDot"></circle>` +
      `<circle cx="${g.xAt(step - 1).toFixed(1)}" cy="${g.yAt(unionNow).toFixed(1)}" r="5" class="dot union" id="unionDot"></circle>` +
      `<text x="${g.padL}" y="${g.H - 8}" class="axis-text">第 1 单 → 第 ${n} 单（贪心放入顺序）</text></svg>` +
      `<p class="process-marks" role="note">横轴：第 1 → ${n} 单（贪心放入顺序）；纵轴：累计次数；虚线：容量 ${config.facts.capacity}。关键节点：第 ${p.marker_full_at} 单并集首次达到 ${config.facts.capacity}；第 ${p.marker_end_at} 单终点 ${p.end_sum} 次提及 − ${p.end_duplicates} 次重复 ＝ ${p.end_union} 种。</p></div>` +
      `<div class="process-side">` +
      `<div class="process-controls"><label class="control-label" for="processSlider">回放进度：第 <output id="stepOut">${step}</output> / ${n} 单</label>` +
      `<input type="range" id="processSlider" min="1" max="${n}" step="1" value="${step}" aria-label="回放第几单">` +
      `<button type="button" class="choice jump" data-jump="end">跳到终点</button></div>` +
      `<div class="process-readout" id="processReadout"><span class="readout-chip">当前订单 <strong id="readOrder">${safe(p.sequence[step - 1])}</strong>（<span id="readKinds">${kindsNow}</span> 种）</span>` +
      `<span class="readout-chip sum">相加累计 <strong id="readSum">${sumNow}</strong> 次提及</span>` +
      `<span class="readout-chip union">并集累计 <strong id="readUnion">${unionNow}</strong> 种</span>` +
      `<span class="readout-chip">重复 <strong id="readDup">${dupNow}</strong> 次</span></div>` +
      `<p class="process-explain" id="processExplain">${explain}</p>` +
      `<p class="trace-note">${safe(p.replay_note)}</p></div></div></div>${sourceLine(scene)}`;
  }

  function scatterScene(scene, index) {
    const points = config.problem1.scatter;
    const focus = points.find((item) => item.group === state.focusGroup) || points[0];
    const W = 680; const H = 320; const padL = 46; const padR = 18; const padT = 16; const padB = 36;
    const plotW = W - padL - padR; const plotH = H - padT - padB;
    const xMax = Math.max(...points.map((item) => item.orders)) + 1;
    const yMin = Math.min(...points.map((item) => item.union_kinds)) - 8;
    const yMax = config.facts.capacity + 6;
    const xAt = (v) => padL + (v - 1) / (xMax - 1) * plotW;
    const yAt = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * plotH;
    const stacks = new Map();
    for (const item of points) {
      const key = `${item.orders}-${item.union_kinds}`;
      stacks.set(key, (stacks.get(key) || 0) + 1);
    }
    const circles = points.map((item) => {
      const key = `${item.orders}-${item.union_kinds}`;
      const stack = stacks.get(key);
      const cls = `pt${item.union_kinds === config.facts.capacity ? " full" : " spare"}${item.group === focus.group ? " on" : ""}`;
      const tip = `第${item.group}批`;
      return `<circle cx="${xAt(item.orders).toFixed(1)}" cy="${yAt(item.union_kinds).toFixed(1)}" r="${stack > 1 ? 7 : 5.5}" class="${cls}" data-batch="${item.group}" tabindex="0" role="button" aria-label="第 ${item.group} 批：${item.orders} 单，并集 ${item.union_kinds} 种${stack > 1 ? `，该点重叠 ${stack} 批` : ""}"><title>${tip}</title></circle>`;
    }).join("");
    const sameSpot = points.filter((item) => item.orders === focus.orders && item.union_kinds === focus.union_kinds);
    const chips = points.map((item) =>
      `<button type="button" class="mini-chip${item.union_kinds === config.facts.capacity ? " full" : ""}${item.group === focus.group ? " on" : ""}" data-batch="${item.group}" aria-pressed="${item.group === focus.group}" title="第 ${item.group} 批：${item.orders} 单 / 并集 ${item.union_kinds} 种">${item.group}</button>`
    ).join("");
    const options = points.map((item) =>
      `<option value="${item.group}" ${item.group === focus.group ? "selected" : ""}>第 ${item.group} 批 · ${item.orders} 单 / 并集 ${item.union_kinds} 种</option>`
    ).join("");
    const overlapMenu = sameSpot.length > 1
      ? `<div class="overlap-menu" id="overlapMenu"><span class="control-label">图上该位置重叠 ${sameSpot.length} 批，选择具体批次：</span>` +
        sameSpot.map((item) =>
          `<button type="button" class="mini-chip${item.group === focus.group ? " on" : ""}" data-batch="${item.group}" aria-pressed="${item.group === focus.group}" title="第 ${item.group} 批：${item.orders} 单 / 并集 ${item.union_kinds} 种">${item.group}</button>`
        ).join("") + `</div>`
      : "";
    return `${heading(scene, index)}<div class="lesson-panel scatter-panel"><div class="scatter-grid">` +
      `<div class="scatter-plot"><span class="panel-label">78 批实跑分布 · 点选或回车查看</span>` +
      `<svg viewBox="0 0 ${W} ${H}" class="scatter-chart" role="img" aria-label="78 批散点图，横轴每批订单数，纵轴并集货品种类数">` +
      `<line x1="${padL}" y1="${yAt(config.facts.capacity).toFixed(1)}" x2="${W - padR}" y2="${yAt(config.facts.capacity).toFixed(1)}" class="cap-line"></line>` +
      `<text x="${W - padR}" y="${(yAt(config.facts.capacity) - 6).toFixed(1)}" class="mark-text" text-anchor="end">容量 ${config.facts.capacity}</text>` +
      `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${H - padB}" class="axis-line"></line><line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" class="axis-line"></line>` +
      `<text x="${padL - 8}" y="${(yAt(config.facts.capacity) + 4).toFixed(1)}" class="axis-text" text-anchor="end">${config.facts.capacity}</text>` +
      `<text x="${padL - 8}" y="${(yAt(yMin + 8) + 4).toFixed(1)}" class="axis-text" text-anchor="end">${yMin + 8}</text>` +
      `<text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 8}" class="axis-text" text-anchor="middle">每批订单数 →</text>` +
      `<text x="${14}" y="${(padT + plotH / 2).toFixed(1)}" class="axis-text" text-anchor="middle" transform="rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})">并集种类数 →</text>` +
      circles + `</svg>` +
      `<div class="scatter-legend"><span class="legend-item"><i class="swatch full"></i>并集恰好 200（顶满）</span><span class="legend-item"><i class="swatch spare"></i>未顶满</span></div>` +
      `<p class="scatter-caption" role="note">横轴：每批订单数；纵轴：并集货品种类数；虚线为容量 ${config.facts.capacity}，圆点落在虚线上即顶满。</p></div>` +
      `<div class="scatter-side">` +
      `<div class="batch-pick"><label class="control-label" for="batchSelect">选批入口：直接选择批号</label>` +
      `<select id="batchSelect" aria-label="选择要查看的批次">${options}</select>` +
      `<details class="batch-details"><summary>展开全部批次按钮（含重叠批）</summary><div class="mini-chips" id="batchChips">${chips}</div></details></div>` +
      `<div class="scatter-detail" id="scatterDetail"><div class="scatter-focus"><strong>第 ${focus.group} 批</strong>` +
      `<span class="readout-chip">订单 <strong>${focus.orders}</strong> 单</span><span class="readout-chip sum">相加 <strong>${focus.summed_kinds}</strong> 次</span>` +
      `<span class="readout-chip union">并集 <strong>${focus.union_kinds}</strong> 种</span><span class="readout-chip">重复 <strong>${focus.duplicate_mentions}</strong> 次</span></div>` +
      `<p id="scatterExplain">${focus.union_kinds === config.facts.capacity ? `该批 ${focus.orders} 笔订单逐单相加 ${focus.summed_kinds} 次，去重后并集恰好 ${focus.union_kinds} 种，顶满容量。` : `该批 ${focus.orders} 笔订单逐单相加 ${focus.summed_kinds} 次，去重后并集 ${focus.union_kinds} 种，未顶满容量 ${config.facts.capacity}。`}` +
      `${sameSpot.length > 1 ? `图上该位置重叠 ${sameSpot.length} 批，请用重叠批次按钮选中具体的一批。` : ""}</p>${overlapMenu}</div></div></div></div>${sourceLine(scene)}`;
  }

  function constraintScene(scene, index) {
    const sample = config.samples.find((item) => item.group === state.group) || config.samples[0];
    return `${heading(scene, index)}<div class="lesson-panel constraint-stage"><div class="constraint-side"><span class="panel-label">输入</span>` +
      `<span class="big">${safe(sample.orders)} 笔订单</span><p>一笔订单里有多种货品，不同订单也可能包含同一种货品。</p></div>` +
      `<div class="constraint-center"><div><strong>${safe(config.facts.capacity)}</strong><span>种货品 / 批<br>容量上限</span></div></div>` +
      `<div class="constraint-side"><span class="panel-label">判断</span><span class="big">并集 ≤ 上限</span><p>${safe(config.problem1.limit_note)}</p></div></div>` +
      `<p class="constraint-note">${safe(config.problem1.definition)}</p>${sourceLine(scene)}`;
  }

  function compareScene(scene, index) {
    const sample = config.samples.find((item) => item.group === state.group) || config.samples[0];
    const max = Math.max(config.facts.capacity, ...config.samples.map((item) => item.summed_kinds));
    const controls = config.samples.map((item) =>
      `<button type="button" class="choice" data-batch="${item.group}" aria-pressed="${item.group === sample.group}">第 ${item.group} 批</button>`
    ).join("");
    const sumWidth = (sample.summed_kinds / max * 100).toFixed(2);
    const unionWidth = (sample.union_kinds / max * 100).toFixed(2);
    return `${heading(scene, index)}<div class="batch-controls"><span class="control-label">选择已实跑批次</span>${controls}</div>` +
      `<div class="lesson-panel compare-panel"><div class="compare-head"><h2>第 ${sample.group} 批 · ${sample.orders} 笔订单</h2><span>同一尺度：各订单重复出现的货品，只在并集中计一次</span></div>` +
      `<div class="compare-rows"><div class="measure"><div class="measure-head"><strong>逐单种类数相加</strong><span class="number sum" id="sumValue">${sample.summed_kinds}<small>次提及</small></span></div>` +
      `<div class="bar-track"><span class="bar-fill sum" id="sumBar" style="width:${sumWidth}%"></span></div><p class="compare-caption">同一种货品在几笔订单中出现，就会被数几次。</p></div>` +
      `<div class="measure"><div class="measure-head"><strong>合批后货品并集</strong><span class="number union" id="unionValue">${sample.union_kinds}<small>种不同货品</small></span></div>` +
      `<div class="bar-track"><span class="bar-fill union" id="unionBar" style="width:${unionWidth}%"></span></div><p class="compare-caption">去重后，才与每批 ${safe(config.facts.capacity)} 种的货架容量比较。</p></div></div>` +
      `<div class="insight-band" id="batchExplanation"><strong>观察结果</strong><p>${sample.summed_kinds} 次逐单提及中有 ${sample.duplicate_mentions} 次重复；去重后为 ${sample.union_kinds} 种，${sample.union_kinds <= config.facts.capacity ? "满足" : "超过"}这一批的容量限制。</p></div></div>` +
      `${sourceLine(scene)}`;
  }

  function resultScene(scene, index) {
    const p1 = config.problem1;
    const spare = config.facts.batch_count - config.facts.full_batches;
    const fullPct = (config.facts.full_batches / config.facts.batch_count * 100).toFixed(1);
    const fullW = (config.facts.full_batches / config.facts.batch_count * 100).toFixed(2);
    const options = [
      {id: "proven", label: "已证明最少"},
      {id: "feasible", label: "只是可行解，未证明最少"},
    ];
    const chosen = options.find((item) => item.id === state.judgment);
    const reveal = state.judgment
      ? `<div class="reveal-band" id="revealBand"><strong>${state.judgment === "feasible" ? "判断正确" : "再想一想"}</strong><p>${safe(p1.reveal)}</p></div>`
      : "";
    return `${heading(scene, index)}<div class="result-grid"><div class="result-number"><span class="overline">当前实跑结果</span><div><strong id="batchCount">${safe(config.facts.batch_count)}</strong><span class="unit"> 批</span></div>` +
      `<span>${safe(config.facts.full_batches)} 批的货品并集恰好达到容量上限</span>` +
      `<div class="ratio-block"><div class="ratio-track"><span class="ratio-fill" style="width:${fullW}%"></span></div>` +
      `<div class="ratio-caption">顶满 <strong>${config.facts.full_batches}</strong> 批（${fullPct}%） · 未顶满 <strong>${spare}</strong> 批</div></div></div>` +
      `<div class="lesson-panel result-copy"><span class="panel-label">先判断，再看答案</span><h2>${safe(p1.judgment)}</h2>` +
      `<div class="judgment-controls">${options.map((item) =>
        `<button type="button" class="choice" data-judge="${item.id}" aria-pressed="${state.judgment === item.id}">${safe(item.label)}</button>`
      ).join("")}</div>${reveal}` +
      `<p>在 <strong>result1.csv</strong> 按 GroupNo 统计批数，再用 <strong>result2.csv</strong> 核对每批不同货品种类数；批次摘要见 <strong>batch_summary.csv</strong>。</p>` +
      `<div class="boundary"><strong>结论边界：</strong>${safe(p1.boundary)}</div></div></div>${sourceLine(scene)}`;
  }

  // ---- 问题二：共用货架轴几何（1..capacity 全尺度，两条轴永远同尺度可对照）
  function shelfAxisGeom(h, padB = 30) {
    const W = 680; const H = h; const padL = 46; const padR = 18; const padT = 14;
    const plotW = W - padL - padR;
    const n = config.facts.capacity;
    const xAt = (shelf) => padL + (shelf - 1) / (n - 1) * plotW;
    return { W, H, padL, padR, padT, padB, plotW, n, xAt };
  }

  function shelfAxisTicks(g, axisY) {
    const ticks = [1, Math.round(g.n / 4), Math.round(g.n / 2), Math.round(g.n * 3 / 4), g.n];
    return ticks.map((v) =>
      `<line x1="${g.xAt(v).toFixed(1)}" y1="${axisY}" x2="${g.xAt(v).toFixed(1)}" y2="${axisY + 6}" class="axis-line"></line>` +
      `<text x="${g.xAt(v).toFixed(1)}" y="${axisY + 19}" class="axis-text" text-anchor="middle">${v}</text>`
    ).join("");
  }

  function spanRuleScene(scene, index) {
    const rule = config.problem2.span_rule;
    // 桌面用宽扁图（高 90、底部两行刻度区）保证 1366×768 iframe 初始视区内可读；窄屏保持 140 高以防图更小。
    const narrow = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 650px)").matches;
    spanNarrowRendered = narrow;
    const g = shelfAxisGeom(narrow ? 140 : 90, narrow ? 30 : 40);
    const item = rule.cases[Math.min(state.spanCase, rule.cases.length - 1)] || rule.cases[0];
    const axisY = g.H - g.padB;
    const midY = axisY - (narrow ? 30 : 22);
    const ticks = shelfAxisTicks(g, axisY);
    const band = item.span === 0
      ? `<circle cx="${g.xAt(item.min_shelf).toFixed(1)}" cy="${midY}" r="7" class="span-pin"></circle>` +
        `<text x="${g.xAt(item.min_shelf).toFixed(1)}" y="${midY - 16}" class="mark-text" text-anchor="middle">同在第 ${item.min_shelf} 号架</text>`
      : `<line x1="${g.xAt(item.min_shelf).toFixed(1)}" y1="${midY}" x2="${g.xAt(item.max_shelf).toFixed(1)}" y2="${midY}" class="span-band"></line>` +
        `<circle cx="${g.xAt(item.min_shelf).toFixed(1)}" cy="${midY}" r="7" class="span-pin"></circle>` +
        `<circle cx="${g.xAt(item.max_shelf).toFixed(1)}" cy="${midY}" r="7" class="span-pin"></circle>` +
        `<text x="${g.xAt(item.min_shelf).toFixed(1)}" y="${midY - 16}" class="mark-text" text-anchor="${item.min_shelf === 1 ? "start" : "middle"}">min ${item.min_shelf}</text>` +
        `<text x="${g.xAt(item.max_shelf).toFixed(1)}" y="${midY - 16}" class="mark-text" text-anchor="${item.max_shelf === g.n ? "end" : "middle"}">max ${item.max_shelf}</text>`;
    const buttons = rule.cases.map((entry, i) =>
      `<button type="button" class="choice" data-spancase="${i}" aria-pressed="${entry.order === item.order}">${safe(entry.order)}（第 ${entry.batch} 批）</button>`
    ).join("");
    const explain = item.span === 0
      ? `单货品订单只占一个架位：max ＝ min ＝ ${item.min_shelf}，跨度 ＝ 0。货品要几件不改变距离。`
      : `该单 ${item.kinds} 种货品分布在货架两端：最左 ${item.min_shelf}、最右 ${item.max_shelf}。拣选距离只由端点货架号决定，与这单有几种货品无关——5 种也好、${item.kinds} 种也好，端点不变距离就不变：max − min ＝ ${item.max_shelf} − ${item.min_shelf} ＝ ${item.span}。`;
    return `${heading(scene, index)}<div class="lesson-panel span-panel"><div class="scene-controls"><span class="control-label">切换真实订单样例</span>${buttons}</div>` +
      `<div class="span-stage" id="spanDetail"><span class="panel-label">第 ${item.batch} 批 · 货架 1 → ${g.n}（同一尺度）</span>` +
      `<svg viewBox="0 0 ${g.W} ${g.H}" class="span-chart" role="img" aria-label="${safe(item.order)} 覆盖的货架区间">` +
      `<line x1="${g.padL}" y1="${axisY}" x2="${g.W - g.padR}" y2="${axisY}" class="axis-line"></line>${ticks}${band}` +
      `<text x="${g.padL}" y="${g.H - 4}" class="axis-text">货架号 →</text></svg>` +
      `<p class="scatter-caption" role="note">横轴：货架号 1 → ${g.n}；红点为该订单货品的最左 / 最右货架，连线即拣选区间。</p>` +
      `<div class="order-chips"><span class="readout-chip">订单 <strong>${safe(item.order)}</strong>（第 ${item.batch} 批）</span>` +
      `<span class="readout-chip">货品 <strong>${item.kinds}</strong> 种</span>` +
      `<span class="readout-chip sum">min <strong>${item.min_shelf}</strong></span>` +
      `<span class="readout-chip sum">max <strong>${item.max_shelf}</strong></span>` +
      `<span class="readout-chip union">拣选距离 <strong>${item.span}</strong></span></div>` +
      `<p class="process-explain" id="spanExplain">${explain}</p></div>` +
      `<p class="constraint-note">${safe(rule.note)} 数值由附件 1 与 result2.csv 按 GroupNo 复算。</p>${sourceLine(scene)}`;
  }

  function coexistScene(scene, index) {
    const co = config.problem2.coexist;
    const g = shelfAxisGeom(190);
    const pair = co.pairs[Math.min(state.pairIndex, co.pairs.length - 1)] || co.pairs[0];
    const axisY = g.H - g.padB;
    const y1 = 64; const y2 = 126;
    const ticks = shelfAxisTicks(g, axisY);
    const scale = g.plotW / (g.n - 1);
    const track = (a, b, y, cls) => {
      const dist = Math.abs(a - b);
      const anchor = (v) => (v === 1 ? "start" : v === g.n ? "end" : "middle");
      const lo = Math.min(a, b); const hi = Math.max(a, b);
      const loName = a <= b ? pair.item_a : pair.item_b;
      const hiName = a <= b ? pair.item_b : pair.item_a;
      let labels;
      if ((hi - lo) * scale < 120) {
        // 两枚标签太近会互相叠压：合并成一条
        const midX = ((g.xAt(lo) + g.xAt(hi)) / 2).toFixed(1);
        const mergeAnchor = lo <= 3 ? "start" : hi >= g.n - 3 ? "end" : "middle";
        labels = `<text x="${midX}" y="${y - 16}" class="mark-text ${cls}" text-anchor="${mergeAnchor}">${safe(loName)} ${lo} · ${safe(hiName)} ${hi}</text>`;
      } else {
        labels = `<text x="${g.xAt(lo).toFixed(1)}" y="${y - 14}" class="mark-text ${cls}" text-anchor="${anchor(lo)}">${safe(loName)} ${lo}</text>` +
          `<text x="${g.xAt(hi).toFixed(1)}" y="${y - 14}" class="mark-text ${cls}" text-anchor="${anchor(hi)}">${safe(hiName)} ${hi}</text>`;
      }
      return `<line x1="${g.xAt(a).toFixed(1)}" y1="${y}" x2="${g.xAt(b).toFixed(1)}" y2="${y}" class="pair-band ${cls}"></line>` +
        `<circle cx="${g.xAt(a).toFixed(1)}" cy="${y}" r="7" class="pair-pin ${cls}"></circle>` +
        `<circle cx="${g.xAt(b).toFixed(1)}" cy="${y}" r="7" class="pair-pin ${cls}"></circle>` + labels +
        `<text x="${g.W - g.padR}" y="${y + 26}" class="track-dist ${cls}" text-anchor="end">相距 ${dist}</text>`;
    };
    const baseDist = Math.abs(pair.base_a - pair.base_b);
    const optDist = Math.abs(pair.opt_a - pair.opt_b);
    const buttons = co.pairs.map((entry, i) =>
      `<button type="button" class="choice" data-pair="${i}" aria-pressed="${entry.item_a === pair.item_a && entry.item_b === pair.item_b}">${safe(entry.item_a)} × ${safe(entry.item_b)}</button>`
    ).join("");
    const note = optDist < baseDist
      ? `共现 ${pair.co_orders} 次的这一对，从相距 ${baseDist} 个架位压到 ${optDist} 个：优化把经常同单出现的货品排近了。`
      : `注意：这一对共现 ${pair.co_orders} 次，优化后反而相距 ${baseDist} → ${optDist} 个架位。单对货品的远近不是优化目标——算法压低的是全批订单跨度之和，个体对可以为此让路。`;
    return `${heading(scene, index)}<div class="lesson-panel coexist-panel"><div class="scene-controls"><span class="control-label">点选真实货品对（第 ${co.batch} 批）</span>${buttons}</div>` +
      `<div class="coexist-stage" id="coexistDetail"><span class="panel-label">两条同尺度货架轴 · 1 → ${g.n}</span>` +
      `<svg viewBox="0 0 ${g.W} ${g.H}" class="coexist-chart" role="img" aria-label="货品对 ${safe(pair.item_a)} 与 ${safe(pair.item_b)} 在基线与优化下的架位对比">` +
      `<text x="${g.padL}" y="${y1 - 26}" class="track-label">字典序基线</text>` +
      `<line x1="${g.padL}" y1="${y1 + 10}" x2="${g.W - g.padR}" y2="${y1 + 10}" class="axis-line soft"></line>${track(pair.base_a, pair.base_b, y1, "base")}` +
      `<text x="${g.padL}" y="${y2 - 26}" class="track-label teal">共现优化</text>` +
      `<line x1="${g.padL}" y1="${y2 + 10}" x2="${g.W - g.padR}" y2="${y2 + 10}" class="axis-line soft"></line>${track(pair.opt_a, pair.opt_b, y2, "opt")}` +
      `<line x1="${g.padL}" y1="${axisY}" x2="${g.W - g.padR}" y2="${axisY}" class="axis-line"></line>${ticks}</svg>` +
      `<p class="scatter-caption" role="note">两条轴尺度相同（货架 1 → ${g.n}）：上轴为字典序基线的架位，下轴为优化结果的架位；圆点是两件货品的架位，连线长度即这对货品的距离。</p>` +
      `<div class="order-chips"><span class="readout-chip">同单出现 <strong>${pair.co_orders}</strong> 次</span>` +
      `<span class="readout-chip sum">基线架位 <strong>${pair.base_a}</strong> / <strong>${pair.base_b}</strong></span>` +
      `<span class="readout-chip union">优化架位 <strong>${pair.opt_a}</strong> / <strong>${pair.opt_b}</strong></span></div>` +
      `<p class="process-explain" id="coexistExplain">${note}</p>` +
      `<p class="trace-note">${safe(co.mechanism)}</p></div>` +
      `<p class="constraint-note">${safe(co.caveat)}</p>${sourceLine(scene)}`;
  }

  function orderChangeScene(scene, index) {
    const change = config.problem2.order_change;
    const g = shelfAxisGeom(200);
    const row = change.orders.find((entry) => entry.order === state.orderFocus) || change.orders[0];
    const axisY = g.H - g.padB;
    const y1 = 70; const y2 = 134;
    const ticks = shelfAxisTicks(g, axisY);
    const scale = g.plotW / (g.n - 1);
    const band = (a, b, y, cls) => {
      const anchor = (v) => (v === 1 ? "start" : v === g.n ? "end" : "middle");
      const labels = (b - a) * scale < 30
        ? `<text x="${((g.xAt(a) + g.xAt(b)) / 2).toFixed(1)}" y="${y - 14}" class="mark-text ${cls}" text-anchor="${anchor(Math.round((a + b) / 2))}">${a}${b === a ? "" : `–${b}`}</text>`
        : `<text x="${g.xAt(a).toFixed(1)}" y="${y - 14}" class="mark-text ${cls}" text-anchor="${anchor(a)}">${a}</text>` +
          `<text x="${g.xAt(b).toFixed(1)}" y="${y - 14}" class="mark-text ${cls}" text-anchor="${anchor(b)}">${b}</text>`;
      return `<line x1="${g.xAt(a).toFixed(1)}" y1="${y}" x2="${g.xAt(b).toFixed(1)}" y2="${y}" class="pair-band ${cls}"></line>` +
        `<circle cx="${g.xAt(a).toFixed(1)}" cy="${y}" r="6.5" class="pair-pin ${cls}"></circle>` +
        `<circle cx="${g.xAt(b).toFixed(1)}" cy="${y}" r="6.5" class="pair-pin ${cls}"></circle>` + labels;
    };
    const options = change.orders.map((entry) =>
      `<option value="${safe(entry.order)}" ${entry.order === row.order ? "selected" : ""}>${safe(entry.order)} · ${entry.base_span} → ${entry.opt_span}</option>`
    ).join("");
    const verb = row.opt_span < row.base_span ? `改善 ${row.base_span - row.opt_span}` : row.opt_span === row.base_span ? "不变" : `变差 ${row.opt_span - row.base_span}`;
    const explain = row.opt_span < row.base_span
      ? `这笔订单的区间从 ${row.base_min}–${row.base_max} 收窄到 ${row.opt_min}–${row.opt_max}：跨度 ${row.base_span} → ${row.opt_span}，${verb}。`
      : row.opt_span === row.base_span
        ? `这笔订单的跨度前后都是 ${row.base_span}，没有变化。批次合计在改善，不等于每一单都在变。`
        : `注意：这笔订单的跨度 ${row.base_span} → ${row.opt_span}，反而变差。整体目标改善允许个别订单让路——这正是下一幕要检验的边界。`;
    return `${heading(scene, index)}<div class="lesson-panel change-panel"><div class="scene-controls"><label class="control-label" for="orderSelect">切换第 ${change.batch} 批真实订单（显示 基线跨度 → 优化跨度）</label>` +
      `<select id="orderSelect" aria-label="选择要查看的订单">${options}</select></div>` +
      `<div class="change-stage" id="orderDetail"><span class="panel-label">第 ${change.batch} 批 · ${safe(row.order)} 前后对齐区间（货架 1 → ${g.n}）</span>` +
      `<svg viewBox="0 0 ${g.W} ${g.H}" class="change-chart" role="img" aria-label="订单 ${safe(row.order)} 在基线与优化下的货架区间对比">` +
      `<text x="${g.padL}" y="${y1 - 30}" class="track-label">字典序基线</text>` +
      `<line x1="${g.padL}" y1="${y1 + 8}" x2="${g.W - g.padR}" y2="${y1 + 8}" class="axis-line soft"></line>${band(row.base_min, row.base_max, y1, "base")}` +
      `<text x="${g.padL}" y="${y2 - 30}" class="track-label teal">共现优化</text>` +
      `<line x1="${g.padL}" y1="${y2 + 8}" x2="${g.W - g.padR}" y2="${y2 + 8}" class="axis-line soft"></line>${band(row.opt_min, row.opt_max, y2, "opt")}` +
      `<line x1="${g.padL}" y1="${axisY}" x2="${g.W - g.padR}" y2="${axisY}" class="axis-line"></line>${ticks}</svg>` +
      `<p class="scatter-caption" role="note">两条轴上下对齐、尺度相同：连线是该订单货品覆盖的货架区间，端点数字为 min / max 货架号。</p>` +
      `<div class="order-chips"><span class="readout-chip sum">基线跨度 <strong>${row.base_span}</strong></span>` +
      `<span class="readout-chip union">优化后 <strong>${row.opt_span}</strong></span>` +
      `<span class="readout-chip">${verb}</span>` +
      `<span class="readout-chip">第 ${change.batch} 批 ${change.orders.length} 单合计 <strong>${change.batch_base_span}</strong> → <strong>${change.batch_opt_span}</strong></span></div>` +
      `<p class="process-explain" id="orderExplain">${explain}</p></div>` +
      `<p class="constraint-note">${safe(change.note)}</p>${sourceLine(scene)}`;
  }

  function batchEffectScene(scene, index) {
    const p2 = config.problem2;
    const g = shelfAxisGeom(230);
    const rows = p2.batches;
    const focus = rows.find((entry) => entry.group === state.batchFocus2) || rows[0];
    const axisY = g.H - g.padB;
    const maxImp = Math.max(...rows.map((entry) => entry.improvement));
    const yMax = Math.ceil(maxImp / 500) * 500;
    const yAt = (v) => axisY - (v / yMax) * (axisY - g.padT - 8);
    const slot = g.plotW / rows.length;
    const barW = Math.min(slot * 0.78, 10);
    const bars = rows.map((entry, i) => {
      const x = g.padL + (i + 0.5) * slot - barW / 2;
      const y = yAt(entry.improvement);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${(axisY - y).toFixed(1)}" rx="1.5" class="imp-bar${entry.group === focus.group ? " on" : ""}" data-p2batch="${entry.group}" tabindex="0" role="button" aria-label="第 ${entry.group} 批：基线 ${entry.baseline_span}，优化 ${entry.optimized_span}，减少 ${entry.improvement}"><title>第 ${entry.group} 批 · 减少 ${entry.improvement}</title></rect>`;
    }).join("");
    const gridVals = [0, Math.round(yMax / 2 / 500) * 500, yMax].filter((v, i, a) => a.indexOf(v) === i);
    const grid = gridVals.map((v) =>
      `<line x1="${g.padL}" y1="${yAt(v).toFixed(1)}" x2="${g.W - g.padR}" y2="${yAt(v).toFixed(1)}" class="grid-line"></line>` +
      `<text x="${g.padL - 8}" y="${(yAt(v) + 4).toFixed(1)}" class="axis-text" text-anchor="end">${v}</text>`
    ).join("");
    const options = rows.map((entry) =>
      `<option value="${entry.group}" ${entry.group === focus.group ? "selected" : ""}>第 ${entry.group} 批 · ${entry.baseline_span} → ${entry.optimized_span}（−${entry.improvement}）</option>`
    ).join("");
    const explain = `第 ${focus.group} 批（${focus.orders} 单）：字典序基线跨度 ${focus.baseline_span} → 优化后 ${focus.optimized_span}，减少 ${focus.improvement}。全部 ${rows.length} 批的批次总跨度均有改善。`;
    return `${heading(scene, index)}<div class="lesson-panel effect-panel"><div class="effect-headline"><div class="effect-number"><span class="overline">字典序基线</span><strong>${p2.baseline_total}</strong></div>` +
      `<span class="effect-arrow">→</span>` +
      `<div class="effect-number teal"><span class="overline">共现优化</span><strong>${p2.optimized_total}</strong></div>` +
      `<div class="effect-gain"><strong>−${p2.improvement_total}</strong><span>降幅 ${p2.improvement_pct}%（来源 placement_baseline.csv 合计行）</span></div></div>` +
      `<div class="effect-grid"><div class="effect-plot"><span class="panel-label">每批减少多少跨度（78 批柱图）</span>` +
      `<svg viewBox="0 0 ${g.W} ${g.H}" class="effect-chart" role="img" aria-label="78 批每批减少的跨度柱图">${grid}` +
      `<line x1="${g.padL}" y1="${axisY}" x2="${g.W - g.padR}" y2="${axisY}" class="axis-line"></line>${bars}` +
      `<text x="${g.padL}" y="${g.H - 8}" class="axis-text">批号 1 → ${rows.length}（批号不是时间）</text>` +
      `<text x="${14}" y="${((g.padT + axisY) / 2).toFixed(1)}" class="axis-text" text-anchor="middle" transform="rotate(-90 14 ${((g.padT + axisY) / 2).toFixed(1)})">减少的跨度 →</text></svg>` +
      `<p class="scatter-caption" role="note">横轴：批号 1 → ${rows.length}（分组编号，不是时间，不构成趋势）；纵轴：该批减少的跨度；点选柱查看该批前后数值。</p></div>` +
      `<div class="effect-side"><div class="batch-pick"><label class="control-label" for="batchSelect2">选批入口：直接选择批号</label>` +
      `<select id="batchSelect2" aria-label="选择要查看的批次">${options}</select></div>` +
      `<div class="scatter-detail" id="batchDetail"><div class="scatter-focus"><strong>第 ${focus.group} 批</strong>` +
      `<span class="readout-chip sum">基线 <strong>${focus.baseline_span}</strong></span>` +
      `<span class="readout-chip union">优化后 <strong>${focus.optimized_span}</strong></span>` +
      `<span class="readout-chip">减少 <strong>${focus.improvement}</strong></span></div>` +
      `<p id="batchExplain">${explain}</p></div>` +
      `<p class="trace-note">${safe(p2.replay_note)}</p></div></div></div>${sourceLine(scene)}`;
  }

  function boundaryScene(scene, index) {
    const p2 = config.problem2;
    const outcomes = p2.order_outcomes;
    const options = [
      {id: "all-better", label: "是，每笔订单都变短"},
      {id: "mixed", label: "不是，允许个别订单变差"},
    ];
    const seg = (count, total) => (count / total * 100).toFixed(2);
    const reveal = state.judgment2
      ? `<div class="reveal-band" id="revealBand"><strong>${state.judgment2 === "mixed" ? "判断正确" : "再想一想"}</strong><p>${safe(p2.reveal)}</p></div>`
      : "";
    const details = state.judgment2
      ? `<div class="ratio-block"><div class="ratio-track multi"><span class="ratio-seg better" style="width:${seg(outcomes.improved, outcomes.total)}%"></span><span class="ratio-seg same" style="width:${seg(outcomes.unchanged, outcomes.total)}%"></span><span class="ratio-seg worse" style="width:${seg(outcomes.worse, outcomes.total)}%"></span></div>` +
      `<div class="ratio-caption"><span class="legend-item"><i class="swatch full"></i>改善 <strong>${outcomes.improved}</strong> 单</span><span class="legend-item"><i class="swatch flat"></i>不变 <strong>${outcomes.unchanged}</strong> 单</span><span class="legend-item"><i class="swatch worse"></i>变差 <strong>${outcomes.worse}</strong> 单</span><span class="ratio-total">共 ${outcomes.total} 单逐单复算</span></div></div>` +
      `<div class="counter-band" id="counterEvidence"><strong>变差反例：${safe(p2.counterexample.order)}</strong>` +
      `<span class="readout-chip sum">基线跨度 <strong>${p2.counterexample.base_span}</strong></span>` +
      `<span class="readout-chip worse">优化后 <strong>${p2.counterexample.opt_span}</strong></span>` +
      `<span>整体目标（78 批跨度之和）改善，允许个别订单让路。</span></div>` +
      `<div class="boundary"><strong>结论边界：</strong>${safe(p2.boundary)}</div>`
      : `<div class="boundary-hint">判断后一起揭示：逐单复算的占比、变差反例与结论边界。</div>`;
    return `${heading(scene, index)}<div class="lesson-panel boundary-panel"><span class="panel-label">先判断，再看答案</span><h2 class="judge-title">${safe(p2.judgment)}</h2>` +
      `<div class="judgment-controls">${options.map((item) =>
        `<button type="button" class="choice" data-judge2="${item.id}" aria-pressed="${state.judgment2 === item.id}">${safe(item.label)}</button>`
      ).join("")}</div>${reveal}${details}` +
      `<p class="trace-note">逐单口径：按原始订单、字典序基线和 result2.csv 复算每笔订单前后的拣选距离。</p></div>${sourceLine(scene)}`;
  }

  // ---- 问题三五幕：共用工人条形（HTML 行，滑杆回放时就地更新，不整页重渲染）
  function p3Rows(values, scale, selected, prefix) {
    const maxNow = Math.max(...values);
    return values.map((value, i) =>
      `<div class="p3-row${i + 1 === selected ? " sel" : ""}" data-${prefix}row="${i + 1}">` +
      `<span class="trace-who">工人 ${i + 1}</span>` +
      `<span class="trace-bar-track"><span class="trace-bar${value === maxNow && maxNow > 0 ? " top" : ""}" data-${prefix}bar="${i + 1}" style="width:${(value / scale * 100).toFixed(2)}%"></span></span>` +
      `<span class="trace-dist" data-${prefix}dist="${i + 1}">${value}</span></div>`
    ).join("");
  }

  function paintSliderEl(slider, step, n) {
    if (!slider) return;
    const pct = n <= 1 ? 100 : (step - 1) / (n - 1) * 100;
    slider.style.background = `linear-gradient(to right, var(--teal) 0%, var(--teal) ${pct.toFixed(1)}%, #dcebe8 ${pct.toFixed(1)}%, #dcebe8 100%)`;
  }

  function workerGoalScene(scene, index) {
    const p3 = config.problem3;
    const focus = p3.workers.find((item) => item.worker === state.p3Worker) || p3.workers[0];
    const maxDist = p3.batch_makespan;
    const rows = p3.workers.map((item) => {
      const width = (item.distance / maxDist * 100).toFixed(2);
      const mark = (item.distance === maxDist ? " top" : "") + (item.worker === focus.worker ? " on" : "");
      return `<button type="button" class="p3-worker-row${item.worker === focus.worker ? " sel" : ""}" data-p3worker="${item.worker}" aria-pressed="${item.worker === focus.worker}" aria-label="工人 ${item.worker}：${item.orders} 单，实际距离 ${item.distance}">` +
        `<span class="trace-who">工人 ${item.worker}</span>` +
        `<span class="trace-bar-track"><span class="trace-bar${mark}" style="width:${width}%"></span></span>` +
        `<span class="trace-dist">${item.distance}<small>（${item.orders} 单）</small></span></button>`;
    }).join("");
    const detail = `<div class="p3-worker-detail" id="p3WorkerDetail"><strong>工人 ${focus.worker}</strong>` +
      `<span class="readout-chip">订单 <strong>${focus.orders}</strong> 单</span>` +
      `<span class="readout-chip sum">实际距离 <strong>${focus.distance}</strong></span>` +
      `<span class="p3-task-order">任务顺序：${focus.task_order.map(safe).join(" → ")}</span></div>`;
    const explain = `五人并行，最慢的人走完自己的任务单，整批才算完工——本批完工距离是最大值 <strong>${p3.batch_makespan}</strong>。五人距离总和 ${p3.batch_total} 回答的是“五人一共要走多远”，与“这一批多久完工”是两个不同的问题：完工只看最大值，总和不能替代它。`;
    return `${heading(scene, index)}<div class="lesson-panel p3-panel">` +
      `<span class="panel-label">第 ${p3.batch} 批 · ${p3.batch_orders} 单 · LPT 分配的并行任务条（点选工人查看详情）</span>` +
      `<div class="p3-worker-rows">${rows}</div>${detail}` +
      `<div class="p3-chips"><span class="readout-chip union">完工距离（五人最大）<strong>${p3.batch_makespan}</strong></span>` +
      `<span class="readout-chip sum">五人距离总和 <strong>${p3.batch_total}</strong></span>` +
      `<span class="readout-chip">条长同一尺度 0 → ${maxDist}</span></div>` +
      `<p class="process-explain" id="p3GoalExplain">${explain}</p>` +
      `<p class="trace-note">实际距离口径：从 1 号货架出发、按任务单（result3.csv 的 TaskNo）逐单覆盖订单货架区间、做完回 1 号。任务顺序取自 trace_assignment.csv。</p></div>${sourceLine(scene)}`;
  }

  function marginalExplainAt(m, step) {
    const n = m.sequence.length;
    const s = m.steps[step - 1];
    const fresh = 2 * (s.far_shelf - 1);
    let text;
    if (step === 1) {
      text = `第 1 单 ${s.order} 最远到 ${s.far_shelf} 号架：新开任何一条路线都要 2×(${s.far_shelf}−1)＝${fresh}，五人增量相同，平手取编号最小 → 工人 1。`;
    } else if (s.delta === 0) {
      text = `第 ${step} 单 ${s.order} 的区间完全落在工人 ${s.worker} 已覆盖的范围内：加给他的边际增量＝0，而给空工人新开路线要 2×(${s.far_shelf}−1)＝${fresh}。0 更小——订单又堆给工人 ${s.worker}。`;
    } else {
      text = `第 ${step} 单 ${s.order}（最远货架 ${s.far_shelf}）：加给工人 ${s.worker} 只多走 ${s.delta}，是五人中增量最小的选择；给空工人新开路线要 ${fresh}。订单交给工人 ${s.worker}。`;
    }
    if (step === n) {
      text += ` 终点：五人路线 ${m.end_dists.join(" / ")}${m.end_dists.slice(1).every((v) => v === 0) ? "——全部订单堆给工人 1，五人并行退化成一人串行，完工要等这条最长路线走完" : ""}。`;
    }
    return text;
  }

  function marginalScene(scene, index) {
    const m = config.problem3.marginal;
    const n = m.sequence.length;
    const step = Math.min(Math.max(state.marginalStep, 1), n);
    const s = m.steps[step - 1];
    const scale = m.end_makespan;
    const rows = p3Rows(s.dists, scale, s.worker, "m");
    return `${heading(scene, index)}<div class="lesson-panel p3-panel"><div class="p3-grid">` +
      `<div class="p3-plot"><span class="panel-label">第 ${m.batch} 批 · 边际增量分配回放（条长同一尺度 0 → ${scale}）</span>` +
      `<div class="p3-rows">${rows}</div>` +
      `<p class="p3-scale-note">每条是各工人当前任务单的实际路线距离（从 1 号架出发、逐单覆盖区间、回 1 号）。</p></div>` +
      `<div class="p3-side">` +
      `<div class="process-controls"><label class="control-label" for="marginalSlider">回放进度：第 <output id="margStepOut">${step}</output> / ${n} 单</label>` +
      `<input type="range" id="marginalSlider" class="replay-slider" min="1" max="${n}" step="1" value="${step}" aria-label="边际增量回放第几单">` +
      `<button type="button" class="choice jump" data-jump3="marg">跳到终点</button></div>` +
      `<div class="p3-chips"><span class="readout-chip">当前订单 <strong id="margOrder">${safe(s.order)}</strong>（最远货架 <span id="margFar">${s.far_shelf}</span>）</span>` +
      `<span class="readout-chip union">被选工人 <strong id="margWorker">${s.worker}</strong></span>` +
      `<span class="readout-chip">当前最大 <strong id="margMax">${Math.max(...s.dists)}</strong></span>` +
      `<span class="readout-chip">五人总和 <strong id="margSum">${s.dists.reduce((a, b) => a + b, 0)}</strong></span></div>` +
      `<p class="process-explain" id="margExplain">${marginalExplainAt(m, step)}</p>` +
      `<p class="trace-note">${safe(m.replay_note)}</p></div></div></div>${sourceLine(scene)}`;
  }

  function lptExplainAt(l, step) {
    const n = l.sequence.length;
    const s = l.steps[step - 1];
    let text;
    if (step === 1) {
      text = `第 1 单 ${s.order}：独立负载＝2×(${s.far_shelf}−1)＝${s.load}。五人都从 0 起步，平手取编号最小 → 工人 1。`;
    } else {
      text = `第 ${step} 单 ${s.order}：独立负载＝2×(${s.far_shelf}−1)＝${s.load}。此前累计估算负载最小的是工人 ${s.worker}，订单加入工人 ${s.worker}。`;
    }
    if (step === n) {
      text += ` 终点：五人估算负载 ${l.end_loads.join(" / ")}，最大与最小只差 ${Math.max(...l.end_loads) - Math.min(...l.end_loads)}——工作量先摊平。`;
    }
    return text;
  }

  function lptScene(scene, index) {
    const l = config.problem3.lpt;
    const n = l.sequence.length;
    const step = Math.min(Math.max(state.lptStep, 1), n);
    const s = l.steps[step - 1];
    const scale = Math.max(...l.end_loads);
    const rows = p3Rows(s.loads, scale, s.worker, "l");
    return `${heading(scene, index)}<div class="lesson-panel p3-panel"><div class="p3-grid">` +
      `<div class="p3-plot"><span class="panel-label">第 ${l.batch} 批 · 独立负载 LPT 分配回放（条长同一尺度 0 → ${scale}）</span>` +
      `<div class="p3-rows">${rows}</div>` +
      `<p class="p3-scale-note">每条是各工人当前累计的估算负载（不是实际行走距离）。</p></div>` +
      `<div class="p3-side">` +
      `<div class="process-controls"><label class="control-label" for="lptSlider">回放进度：第 <output id="lptStepOut">${step}</output> / ${n} 单</label>` +
      `<input type="range" id="lptSlider" class="replay-slider" min="1" max="${n}" step="1" value="${step}" aria-label="LPT 回放第几单">` +
      `<button type="button" class="choice jump" data-jump3="lpt">跳到终点</button></div>` +
      `<div class="p3-chips"><span class="readout-chip">当前订单 <strong id="lptOrder">${safe(s.order)}</strong>（最远货架 <span id="lptFar">${s.far_shelf}</span>）</span>` +
      `<span class="readout-chip sum">独立负载 <strong id="lptLoad">${s.load}</strong>＝2×(${s.far_shelf}−1)</span>` +
      `<span class="readout-chip union">被选工人 <strong id="lptWorker">${s.worker}</strong></span></div>` +
      `<p class="process-explain" id="lptExplain">${lptExplainAt(l, step)}</p>` +
      `<p class="trace-note">${safe(l.load_note)}</p>` +
      `<p class="trace-note">${safe(l.replay_note)}</p></div></div></div>${sourceLine(scene)}`;
  }

  function finalRoutesScene(scene, index) {
    const p3 = config.problem3;
    const f = p3.final;
    const scale = f.makespan_degenerate;
    const degRows = p3Rows(f.degenerate, scale, 0, "dg");
    const lptRows = f.lpt_after.map((value, i) => {
      const maxNow = Math.max(...f.lpt_after);
      const before = f.lpt_before[i];
      const change = before === value ? "（不变）" : `（${before} → ${value}）`;
      return `<div class="p3-row"><span class="trace-who">工人 ${i + 1}</span>` +
        `<span class="trace-bar-track"><span class="trace-bar${value === maxNow ? " top" : ""}" style="width:${(value / scale * 100).toFixed(2)}%"></span></span>` +
        `<span class="trace-dist">${value}<small>${change}</small></span></div>`;
    }).join("");
    const explain = `分配不变、顺序重排：每名工人内部用 2-opt 反复反转任务片段，把自己的路线压到局部最短（例如工人 4 从 ${f.lpt_before[3]} 压到 ${f.lpt_after[3]}）。对照退化方案：最大值 ${f.makespan_degenerate}→${f.makespan_lpt}、极差 ${f.spread_degenerate}→${f.spread_lpt}；五人距离总和 ${f.degenerate_total}→${f.lpt_total} 反而变大 ${f.lpt_total - f.degenerate_total}，但完工快得多——并行看最大值，不看总和。`;
    return `${heading(scene, index)}<div class="lesson-panel p3-panel">` +
      `<div class="effect-headline"><div class="effect-number"><span class="overline">最大完工距离</span><strong>${f.makespan_degenerate} → ${f.makespan_lpt}</strong></div>` +
      `<div class="effect-number"><span class="overline">五人极差</span><strong>${f.spread_degenerate} → ${f.spread_lpt}</strong></div>` +
      `<div class="effect-gain"><strong>总和 ${f.degenerate_total} → ${f.lpt_total}</strong><span>总和变大、完工更快：并行的瓶颈是最大值，不是总和</span></div></div>` +
      `<div class="p3-compare">` +
      `<div class="p3-compare-block"><h3>退化方案（边际增量回放终点）</h3><div class="p3-rows">${degRows}</div>` +
      `<p class="p3-scale-note">订单全部堆给工人 1：其余四人 0 单、0 距离。</p></div>` +
      `<div class="p3-compare-block"><h3>LPT ＋ 每人内部 2-opt（最终实跑）</h3><div class="p3-rows">${lptRows}</div>` +
      `<p class="p3-scale-note">条长与左块同一尺度 0 → ${scale}；括号内为 2-opt 前 → 2-opt 后。</p></div></div>` +
      `<p class="process-explain" id="finalExplain">${explain}</p>` +
      `<p class="trace-note">${safe(f.before_note)}</p></div>${sourceLine(scene)}`;
  }

  function makespanScatterScene(scene, index) {
    const p3 = config.problem3;
    const rows = p3.batches;
    const focus = rows.find((entry) => entry.group === state.batchFocus3) || rows[0];
    const W = 680; const H = 300; const padL = 46; const padR = 18; const padT = 16; const padB = 36;
    const plotW = W - padL - padR; const plotH = H - padT - padB;
    const yMax = Math.ceil(p3.global.max_degenerate / 100) * 100;
    const slot = plotW / rows.length;
    const xAt = (i) => padL + (i + 0.5) * slot;
    const yAt = (v) => padT + (1 - v / yMax) * plotH;
    const marks = rows.map((entry, i) => {
      const x = xAt(i).toFixed(1);
      const degY = yAt(entry.degenerate_makespan).toFixed(1);
      const lptY = yAt(entry.lpt_makespan).toFixed(1);
      const on = entry.group === focus.group;
      return `<rect x="${(x - 3.2)}" y="${(degY - 3.2).toFixed(1)}" width="6.4" height="6.4" class="deg-mark${on ? " on" : ""}" data-p3batch="${entry.group}" tabindex="0" role="button" aria-label="第 ${entry.group} 批：退化 ${entry.degenerate_makespan}，LPT ${entry.lpt_makespan}"><title>第 ${entry.group} 批 · 退化 ${entry.degenerate_makespan}</title></rect>` +
        `<circle cx="${x}" cy="${lptY}" r="3.4" class="lpt-mark${on ? " on" : ""}" data-p3batch="${entry.group}" tabindex="0" role="button" aria-label="第 ${entry.group} 批：退化 ${entry.degenerate_makespan}，LPT ${entry.lpt_makespan}"><title>第 ${entry.group} 批 · LPT ${entry.lpt_makespan}</title></circle>`;
    }).join("");
    const gridVals = [0, yMax / 4, yMax / 2, yMax * 3 / 4, yMax].map((v) => Math.round(v / 100) * 100).filter((v, i, a) => a.indexOf(v) === i);
    const grid = gridVals.map((v) =>
      `<line x1="${padL}" y1="${yAt(v).toFixed(1)}" x2="${W - padR}" y2="${yAt(v).toFixed(1)}" class="grid-line"></line>` +
      `<text x="${padL - 8}" y="${(yAt(v) + 4).toFixed(1)}" class="axis-text" text-anchor="end">${v}</text>`
    ).join("");
    const options = rows.map((entry) =>
      `<option value="${entry.group}" ${entry.group === focus.group ? "selected" : ""}>第 ${entry.group} 批 · ${entry.degenerate_makespan} → ${entry.lpt_makespan}</option>`
    ).join("");
    const explain = `第 ${focus.group} 批（${focus.orders} 单）：退化方案单批最大距离 ${focus.degenerate_makespan}，LPT＋2-opt 后 ${focus.lpt_makespan}，减少 ${focus.degenerate_makespan - focus.lpt_makespan}。实跑数据中 ${p3.global.improved} 批全部如此。`;
    return `${heading(scene, index)}<div class="lesson-panel p3-panel">` +
      `<div class="effect-headline"><div class="effect-number"><span class="overline">全局最大单批距离</span><strong>${p3.global.max_degenerate} → ${p3.global.max_lpt}</strong></div>` +
      `<div class="effect-number teal"><span class="overline">改善批数</span><strong>${p3.global.improved} / ${rows.length}</strong></div>` +
      `<div class="effect-gain"><strong>五人总距离 ${p3.global.deg_total_dist} vs ${p3.global.lpt_total_dist}</strong><span>退化方案总距离更小，是把五人并行当成一人串行的假象：每批完工取决于最大值</span></div></div>` +
      `<div class="p3-grid"><div class="p3-plot"><span class="panel-label">78 批对照：每批单批最大距离（点选标记或下拉查看）</span>` +
      `<svg viewBox="0 0 ${W} ${H}" class="p3-scatter" role="img" aria-label="78 批退化方案与 LPT 的单批最大距离对照散点图">` +
      grid + `<line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" class="axis-line"></line>${marks}` +
      `<text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 8}" class="axis-text" text-anchor="middle">批号 1 → ${rows.length}（批号不是时间）</text>` +
      `<text x="${14}" y="${((padT + plotH) / 2).toFixed(1)}" class="axis-text" text-anchor="middle" transform="rotate(-90 14 ${((padT + plotH) / 2).toFixed(1)})">单批最大距离 →</text></svg>` +
      `<div class="scatter-legend"><span class="legend-item"><i class="swatch deg"></i>退化方案（边际增量）</span><span class="legend-item"><i class="swatch lpt"></i>LPT＋2-opt</span></div>` +
      `<p class="scatter-caption" role="note">横轴：批号 1 → ${rows.length}；纵轴：该批五人工人实际行走距离的最大值。上方方块为退化方案，下方圆点为 LPT＋2-opt。</p></div>` +
      `<div class="p3-side"><div class="batch-pick"><label class="control-label" for="batchSelect3">选批入口：直接选择批号</label>` +
      `<select id="batchSelect3" aria-label="选择要查看的批次">${options}</select></div>` +
      `<div class="scatter-detail" id="p3BatchDetail"><div class="scatter-focus"><strong>第 ${focus.group} 批</strong>` +
      `<span class="readout-chip sum">退化 <strong>${focus.degenerate_makespan}</strong></span>` +
      `<span class="readout-chip union">LPT <strong>${focus.lpt_makespan}</strong></span>` +
      `<span class="readout-chip">减少 <strong>${focus.degenerate_makespan - focus.lpt_makespan}</strong></span></div>` +
      `<p id="p3BatchExplain">${explain}</p></div>` +
      `<p class="trace-note">${safe(p3.replay_note)}</p></div></div>` +
      `<div class="boundary"><strong>结论边界：</strong>${safe(p3.boundary)}</div></div>${sourceLine(scene)}`;
  }

  // ---- 结论与复核四幕（沿用 problem4 命名；页面不称"问题四"）：追踪揭示 / 证据链 / 口径依赖 / 结论判断
  function orderReviewScene(scene, index) {
    const p4 = config.problem4;
    const item = p4.orders[state.reviewCase] || p4.orders[0];
    const step = state.reviewStep;
    const switcher = p4.orders.map((entry, i) =>
      `<button type="button" class="choice" data-revieworder="${i}" aria-pressed="${entry.order === item.order}">${safe(entry.order)}</button>`
    ).join("");
    const defs = [
      {
        name: "分批", question: `${item.order} 被分到第几批？`,
        answer: `第 ${item.batch} 批——该批共 ${item.batch_orders} 笔订单。`,
        query: `result1.csv · 按 OrderNo=${item.order} 读 GroupNo=${item.batch}`,
        rule: "查询口径：每笔订单恰好属于一批；这一步确认的 GroupNo 是后两步查询的钥匙。",
      },
      {
        name: "摆放", question: `这 ${item.kinds} 种货品占了哪些货架？拣选距离是多少？`,
        answer: item.span === 0
          ? `全部货品都在 ${item.min_shelf} 号架：max ＝ min ＝ ${item.min_shelf}，拣选距离 ＝ 0。`
          : `货架 ${item.min_shelf}–${item.max_shelf}：拣选距离 ＝ ${item.max_shelf} − ${item.min_shelf} ＝ ${item.span}。`,
        query: `result2.csv · 按 GroupNo=${item.batch} 与货品编号读 ShelfNo`,
        rule: "查询口径：跨批查货架必须同时使用 GroupNo——同一种货品在不同批占不同架位。",
      },
      {
        name: "指派", question: `这张订单由哪位工人第几单完成？`,
        answer: `工人 ${item.worker} 的第 ${item.task} 单；它所在第 ${item.batch} 批的完工距离为 ${item.batch_makespan}。`,
        query: `result3.csv · 按 OrderNo=${item.order} 读 WorkerNo=${item.worker} / TaskNo=${item.task}`,
        rule: "查询口径：任务顺序按 TaskNo 排序；批完工距离取五人实际行走距离的最大值。",
      },
    ];
    const rows = defs.map((def, i) => {
      if (i < step) {
        return `<div class="review-step done" id="reviewStep${i + 1}"><span class="review-tag">${def.name} · 已核对</span>` +
          `<p class="review-answer">${safe(def.answer)}</p><div class="review-query"><strong>证据</strong> ${safe(def.query)}</div>` +
          `<p class="review-rule">${safe(def.rule)}</p></div>`;
      }
      if (i === step) {
        return `<div class="review-step current" id="reviewStep${i + 1}"><span class="review-tag">${def.name} · 第 ${i + 1} 项</span>` +
          `<p class="review-question">先想一想：${safe(def.question)}</p>` +
          `<button type="button" class="choice" data-rstep="${step + 1}">揭示${def.name}记录</button></div>`;
      }
      return `<div class="review-step locked"><span class="review-tag">${def.name} · 待揭示</span><p class="review-locked">先揭示上一步——它的 ${i === 1 ? "GroupNo" : "查询"}要用到前一步的记录。</p></div>`;
    }).join("");
    return `${heading(scene, index)}<div class="scene-controls"><span class="control-label">切换追踪订单（切换后重新逐项揭示）</span>${switcher}</div>` +
      `<div class="lesson-panel p4-panel review-panel" id="reviewPanel"><span class="panel-label">追踪 ${safe(item.order)} · result1 / result2 / result3 三张结果表</span>` +
      `<div class="review-steps">${rows}</div>` +
      `<p class="trace-note">${safe(p4.orders_note)}</p>` +
      `<p class="trace-note">${safe(p4.replay_note)}</p></div>${sourceLine(scene)}`;
  }

  function evidenceChainScene(scene, index) {
    const p4 = config.problem4;
    const focus = p4.chain.find((seg) => seg.id === state.chainFocus) || p4.chain[0];
    const segs = p4.chain.map((seg, i) => {
      const card = `<button type="button" class="chain-seg${seg.id === focus.id ? " on" : ""}" data-chain="${safe(seg.id)}" aria-pressed="${seg.id === focus.id}">` +
        `<span class="chain-label">${safe(seg.label)}</span><span class="chain-name">${safe(seg.name)}</span>` +
        `<strong class="chain-result">${seg.result}<small>${safe(seg.result_unit)}</small></strong>` +
        `<span class="chain-metric">${safe(seg.metric)}</span></button>`;
      const arrow = i < p4.chain.length - 1 && p4.chain[i].link
        ? `<span class="chain-arrow"><b>→</b><i>${safe(seg.link)}</i></span>`
        : "";
      return card + arrow;
    }).join("");
    const baseline = focus.baseline === null
      ? `<span class="readout-chip worse">对照基线：无</span><span class="chain-baseline-note">${safe(focus.baseline_note)}</span>`
      : `<span class="readout-chip sum">对照基线 <strong>${focus.baseline}</strong></span><span class="chain-baseline-note">${safe(focus.baseline_note)}</span>`;
    return `${heading(scene, index)}<div class="lesson-panel p4-panel chain-panel">` +
      `<div class="chain-cards">${segs}</div>` +
      `<div class="chain-detail" id="chainDetail"><strong>${safe(focus.label)} ${safe(focus.name)}</strong>` +
      `<dl class="chain-rows"><div><dt>目标</dt><dd>${safe(focus.goal)}</dd></div>` +
      `<div><dt>方法</dt><dd>${safe(focus.method)}</dd></div>` +
      `<div><dt>结果</dt><dd><span class="chain-big">${focus.result}<small>${safe(focus.result_unit)}</small></span> ${safe(focus.result_note)}</dd></div>` +
      `<div><dt>对照基线</dt><dd>${baseline}</dd></div>` +
      `<div><dt>证据文件</dt><dd><code>${safe(focus.files)}</code></dd></div></dl></div>` +
      `<p class="chain-axis-note" role="note">${safe(p4.chain_note)}</p>` +
      `<p class="trace-note">${safe(p4.replay_note)}</p></div>${sourceLine(scene)}`;
  }

  function assumptionMapScene(scene, index) {
    const p4 = config.problem4;
    const stages = [
      {id: "batch", name: "① 分批"},
      {id: "place", name: "② 摆放"},
      {id: "assign", name: "③ 指派"},
    ];
    const focus = p4.assumptions.find((item) => item.id === state.assumeFocus) || p4.assumptions[0];
    const affectMap = {};
    focus.affects.forEach((note) => { affectMap[note.stage] = note.note; });
    const chips = p4.assumptions.map((item) =>
      `<button type="button" class="choice${item.id === focus.id ? " on" : ""}" data-assume="${safe(item.id)}" aria-pressed="${item.id === focus.id}">${safe(item.label)}</button>`
    ).join("");
    const cards = stages.map((stage) => {
      const hit = affectMap[stage.id];
      return `<div class="stage-card${hit ? " hit" : ""}" data-stage="${stage.id}"><h3>${stage.name}</h3>` +
        (hit ? `<p>${safe(hit)}</p><span class="stage-flag">需要重新计算 / 重新审视</span>` : `<p class="stage-none">这条口径不直接进入这一问的计算。</p>`) +
        `</div>`;
    }).join("");
    return `${heading(scene, index)}<div class="scene-controls"><span class="control-label">点选一条口径，看哪些环节需要重新计算</span>${chips}</div>` +
      `<div class="lesson-panel p4-panel assume-panel" id="assumeDetail"><span class="panel-label">口径：${safe(focus.label)}</span>` +
      `<p class="assume-detail">${safe(focus.detail)}</p>` +
      `<div class="assume-grid">${cards}</div>` +
      `<p class="trace-note">${safe(p4.assume_note)}</p>` +
      `<p class="trace-note">${safe(p4.replay_note)}</p></div>${sourceLine(scene)}`;
  }

  function factCheckScene(scene, index) {
    const p4 = config.problem4;
    const allJudged = p4.statements.every((stmt) => state.judgments4[stmt.id]);
    const rows = p4.statements.map((stmt) => {
      const chosen = state.judgments4[stmt.id];
      const correct = chosen === stmt.answer;
      const reveal = chosen
        ? `<div class="fact-reveal" id="factReveal-${safe(stmt.id)}"><strong>${correct ? "判断正确" : "再想一想"}</strong>` +
          `<p>${safe(stmt.explain)}</p><span class="fact-evidence">证据：${safe(stmt.evidence)}</span></div>`
        : "";
      return `<div class="fact-row${chosen ? (correct ? " right" : " wrong") : ""}"><p class="fact-text">${safe(stmt.text)}</p>` +
        `<div class="judgment-controls"><button type="button" class="choice" data-judge4="${safe(stmt.id)}:fact" aria-pressed="${chosen === "fact"}">能直接核对的事实</button>` +
        `<button type="button" class="choice" data-judge4="${safe(stmt.id)}:limit" aria-pressed="${chosen === "limit"}">尚未证明的结论</button></div>${reveal}</div>`;
    }).join("");
    const final = allJudged
      ? `<div class="reveal-band" id="factFinal"><strong>结论边界</strong><p>${safe(p4.final_note)}</p></div>`
      : `<div class="boundary-hint">四条全部判断后，这里会给出三问共同的结论边界。</div>`;
    return `${heading(scene, index)}<div class="lesson-panel p4-panel fact-panel"><span class="panel-label">先判断，再看答案</span>` +
      `<h2 class="judge-title">${safe(p4.judgment)}</h2>${rows}${final}` +
      `<p class="trace-note">${safe(p4.replay_note)}</p></div>${sourceLine(scene)}`;
  }

  const RENDERERS = {
    system: systemScene,
    roadmap: roadmapScene,
    trace: traceScene,
    union_rule: unionRuleScene,
    process: processScene,
    scatter: scatterScene,
    constraint: constraintScene,
    compare: compareScene,
    result: resultScene,
    span_rule: spanRuleScene,
    coexist: coexistScene,
    order_change: orderChangeScene,
    batch_effect: batchEffectScene,
    boundary: boundaryScene,
    worker_goal: workerGoalScene,
    marginal_replay: marginalScene,
    lpt_replay: lptScene,
    final_routes: finalRoutesScene,
    makespan_scatter: makespanScatterScene,
    order_review: orderReviewScene,
    evidence_chain: evidenceChainScene,
    assumption_map: assumptionMapScene,
    fact_check: factCheckScene,
  };

  function sceneHtml(scene, index) {
    const renderer = RENDERERS[scene.kind || scene.id];
    if (!renderer) throw new Error(`未知场景类型：${scene.kind || scene.id}`);
    return renderer(scene, index);
  }

  function render() {
    const scene = scenes[state.index];
    $("#sectionTitle").textContent = section.title;
    stage.innerHTML = `<article class="page animate" data-scene="${safe(scene.kind || scene.id)}">${sceneHtml(scene, state.index)}</article>`;
    stage.scrollTop = 0;
    if ((scene.kind || scene.id) === "process") {
      const p = config.problem1.process;
      paintSlider(Math.min(Math.max(state.processStep, 1), p.sequence.length), p.sequence.length);
    }
    if ((scene.kind || scene.id) === "marginal_replay") {
      const m = config.problem3.marginal;
      paintSliderEl($("#marginalSlider"), Math.min(Math.max(state.marginalStep, 1), m.sequence.length), m.sequence.length);
    }
    if ((scene.kind || scene.id) === "lpt_replay") {
      const l = config.problem3.lpt;
      paintSliderEl($("#lptSlider"), Math.min(Math.max(state.lptStep, 1), l.sequence.length), l.sequence.length);
    }
    $("#pageNow").textContent = String(state.index + 1).padStart(2, "0");
    $("#pageCount").textContent = String(scenes.length).padStart(2, "0");
    $("#prevButton").disabled = state.index === 0;
    $("#nextButton").disabled = state.index === scenes.length - 1;
    $("#progressFill").style.width = `${(state.index + 1) / scenes.length * 100}%`;
    $("#sceneDots").innerHTML = scenes.map((item, index) =>
      `<button type="button" class="scene-dot" data-goto="${index}" aria-label="第 ${index + 1} 幕：${safe(item.title)}" ${index === state.index ? 'aria-current="step"' : ""}></button>`
    ).join("");
    closeSources(false);
  }

  // 幕间导航回到顶部；幕内交互由 choose 保留滚动位置并保证反馈可见。
  function goTo(index) {
    if (!Number.isInteger(index) || index < 0 || index >= scenes.length || index === state.index) return;
    state.index = index;
    render();
  }

  function choose(kind, value) {
    if (kind === "object") state.objectId = value;
    if (kind === "question") state.questionId = value;
    if (kind === "batch") { state.group = Number(value); state.focusGroup = Number(value); }
    if (kind === "trace") state.traceStep = traceStepId(value);
    if (kind === "judge") state.judgment = value;
    if (kind === "judge2") state.judgment2 = value;
    if (kind === "pstep") state.processStep = Number(value);
    if (kind === "spancase") state.spanCase = Number(value);
    if (kind === "pair") state.pairIndex = Number(value);
    if (kind === "p2order") state.orderFocus = value;
    if (kind === "p2batch") state.batchFocus2 = Number(value);
    if (kind === "p3worker") state.p3Worker = Number(value);
    if (kind === "p3batch") state.batchFocus3 = Number(value);
    if (kind === "revieworder") { state.reviewCase = Number(value); state.reviewStep = 0; }
    if (kind === "rstep") state.reviewStep = Math.max(state.reviewStep, Number(value));
    if (kind === "chain") state.chainFocus = value;
    if (kind === "assume") state.assumeFocus = value;
    if (kind === "judge4") { const [sid, choice] = value.split(":"); state.judgments4[sid] = choice; }
    const keep = stage.scrollTop;
    render();
    stage.scrollTop = keep;
    if (kind === "judge") {
      stage.querySelector(`[data-judge="${value}"]`)?.focus({preventScroll: true});
      ensureVisible($("#revealBand"));
    } else if (kind === "batch") {
      (stage.querySelector(`circle[data-batch="${value}"]`) || $("#batchSelect"))?.focus({preventScroll: true});
      ensureVisible($("#scatterDetail"));
    } else if (kind === "judge2") {
      stage.querySelector(`[data-judge2="${value}"]`)?.focus({preventScroll: true});
      ensureVisible($("#revealBand"));
    } else if (kind === "p2batch") {
      stage.querySelector(`rect[data-p2batch="${value}"]`)?.focus({preventScroll: true});
      ensureVisible($("#batchDetail"));
    } else if (kind === "spancase" || kind === "pair" || kind === "p2order") {
      const target = kind === "spancase" ? $("#spanExplain") : kind === "pair" ? $("#coexistExplain") : $("#orderExplain");
      ensureVisible(target);
    } else if (kind === "p3worker") {
      stage.querySelector(`[data-p3worker="${value}"]`)?.focus({preventScroll: true});
      ensureVisible($("#p3WorkerDetail"));
    } else if (kind === "p3batch") {
      const mark = stage.querySelectorAll(`[data-p3batch="${value}"]`);
      mark[mark.length - 1]?.focus({preventScroll: true});
      ensureVisible($("#p3BatchDetail"));
    } else if (kind === "rstep") {
      stage.querySelector(`[data-rstep="${value}"]`)?.focus({preventScroll: true});
      ensureVisible(stage.querySelector(`#reviewStep${Number(value)}`) || $("#reviewPanel"));
    } else if (kind === "chain") {
      stage.querySelector(`[data-chain="${value}"]`)?.focus({preventScroll: true});
      ensureVisible($("#chainDetail"));
    } else if (kind === "assume") {
      stage.querySelector(`[data-assume="${value}"]`)?.focus({preventScroll: true});
      // 反馈主体是受影响的环节卡：滚到第一张高亮卡，而不是整块面板
      ensureVisible(stage.querySelector(".stage-card.hit") || $("#assumeDetail"));
    } else if (kind === "judge4") {
      const sid = value.split(":")[0];
      stage.querySelector(`[data-judge4="${value}"]`)?.focus({preventScroll: true});
      // 四条全部判断后，新出现的反馈是结论边界本身
      const allJudged = config.problem4.statements.every((stmt) => state.judgments4[stmt.id]);
      ensureVisible(allJudged ? $("#factFinal") : stage.querySelector(`#factReveal-${sid}`));
    } else {
      stage.querySelector(`[data-${kind}="${value}"]`)?.focus({preventScroll: true});
    }
  }

  function openSources() {
    const scene = scenes[state.index];
    $("#sourceList").innerHTML = scene.sources.map((id) => {
      const ref = config.source_refs[id];
      return `<section class="source-entry"><h3>${safe(ref.file)}</h3><p>字段：${safe(ref.field)}</p><p>核对方式：${safe(ref.method)}</p></section>`;
    }).join("");
    sourcePanel.hidden = false;
    $("#sourceButton").setAttribute("aria-expanded", "true");
    $("#sourceClose").focus();
  }

  function closeSources(restoreFocus = true) {
    if (sourcePanel.hidden) return;
    sourcePanel.hidden = true;
    $("#sourceButton").setAttribute("aria-expanded", "false");
    if (restoreFocus) $("#sourceButton").focus();
  }

  stage.addEventListener("click", (event) => {
    const control = event.target.closest("button, circle[data-batch], rect[data-p2batch], circle[data-p3batch], rect[data-p3batch]");
    if (!control) return;
    if (control.dataset.dup !== undefined) {
      state.dups = !state.dups;
      const keep = stage.scrollTop;
      render();
      stage.scrollTop = keep;
      stage.querySelector("[data-dup]")?.focus({preventScroll: true});
      ensureVisible($("#unionEquation"));
      return;
    }
    if (control.dataset.jump !== undefined) {
      updateProcessScene(config.problem1.process.sequence.length);
      stage.querySelector("#processSlider")?.focus({preventScroll: true});
      return;
    }
    if (control.dataset.jump3 !== undefined) {
      if (control.dataset.jump3 === "marg") {
        updateMarginalScene(config.problem3.marginal.sequence.length);
        stage.querySelector("#marginalSlider")?.focus({preventScroll: true});
        ensureVisible($("#margExplain"));
      } else {
        updateLptScene(config.problem3.lpt.sequence.length);
        stage.querySelector("#lptSlider")?.focus({preventScroll: true});
        ensureVisible($("#lptExplain"));
      }
      return;
    }
    for (const kind of ["object", "question", "batch", "trace", "judge", "pstep", "spancase", "pair", "p2batch", "judge2", "p3worker", "p3batch", "revieworder", "rstep", "chain", "assume", "judge4"]) {
      if (control.dataset[kind] !== undefined) {
        choose(kind, control.dataset[kind]);
        return;
      }
    }
  });
  stage.addEventListener("change", (event) => {
    if (event.target.id === "batchSelect") choose("batch", event.target.value);
    if (event.target.id === "orderSelect") choose("p2order", event.target.value);
    if (event.target.id === "batchSelect2") choose("p2batch", event.target.value);
    if (event.target.id === "batchSelect3") choose("p3batch", event.target.value);
  });
  stage.addEventListener("keydown", (event) => {
    const el = event.target instanceof Element ? event.target.closest("circle[data-batch], rect[data-p2batch], circle[data-p3batch], rect[data-p3batch]") : null;
    if (!el) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (el.dataset.p3batch !== undefined) choose("p3batch", el.dataset.p3batch);
      else if (el.dataset.p2batch !== undefined) choose("p2batch", el.dataset.p2batch);
      else choose("batch", el.dataset.batch);
    }
  });
  $("#sceneDots").addEventListener("click", (event) => {
    const button = event.target.closest("[data-goto]");
    if (button) goTo(Number(button.dataset.goto));
  });
  $("#prevButton").addEventListener("click", () => goTo(state.index - 1));
  $("#nextButton").addEventListener("click", () => goTo(state.index + 1));
  $("#sourceButton").addEventListener("click", openSources);
  $("#sourceClose").addEventListener("click", () => closeSources());
  sourcePanel.addEventListener("click", (event) => { if (event.target === sourcePanel) closeSources(); });
  $("#motionButton").addEventListener("click", () => {
    state.reduced = !state.reduced;
    document.body.classList.toggle("reduce", state.reduced);
    $("#motionButton").setAttribute("aria-pressed", String(state.reduced));
    $("#motionButton").textContent = state.reduced ? "恢复动效" : "减动效";
  });
  $("#replayButton").addEventListener("click", () => {
    const page = stage.querySelector(".page");
    page.classList.remove("animate");
    void page.offsetWidth;
    page.classList.add("animate");
  });
  // 滑杆重放与「跳到终点」共用的就地更新：不整页重渲染、不丢焦点。
  function updateProcessScene(step) {
    const p = config.problem1.process;
    const g = processGeom(p);
    const n = g.n;
    step = Math.min(Math.max(step, 1), n);
    state.processStep = step;
    const svg = stage.querySelector(".process-chart");
    if (!svg) return;
    const kindsNow = p.kinds[step - 1];
    const sumNow = p.cum_sum[step - 1];
    const unionNow = p.cum_union[step - 1];
    const played = {sum: processPoints(p.cum_sum, step, g), union: processPoints(p.cum_union, step, g)};
    svg.querySelector("#sumSolid").setAttribute("points", played.sum);
    svg.querySelector("#unionSolid").setAttribute("points", played.union);
    svg.querySelector(".line-case").setAttribute("points", played.union);
    const sumDot = svg.querySelector("#sumDot");
    const unionDot = svg.querySelector("#unionDot");
    sumDot.setAttribute("cx", g.xAt(step - 1).toFixed(1));
    sumDot.setAttribute("cy", g.yAt(sumNow).toFixed(1));
    unionDot.setAttribute("cx", g.xAt(step - 1).toFixed(1));
    unionDot.setAttribute("cy", g.yAt(unionNow).toFixed(1));
    paintSlider(step, n);
    const slider = $("#processSlider");
    if (slider && slider.value !== String(step)) slider.value = String(step);
    $("#stepOut").textContent = String(step);
    $("#readOrder").textContent = p.sequence[step - 1];
    $("#readKinds").textContent = String(kindsNow);
    $("#readSum").textContent = String(sumNow);
    $("#readUnion").textContent = String(unionNow);
    $("#readDup").textContent = String(sumNow - unionNow);
    $("#processExplain").textContent = processExplainAt(p, step, n, sumNow, unionNow, kindsNow);
  }

  // P3-2 边际增量回放：滑杆拖动时就地更新五人条形、被选工人、读数与解释，不整页重渲染。
  function updateMarginalScene(step) {
    const m = config.problem3.marginal;
    const n = m.sequence.length;
    step = Math.min(Math.max(step, 1), n);
    state.marginalStep = step;
    const s = m.steps[step - 1];
    const scale = m.end_makespan;
    if (!stage.querySelector("[data-mbar]")) return;
    const maxNow = Math.max(...s.dists);
    stage.querySelectorAll("[data-mbar]").forEach((el) => {
      const w = Number(el.dataset.mbar);
      el.style.width = `${(s.dists[w - 1] / scale * 100).toFixed(2)}%`;
      el.classList.toggle("top", s.dists[w - 1] === maxNow && maxNow > 0);
    });
    stage.querySelectorAll("[data-mdist]").forEach((el) => {
      el.textContent = String(s.dists[Number(el.dataset.mdist) - 1]);
    });
    stage.querySelectorAll("[data-mrow]").forEach((el) => {
      el.classList.toggle("sel", Number(el.dataset.mrow) === s.worker);
    });
    $("#margStepOut").textContent = String(step);
    $("#margOrder").textContent = s.order;
    $("#margFar").textContent = String(s.far_shelf);
    $("#margWorker").textContent = String(s.worker);
    $("#margMax").textContent = String(maxNow);
    $("#margSum").textContent = String(s.dists.reduce((a, b) => a + b, 0));
    $("#margExplain").textContent = marginalExplainAt(m, step);
    paintSliderEl($("#marginalSlider"), step, n);
    const slider = $("#marginalSlider");
    if (slider && slider.value !== String(step)) slider.value = String(step);
  }

  // P3-3 LPT 回放：同步五人估算负载条形、当前订单负载、被选工人与解释。
  function updateLptScene(step) {
    const l = config.problem3.lpt;
    const n = l.sequence.length;
    step = Math.min(Math.max(step, 1), n);
    state.lptStep = step;
    const s = l.steps[step - 1];
    const scale = Math.max(...l.end_loads);
    if (!stage.querySelector("[data-lbar]")) return;
    const maxNow = Math.max(...s.loads);
    stage.querySelectorAll("[data-lbar]").forEach((el) => {
      const w = Number(el.dataset.lbar);
      el.style.width = `${(s.loads[w - 1] / scale * 100).toFixed(2)}%`;
      el.classList.toggle("top", s.loads[w - 1] === maxNow && maxNow > 0);
    });
    stage.querySelectorAll("[data-ldist]").forEach((el) => {
      el.textContent = String(s.loads[Number(el.dataset.ldist) - 1]);
    });
    stage.querySelectorAll("[data-lrow]").forEach((el) => {
      el.classList.toggle("sel", Number(el.dataset.lrow) === s.worker);
    });
    $("#lptStepOut").textContent = String(step);
    $("#lptOrder").textContent = s.order;
    $("#lptFar").textContent = String(s.far_shelf);
    $("#lptLoad").textContent = String(s.load);
    $("#lptWorker").textContent = String(s.worker);
    $("#lptExplain").textContent = lptExplainAt(l, step);
    paintSliderEl($("#lptSlider"), step, n);
    const slider = $("#lptSlider");
    if (slider && slider.value !== String(step)) slider.value = String(step);
  }

  stage.addEventListener("input", (event) => {
    if (event.target.id === "processSlider") updateProcessScene(Number(event.target.value));
    if (event.target.id === "marginalSlider") updateMarginalScene(Number(event.target.value));
    if (event.target.id === "lptSlider") updateLptScene(Number(event.target.value));
  });
  // P2-1：货架轴图的宽扁几何按视口宽度选择；iframe 等容器初始宽度可能偏小，
  // 宽度跨越 650px 断点后重渲染当前幕（保持滚动位置，仅 span_rule 生效）。
  let spanNarrowRendered = false;
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    const scene = scenes[state.index];
    if (!scene || (scene.kind || scene.id) !== "span_rule") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const narrow = window.matchMedia("(max-width: 650px)").matches;
      if (narrow !== spanNarrowRendered) {
        const keep = stage.scrollTop;
        render();
        stage.scrollTop = keep;
      }
    }, 120);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !sourcePanel.hidden) { closeSources(); return; }
    if (!sourcePanel.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest("button,input,select,textarea,[contenteditable='true']")) return;
    const direction = {ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1};
    if (event.key in direction) { event.preventDefault(); goTo(state.index + direction[event.key]); }
    if (event.key === "Home") { event.preventDefault(); goTo(0); }
    if (event.key === "End") { event.preventDefault(); goTo(scenes.length - 1); }
  });

  window.SmyyVisualLesson = { goTo, get index() { return state.index; }, get count() { return scenes.length; }, get group() { return state.group; } };
  render();
})();
