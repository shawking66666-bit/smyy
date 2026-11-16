// puzzle-v1 · assemble.core.js — 拼装器核心（不绑定具体组件集合）
// 用 createAssembler 注入你实际要用到的画布与组件，做到「带多少用多少」。
// 需要开箱即用（全量组件）时直接用 assemble.js。
//
// 四件事写在这里，组件不必知道：契约校验、条件联动（link）、画布切换的形变衔接、
// 布局与卡片（grid 定高幕 / flow 跟随内容高度）。
//
// 两种布局：
// - grid：整块画布固定高度，槽位按 grid-template-areas 摆位。适合单屏幕。
// - flow：画布高度由内容决定，按 flow.rows 逐行排；一行可并排多个槽位，
//   窄屏自动塌成一列。适合可滚动的讲解幕。
//
// 卡片是「槽位级」装饰而不是组件：槽位值写成 { card, items } 即套一层卡片。
// 这样卡片里既能放文本，也能放图表——图表需要真实 svg 容器，做成文本子组件反而装不进去。

import { checkWidget } from './charts/_check.js';
import { fill, richText } from './texts/_kit.js';

// ── 画布网格解析 ───────────────────────────────────────
// grid_css 形如 `"head" .7fr "figure" 6fr "foot" .8fr / 1fr`
export function parseGrid(css) {
  const [areaPart, colPart] = css.split('/');
  const tokens = areaPart.trim().match(/"[^"]*"|\S+/g) || [];
  const rows = [], sizes = [];
  let cur = [];
  tokens.forEach(t => {
    if (t.startsWith('"')) cur.push(t.slice(1, -1));
    else if (cur.length) { rows.push(cur.join(' ')); sizes.push(t); cur = []; }
  });
  if (cur.length) { rows.push(cur.join(' ')); sizes.push('auto'); }
  return {
    areas: rows.map(r => `"${r}"`).join(' '),
    rows: sizes.join(' '),
    cols: (colPart || '1fr').trim(),
  };
}

const accepts = (patterns, type) =>
  patterns.some(p => p === type || (p.endsWith('.*') && type.startsWith(p.slice(0, -1))));

const asArray = v => (v == null ? [] : Array.isArray(v) ? v : [v]);

// 槽位值三种写法：数组 = 裸内容；{card, items} = 套卡片；带 type 的对象 = 单个组件。
// 归一化后再走同一套同步逻辑，回调里不必再分情况。
const slotValue = v => {
  if (v == null) return { card: null, items: [] };
  if (Array.isArray(v)) return { card: null, items: v };
  if (typeof v === 'object') {
    // 只有一个组件时允许直接给对象，免得为了凑数组写成 [ {...} ]
    if (v.type) return { card: null, items: [v] };
    return { card: v.card || null, items: asArray(v.items) };
  }
  return { card: null, items: [] };
};

const same = (a, b) => String(a) === String(b);

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// 条件条目归一化：允许 options 里直接写值（30）或对象（{value,label,result,patch}）
function normalizeLink(raw) {
  const options = asArray(raw?.options);
  if (!options.length) return null;
  const list = options.map(o => (o && typeof o === 'object' ? o : { value: o, label: String(o) }));
  return {
    id: raw.id || 'cond',
    label: raw.label || '',
    unit: raw.unit || '',
    options: list,
    value: raw.value !== undefined ? raw.value : list[0].value,
    missing: raw.missing || '该条件下暂无对应结果',
    ui: raw.ui !== false,
    vars: raw.vars || {},
  };
}

// ── 工厂 ───────────────────────────────────────────────

export function createAssembler(deps) {
  const {
    canvases = [],
    charts = {},
    texts = {},
    renderChart,
    renderText,
    forbiddenTerms = [],
    metas = null,
  } = deps;

  const canvasById = id => canvases.find(c => c.id === id);
  // 组件契约：优先取外部注入的 metas，其次取渲染函数自带的 .meta（index.js 会挂上）
  const metaOf = id => metas?.[id] || charts[id]?.meta || texts[id]?.meta || null;

  // 白板性扫描：只检查「模板库自带示例」是否干净。
  // 真实业务数据里出现「成本」「利润」完全正常，运行时默认不调用，见 mountBoard。
  function lintSpec(spec, terms = forbiddenTerms) {
    const hits = [];
    const walk = (node, path) => {
      if (typeof node === 'string') {
        terms.forEach(t => { if (node.includes(t)) hits.push({ path, term: t, text: node.slice(0, 40) }); });
        return;
      }
      if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${path}[${i}]`));
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
      }
    };
    walk(spec, '');
    return { ok: hits.length === 0, hits };
  }

  // 契约校验：不符直接报错，不做「尽力渲染」。
  // 分两层：槽位/类型层（这块画布收不收这个组件）+ 数据层（这个组件的数据够不够画）。
  function validate(spec) {
    if (!spec || typeof spec !== 'object') {
      return { ok: false, errors: [{ code: 'SPEC_NOT_OBJECT', message: 'spec 必须是对象' }] };
    }
    const canvas = canvasById(spec.canvas);
    if (!canvas) return { ok: false, errors: [{ code: 'UNKNOWN_CANVAS', message: `未注册的画布：${spec.canvas}` }] };

    const errors = [];
    const slotIds = canvas.slots.map(s => s.id);

    if (canvas.layout === 'flow') {
      // 流式画布没有 grid_css，改用 flow.rows 校验：排在行里的才是可见槽位
      const placed = (canvas.flow?.rows || []).flatMap(r => r.slots);
      canvas.slots.forEach(slot => {
        if (!placed.includes(slot.id)) {
          errors.push({ code: 'SLOT_NOT_IN_GRID', field: slot.id, message: `槽位 ${slot.id} 未出现在 flow.rows 中` });
        }
      });
      placed.forEach(id => {
        if (!slotIds.includes(id)) {
          errors.push({ code: 'ROW_UNKNOWN_SLOT', field: id, message: `flow.rows 引用了不存在的槽位 ${id}` });
        }
      });
    } else {
      // 槽位必须出现在 grid_css 的区域里，否则会被自动放置到隐式行，布局静默错位
      const areaWords = new Set(parseGrid(canvas.grid_css).areas.match(/[\w-]+/g) || []);
      canvas.slots.forEach(slot => {
        if (!areaWords.has(slot.id)) {
          errors.push({ code: 'SLOT_NOT_IN_GRID', field: slot.id, message: `槽位 ${slot.id} 未在 grid_css 的区域中声明` });
        }
      });
    }

    for (const k of Object.keys(spec.slots || {})) {
      if (!slotIds.includes(k)) errors.push({ code: 'UNKNOWN_SLOT', field: k, message: `画布 ${canvas.id} 没有槽位 ${k}` });
    }

    for (const slot of canvas.slots) {
      const items = slotValue(spec.slots?.[slot.id]).items;
      if (items.length < slot.min) {
        errors.push({ code: 'SLOT_UNDERFLOW', field: slot.id, message: `槽位 ${slot.id} 至少需要 ${slot.min} 个组件，实际 ${items.length}` });
      }
      if (items.length > slot.max) {
        errors.push({ code: 'SLOT_OVERFLOW', field: slot.id, message: `槽位 ${slot.id} 最多 ${slot.max} 个组件，实际 ${items.length}` });
      }
      items.forEach((w, i) => {
        if (!w?.type) {
          errors.push({ code: 'MISSING_TYPE', field: `${slot.id}[${i}]`, message: '组件缺少 type' });
          return;
        }
        const known = charts[w.type] || texts[w.type];
        if (!known) {
          errors.push({ code: 'UNKNOWN_WIDGET', field: `${slot.id}[${i}]`, message: `未注册的组件：${w.type}` });
          return;
        }
        if (!accepts(slot.accepts, w.type)) {
          errors.push({
            code: 'SLOT_TYPE_MISMATCH',
            field: `${slot.id}[${i}]`,
            message: `槽位 ${slot.id} 不接受 ${w.type}，可接受 ${slot.accepts.join(' / ')}`,
          });
        }
        // 缺 series / values 长度不对这类问题，以前会画成空白图而不报错
        const data = checkWidget(w, metaOf(w.type));
        data.errors.forEach(e => errors.push({
          ...e,
          field: `${slot.id}[${i}].${e.field}`.replace(/\.$/, ''),
          message: `${w.type} ${e.message}`,
        }));
      });
    }

    return { ok: errors.length === 0, errors, canvas };
  }

  // ── DOM 构建 ─────────────────────────────────────────

  function slotEl(slot, i) {
    const s = document.createElement('div');
    s.className = 'pz-slot';
    s.dataset.slot = slot.id;
    s.dataset.role = slot.role;
    s.dataset.size = slot.size;
    s.dataset.hintSeed = `${slot.role} · ${slot.size} · ${slot.accepts.join(' / ')}`;
    s.style.setProperty('--i', i);
    if (slot.sticky) s.dataset.sticky = 'true';
    return s;
  }

  function buildCanvas(host, canvas, height) {
    host.className = `pz-canvas${canvas.layout === 'flow' ? ' pz-canvas--flow' : ''}`;
    host.dataset.canvas = canvas.id;
    // 版面家族：决定槽位默认是否套卡片、以及画布自身的底色与间距
    host.dataset.frame = canvas.frame || 'bare';
    // 复用同一个宿主时，上一块画布留下的联动标记要清掉
    delete host.dataset.link;

    if (canvas.layout === 'flow') {
      // 高度交给内容：清掉 grid 与定高，否则两个模型会互相打架
      ['--pz-h', 'gridTemplateAreas', 'gridTemplateRows', 'gridTemplateColumns'].forEach(k => host.style.removeProperty(k));
      (canvas.flow?.rows || []).forEach((row, ri) => {
        const r = document.createElement('div');
        r.className = 'pz-row';
        r.dataset.row = row.id || `r${ri}`;
        r.dataset.cols = String(row.slots.length);
        r.style.gridTemplateColumns = row.cols || `repeat(${Math.max(1, row.slots.length)}, minmax(0, 1fr))`;
        if (row.align) r.dataset.align = row.align;
        // 行高：主图这类要给图表一个确定高度的行，不靠内容撑
        if (row.h) {
          r.dataset.h = 'true';
          r.style.setProperty('--row-h', `${row.h}px`);
          r.style.minHeight = `${row.h}px`;
        }
        row.slots.forEach((id, si) => {
          const slot = canvas.slots.find(s => s.id === id);
          if (!slot) return;
          const s = slotEl(slot, ri * 4 + si);
          s.style.gridArea = '';
          r.append(s);
        });
        host.append(r);
      });
      return;
    }

    // 画布高度：spec 覆盖 > 画布建议高度 > 默认
    host.style.setProperty('--pz-h', `${height || canvas.height || 560}px`);
    const grid = parseGrid(canvas.grid_css);
    host.style.gridTemplateAreas = grid.areas;
    host.style.gridTemplateRows = grid.rows;
    host.style.gridTemplateColumns = grid.cols;

    canvas.slots.forEach((slot, i) => {
      const s = slotEl(slot, i);
      s.style.gridArea = slot.id;
      host.append(s);
    });
  }

  // 槽位里的卡片壳：变体只改配色与留白，不改结构。
  // 标题里的 {{var}} 与正文同源，缺变量同样进画布的「未解析」提示。
  function ensureCard(slotEl, card, vars) {
    const existing = slotEl.querySelector(':scope > .pz-card');
    if (!card) {
      // 卡片撤掉时内容要落回槽位，不能跟着壳一起消失
      if (existing) {
        const body = existing.querySelector('.pz-card__body');
        while (body?.firstChild) slotEl.insertBefore(body.firstChild, existing);
        existing.remove();
      }
      return slotEl;
    }
    let box = existing;
    if (!box) {
      box = document.createElement('div');
      box.className = 'pz-card';
      box.innerHTML = '<div class="pz-card__head"><div class="pz-card__title"></div><div class="pz-card__sub"></div></div><div class="pz-card__body"></div>';
      slotEl.append(box);
    }
    box.dataset.variant = card.variant || 'plain';
    if (card.tone) box.dataset.tone = card.tone;
    else delete box.dataset.tone;
    const t = box.querySelector('.pz-card__title');
    const sub = box.querySelector('.pz-card__sub');
    const title = fill(card.title || '', vars);
    const subText = fill(card.sub || '', vars);
    t.replaceChildren(richText(title));
    sub.replaceChildren(richText(subText));
    box.querySelector('.pz-card__head').hidden = !title && !subText;
    if (card.tag) {
      let tag = box.querySelector('.pz-card__tag');
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'pz-card__tag';
        t.after(tag);
      }
      tag.replaceChildren(richText(fill(card.tag, vars)));
    } else box.querySelector('.pz-card__tag')?.remove();
    return box.querySelector('.pz-card__body');
  }

  // 建壳不画图：图表必须等元素进入布局后再渲染，否则测量到 0 宽高
  function shellWidget(spec, ctx) {
    const wrap = document.createElement('div');
    wrap.className = 'pz-w';
    wrap.dataset.type = spec.type;
    if (spec.type.startsWith('text.')) {
      wrap.__spec = spec;
      const node = renderText(spec, ctx);
      wrap.append(node);
      // 支持就地更新的组件（滑杆、指标、表格、说明）挂上 updater：
      // 条件切换时不重建 DOM，滑杆的焦点、指标的数字过渡才不会被一次次重置
      if (typeof node?.__pzUpdate === 'function') wrap.__upd = node.__pzUpdate;
    } else {
      const box = document.createElement('div');
      box.className = 'pz-chart';
      wrap.append(box);
      wrap.__box = box;
    }
    return wrap;
  }

  // 槽位内容同步：
  // - 同图型 → 就地 update，保留尺度与选中层
  // - 有 updater 的文本 → 就地刷新；其余文本 → 旧块淡出、新块淡入
  async function syncItems(container, items, ctx) {
    const next = items.filter(Boolean);
    const cur = [...container.querySelectorAll(':scope > .pz-w')];

    if (!next.length) {
      cur.forEach(n => n.classList.add('is-out'));
      setTimeout(() => cur.forEach(n => n.remove()), 300);
      return;
    }

    if (cur.length === next.length && cur.every((n, i) => n.dataset.type === next[i].type)) {
      next.forEach((sp, i) => {
        const node = cur[i];
        // updater 返回 false 表示「这项就地改不动」（例如指标行项数变了），退回整块重画
        const inPlace = node.__upd && node.__upd(sp, ctx) !== false;
        // 图表返回 false 表示只挪了选中层，数据层没重画；此时不给弹跳高亮
        const repainted = node.__chart ? node.__chart.update(sp) !== false : true;
        if (!node.__chart && !inPlace && (node.__spec !== sp || JSON.stringify(sp).includes('{{'))) {
          node.replaceChildren(renderText(sp, ctx));
          const fresh = node.firstChild;
          node.__upd = typeof fresh?.__pzUpdate === 'function' ? fresh.__pzUpdate : null;
        }
        node.__spec = sp;
        if (!node.__chart || !repainted) return;
        node.classList.remove('is-updating');
        void node.offsetWidth;
        node.classList.add('is-updating');
      });
      return;
    }

    // 首次铺内容没有旧块要淡出，不必等淡出时长
    if (cur.length) {
      cur.forEach(n => n.classList.add('is-out'));
      await new Promise(r => setTimeout(r, 220));
      cur.forEach(n => { n.__chart?.destroy?.(); n.remove(); });
    }
    const created = next.map((sp, i) => {
      const w = shellWidget(sp, ctx);
      w.style.setProperty('--i', i);
      container.append(w);
      return w;
    });
    // 已进入布局，此时测量才有真实宽高
    created.forEach((w, i) => {
      if (!w.__box) return;
      w.__chart = renderChart(w.__box, next[i], { size: ctx.size, bindPick: ctx.bindPick });
    });
  }

  async function syncSlot(slotEl, value, ctx) {
    const { card, items } = slotValue(value);
    // 画布声明的 frame 决定「槽位默认要不要卡片」，spec 里写了 card 就以 spec 为准。
    // 这样同一套组件在不同画布里是两种版面：有的每块一张卡，有的图直接压在版面上。
    const auto = autoCardOf(ctx);
    const body = ensureCard(slotEl, card || auto, ctx.vars || {});
    if (items.length) delete slotEl.dataset.empty;
    else {
      slotEl.dataset.empty = 'true';
      slotEl.dataset.hint = slotEl.dataset.hintSeed || '';
    }
    await syncItems(body, items, ctx);
  }

  // frame → 默认卡片：bare/paper 不套卡，split 只给非图槽位套卡，card 全套
  const autoCardOf = ctx => {
    const frame = ctx.frame || 'bare';
    if (frame === 'bare' || frame === 'paper') return null;
    if (frame === 'split' && ctx.role === 'figure') return null;
    return { variant: ctx.role === 'figure' ? 'figure' : 'plain' };
  };

  // ── 对外入口 ─────────────────────────────────────────

  function mountBoard(host, spec, opts = {}) {
    const lint = opts.strictLint ? lintSpec(spec) : { ok: true, hits: [] };
    const link = normalizeLink(spec?.link);
    const varyingSlots = new Set(link?.options.flatMap(o => Object.keys(o.patch?.slots || {})));

    // 有联动时以「初始条件下的合成 spec」做校验：槽位可以由 option.patch 提供
    let base = spec;
    let state = link ? link.value : undefined;
    const compose = (value, source = base) => {
      if (!link) return { spec: source, opt: null, matched: true };
      const opt = link.options.find(o => same(o.value, value));
      const use = opt || link.options[0];
      const vars = {
        ...(source?.vars || {}),
        ...link.vars,
        ...(use.vars || {}),
        // 条件值本身（{{load}} 这种短键）与条件对象（{{cond.label}}）两种写法都给
        [link.id]: use.value,
        cond: { id: link.id, label: use.label ?? String(use.value), value: use.value },
        result: use.result || {},
        // 该条件下没有预先分析的结论时，{{result.*}} 统一落到这句提示上
        'result.__missing': link.missing,
      };
      const merged = { ...source, vars };
      const slots = { ...(source?.slots || {}) };
      if (use.patch?.slots) for (const k of Object.keys(use.patch.slots)) slots[k] = use.patch.slots[k];
      merged.slots = slots;
      if (use.patch) {
        const { slots: _drop, ...rest } = use.patch;
        Object.assign(merged, rest);
      }
      return { spec: merged, opt: use, matched: Boolean(opt) };
    };

    function validateCondition(next) {
      if (!next.matched) {
        return { ok: false, errors: [{ code: 'COND_UNKNOWN', field: link.id, message: '当前条件不在选项中' }] };
      }
      const check = validate(next.spec);
      if (!check.ok || !next.opt) return check;
      const sharedSlots = Array.isArray(next.opt.sharedSlots) ? next.opt.sharedSlots : [];
      for (const slot of check.canvas.slots) {
        if (slot.role !== 'figure' || !varyingSlots.has(slot.id)) continue;
        if (Object.hasOwn(next.opt.patch?.slots || {}, slot.id) || sharedSlots.includes(slot.id)) continue;
        check.errors.push({
          code: 'COND_SLOT_DATA_MISSING', field: slot.id,
          message: `条件「${next.opt.value}」缺少图数据；请提供 patch.slots 或通过 sharedSlots 声明共用`,
        });
      }
      check.ok = check.errors.length === 0;
      return check;
    }

    const first = compose(state);
    const check = validateCondition(first);

    if (!check.ok) {
      host.className = 'pz-canvas';
      host.replaceChildren();
      const box = document.createElement('div');
      box.className = 'pz-note';
      box.dataset.tone = 'warn';
      box.style.margin = '20px';
      box.innerHTML = `<div><b>画布契约校验未通过</b><br>${check.errors.map(e => `${e.code} · ${e.field || ''} ${e.message}`).join('<br>')}</div>`;
      host.append(box);
      return { ok: false, errors: check.errors, update: () => Promise.resolve({ ok: false, errors: check.errors }), select: () => Promise.resolve({ ok: false }), destroy() {} };
    }

    let canvas = check.canvas;
    buildCanvas(host, canvas, first.spec.height);

    let slotEls = new Map(canvas.slots.map(s => [s.id, host.querySelector(`.pz-slot[data-slot="${s.id}"]`)]));

    // 运行期提示：失败与「未解析变量」各占一条，互不覆盖
    const notes = new Map();
    const notice = (kind, html, tone = 'warn') => {
      let n = notes.get(kind);
      if (!n) {
        n = document.createElement('div');
        n.className = 'pz-canvas__note';
        n.dataset.kind = kind;
        notes.set(kind, n);
        host.append(n);
      }
      n.dataset.tone = tone;
      n.innerHTML = html;
    };
    const clearNote = kind => {
      const n = notes.get(kind);
      if (n) { n.remove(); notes.delete(kind); }
    };
    const reportErrors = errors => notice('fail',
      `<b>这次更新没有生效</b><br>${errors.slice(0, 4).map(e => `${e.code} · ${e.field || ''} ${e.message}`).join('<br>')}` +
      (errors.length > 4 ? `<br>…另有 ${errors.length - 4} 条` : ''));

    // 只有显式映射或图元值、标签与条件值吻合时才切换。
    const resolveByPick = payload => {
      if (!link || !payload) return null;
      const keys = [payload.label, payload.index, payload.value].filter(key => key != null);
      const explicit = new Set(link.options.flatMap(({ match }) =>
        match ? keys.filter(key => Object.hasOwn(match, key)).map(key => String(match[key])) : []));
      if (explicit.size) {
        return explicit.size === 1 ? link.options.find(o => explicit.has(String(o.value))) : null;
      }
      const matches = link.options.filter(o =>
        (payload.value != null && same(o.value, payload.value))
        || (payload.label != null && same(o.value, payload.label)));
      return matches.length === 1 ? matches[0] : null;
    };

    const selectByUser = value => {
      opts.onInteraction?.();
      return select(value);
    };
    const bindPick = link ? payload => {
      const target = resolveByPick(payload);
      return target ? () => selectByUser(target.value) : null;
    } : undefined;

    async function paint(s, cv) {
      const vars = { ...(s.vars || {}), __miss: new Set() };
      const ctxOf = slot => ({ vars, size: slot.size, frame: cv.frame, role: slot.role, bindPick, select: link ? selectByUser : undefined });
      for (const slot of cv.slots) {
        await syncSlot(slotEls.get(slot.id), s.slots?.[slot.id], ctxOf(slot));
      }
      if (vars.__miss.size) notice('vars', `未解析变量：${[...vars.__miss].join('、')}（检查 vars 与条件结果）`);
      else clearNote('vars');
    }

    // ── 条件选择器 ──
    let condBar = null;
    const syncCond = () => {
      if (!condBar) return;
      let onBtn = null;
      condBar.querySelectorAll('.pz-cond__btn').forEach(b => {
        const on = same(b.dataset.value, state);
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
        if (on) onBtn = b;
      });
      const ind = condBar.querySelector('.pz-cond__ind');
      if (ind && onBtn) {
        ind.style.width = `${onBtn.offsetWidth}px`;
        ind.style.transform = `translateX(${onBtn.offsetLeft}px)`;
        ind.dataset.ready = 'true';
      }
    };
    const mountCond = () => {
      if (!link || !link.ui) return;
      if (link.options.every(option => {
        const { spec } = compose(option.value);
        return Object.values(spec.slots || {}).some(slot => slotValue(slot).items.some(item => item?.type === 'text.slider'
          && (!item.from || item.from === link.id)));
      })) return;
      condBar = document.createElement('div');
      condBar.className = 'pz-cond';
      condBar.setAttribute('role', 'group');
      condBar.setAttribute('aria-label', link.label || '条件选择');
      condBar.dataset.id = link.id;
      if (link.label) {
        const tag = document.createElement('span');
        tag.className = 'pz-cond__label';
        tag.textContent = link.label;
        condBar.append(tag);
      }
      const ind = document.createElement('i');
      ind.className = 'pz-cond__ind';
      ind.setAttribute('aria-hidden', 'true');
      condBar.append(ind);
      link.options.forEach(o => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pz-cond__btn';
        b.dataset.value = String(o.value);
        b.textContent = o.label ?? String(o.value);
        if (o.result == null) b.dataset.noResult = 'true';
        b.addEventListener('click', () => { selectByUser(o.value); });
        condBar.append(b);
      });
      host.append(condBar);
      // 有选择器时给图表图例让位（两者都靠右上，CSS 用这个标记把图例下移）
      host.dataset.link = 'true';
      syncCond();
    };

    // ── 画布切换：同类型组件按前后几何做形变，旧内容反向收拢后淡出 ──
    function ghostLayer(before) {
      const layer = document.createElement('div');
      layer.className = 'pz-morph-layer';
      layer.setAttribute('aria-hidden', 'true');
      const hr = host.getBoundingClientRect();
      before.forEach(g => {
        const c = g.node.cloneNode(true);
        c.removeAttribute('id');
        c.classList.add('pz-morph-ghost');
        c.style.cssText = `position:absolute;left:${g.rect.left - hr.left}px;top:${g.rect.top - hr.top}px;width:${g.rect.width}px;height:${g.rect.height}px;margin:0`;
        layer.append(c);
      });
      return layer;
    }

    function morphTransition(created, before) {
      const pool = created.map(c => ({ ...c, used: false }));
      const ghosts = [...host.querySelectorAll('.pz-morph-ghost')];
      before.forEach((g, gi) => {
        const ghost = ghosts[gi];
        const k = pool.findIndex(c => !c.used && c.w.dataset.type === g.type);
        if (k >= 0) pool[k].used = true;
        const target = k >= 0 ? pool[k].w.getBoundingClientRect() : null;
        if (!ghost) return;
        const to = target
          ? {
            transform: `translate(${target.left - g.rect.left}px, ${target.top - g.rect.top}px) scale(${target.width / (g.rect.width || 1)}, ${target.height / (g.rect.height || 1)})`,
            transformOrigin: 'top left',
            opacity: 0,
          }
          : { opacity: 0 };
        ghost.animate([{ transform: 'none', transformOrigin: 'top left', opacity: 1 }, to],
          { duration: 460, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'both' });
      });
      // 新组件从旧位置起飞，落回自己的格子
      created.forEach((c, i) => {
        const r = c.w.getBoundingClientRect();
        const g = before.find(x => x.type === c.w.dataset.type);
        if (!g || !r.width) {
          c.w.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
            { duration: 420, delay: i * 40, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'both' });
          return;
        }
        const dx = g.rect.left - r.left, dy = g.rect.top - r.top;
        const sx = g.rect.width / r.width, sy = g.rect.height / r.height;
        c.w.animate([
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: 'top left', opacity: .75 },
          { transform: 'none', transformOrigin: 'top left', opacity: 1 },
        ], { duration: 560, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'both' });
      });
      setTimeout(() => {
        host.querySelector('.pz-morph-layer')?.remove();
        delete host.dataset.morph;
      }, 600);
    }

    // 新画布首帧：同步建完（不等淡出），量到几何后才能做形变
    function firstPaint(s, cv) {
      const out = [];
      const vars = { ...(s.vars || {}), __miss: new Set() };
      for (const slot of cv.slots) {
        const elx = slotEls.get(slot.id);
        if (!elx) continue;
        const { card, items } = slotValue(s.slots?.[slot.id]);
        const body = ensureCard(elx, card || autoCardOf({ frame: cv.frame, role: slot.role }), vars);
        if (!items.length) {
          elx.dataset.empty = 'true';
          elx.dataset.hint = elx.dataset.hintSeed || '';
          continue;
        }
        delete elx.dataset.empty;
        items.forEach((sp, i) => {
          const w = shellWidget(sp, { vars, size: slot.size, frame: cv.frame, role: slot.role, bindPick, select: link ? selectByUser : undefined });
          w.style.setProperty('--i', i);
          body.append(w);
          out.push({ w, sp, size: slot.size });
        });
      }
      out.forEach(({ w, sp, size }) => {
        if (!w.__box) return;
        w.__chart = renderChart(w.__box, sp, { size, bindPick });
      });
      return out;
    }

    function snapshot() {
      return [...host.querySelectorAll('.pz-w')].map(node => ({ node, type: node.dataset.type, rect: node.getBoundingClientRect() }));
    }

    function rebuild(nextCanvas, nextSpec) {
      const still = prefersStill();
      const before = still ? [] : snapshot();
      if (before.length) host.append(ghostLayer(before));
      host.querySelectorAll('.pz-w').forEach(n => n.__chart?.destroy?.());
      // 只清槽位、行壳与旧组件，保留条件条与提示节点
      host.querySelectorAll('.pz-slot, .pz-row').forEach(n => n.remove());
      delete host.dataset.empty;
      if (before.length) host.dataset.morph = 'true';
      buildCanvas(host, nextCanvas, nextSpec.height);
      slotEls = new Map(nextCanvas.slots.map(s => [s.id, host.querySelector(`.pz-slot[data-slot="${s.id}"]`)]));
      const created = firstPaint(nextSpec, nextCanvas);
      if (condBar) { host.append(condBar); host.dataset.link = 'true'; }
      if (before.length) morphTransition(created, before);
      canvas = nextCanvas;
      return Promise.resolve({ ok: true });
    }

    // 条件切换串行执行：连点时后一次等前一次画完，避免两个 paint 交叉
    let tail = Promise.resolve();
    const enqueue = job => {
      const run = tail.then(job, job);
      tail = run.catch(() => {});
      return run;
    };

    function select(value) {
      return enqueue(async () => {
        if (!link) return { ok: false, errors: [{ code: 'NO_LINK', message: '这块画布没有声明 link，无法按条件切换' }] };
        const next = compose(value);
        if (!next.matched) {
          reportErrors([{ code: 'COND_UNKNOWN', field: link.id, message: `没有值为「${value}」的条件选项` }]);
          return { ok: false, errors: [{ code: 'COND_UNKNOWN', field: link.id }] };
        }
        const chk = validateCondition(next);
        if (!chk.ok) {
          reportErrors(chk.errors);
          return { ok: false, errors: chk.errors };
        }
        state = value;
        syncCond();
        clearNote('fail');
        // 条件可以顺带换画布（patch.canvas），那就走形变重建
        if (chk.canvas.id !== host.dataset.canvas) await rebuild(chk.canvas, next.spec);
        else await paint(next.spec, canvas);
        opts.onState?.({ id: link.id, value, spec: next.spec, result: next.opt?.result ?? null });
        return { ok: true, spec: next.spec, result: next.opt?.result ?? null };
      });
    }

    const initial = first.spec;
    paint(initial, canvas);
    mountCond();

    return {
      ok: true,
      lint,
      canvas,
      get state() { return state; },
      get spec() { return compose(state).spec; },
      link: link ? { id: link.id, label: link.label, options: link.options.map(o => o.value) } : null,
      validate: s => s ? validate(s) : validateCondition(compose(state)),
      select,
      update(nextSpec) {
        return enqueue(async () => {
          const next = compose(state, nextSpec);
          const chk = validateCondition(next);
          if (!chk.ok) { reportErrors(chk.errors); return { ok: false, errors: chk.errors }; }
          clearNote('fail');
          const nextCanvas = chk.canvas;
          if (nextCanvas.id !== host.dataset.canvas) await rebuild(nextCanvas, next.spec);
          else await paint(next.spec, nextCanvas);
          base = nextSpec;
          return { ok: true };
        });
      },
      destroy() {
        host.querySelectorAll('.pz-w').forEach(n => n.__chart?.destroy?.());
        host.replaceChildren();
      },
    };
  }

  return { mountBoard, validate, lintSpec, parseGrid, canvases, charts, texts };
}

export default createAssembler;
