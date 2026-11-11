// puzzle-v1 · texts/_kit.js — 文本组件共用底层
// 造节点、做 {{var}} 插值、高亮、数字滚动、涨跌着色。不含任何组件语义。
// 内联产物时这是必带文件之一。

export const h = (tag, attrs, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.append(richText(v));
    else if (k === 'style') el.setAttribute('style', v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
};

// 支持下钻路径：{{temperature}} 取顶层，{{result.value}} 取嵌套。
// 取不到时依次尝试：根对象上的 `<根>.__missing` 替身文案 → 原样保留并把键名记进 vars.__miss，
// 由拼装器在画布上提示，避免「占位符悄悄留在成品里」。
export const getPath = (obj, path) =>
  String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

export const fill = (tpl, vars) =>
  String(tpl ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => {
    if (!vars) return m;
    const v = getPath(vars, k);
    if (v != null) return String(v);
    const hint = vars[`${k.split('.')[0]}.__missing`];
    if (hint != null) return String(hint);
    vars.__miss?.add(k);
    return m;
  });

// em 高亮：spec.em 为字符串或字符串数组，用 <em> 包裹
export const markEm = (text, em) => {
  const frag = document.createDocumentFragment();
  const keys = (Array.isArray(em) ? em : em ? [em] : []).filter(Boolean);
  if (!keys.length) return frag.appendChild(document.createTextNode(text)), frag;
  const re = new RegExp(`(${keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  text.split(re).forEach((part, i) => {
    if (!part) return;
    frag.append(keys.includes(part) ? h('em', { text: part }) : document.createTextNode(part));
  });
  return frag;
};

let mathPattern;
let formulas;

export const setMath = (pattern, entries) => {
  mathPattern = new RegExp(pattern, 'g');
  formulas = new Map(Object.entries(entries));
};

export const mathNode = source => {
  const formula = formulas?.get(source);
  if (!formula) return null;
  const [display, markup] = formula;
  const node = h('span', { class: 'pz-math pz-math--' + display });
  // Only build-time MathML enters this branch. Prose always uses text nodes.
  node.innerHTML = markup;
  return node;
};

export const richText = (value, em) => {
  const text = String(value);
  if (!formulas?.size || !text.includes('$') && !text.includes('\\')) return markEm(text, em);
  const fragment = document.createDocumentFragment();
  let start = 0;
  for (const match of text.matchAll(mathPattern)) {
    const node = mathNode(match[0]);
    if (!node) continue;
    fragment.append(markEm(text.slice(start, match.index), em), node);
    start = match.index + match[0].length;
  }
  fragment.append(markEm(text.slice(start), em));
  return fragment;
};

// 数字滚动：从 0 滚到目标值，尊重小数位与千分位
// 先把终值写进节点再起动画：动画只是增强，rAF 不跑（后台标签页 / 无头截图）时数字也得在
const fmtNum = (v, decimals, group) => {
  const s = Number(v).toFixed(decimals);
  return group ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : s;
};

const still = () =>
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  || typeof requestAnimationFrame !== 'function';

// from → to 的滚动。条件切换时指标从旧值滑到新值，比重新从 0 数起更接近「读数在变」
export const countFrom = (el, from, to, fmt = {}) => {
  const { decimals = 0, group = true, prefix = '', suffix = '', ms = 620, onFrame } = fmt;
  const write = v => { el.textContent = prefix + fmtNum(v, decimals, group) + suffix; onFrame?.(v); };
  const a = Number.isFinite(from) ? from : to;
  if (still() || a === to) { write(to); return; }
  write(a);
  const t0 = performance.now();
  let done = false;
  const settle = () => { done = true; write(to); };
  const step = now => {
    if (done) return;
    // rAF 的时间戳与 performance.now 不保证同源，夹一下防止算出负进度、把数字滚成负数
    const p = Math.max(0, Math.min(1, (now - t0) / ms));
    const eased = 1 - Math.pow(1 - p, 3);
    write(a + (to - a) * eased);
    if (p < 1) requestAnimationFrame(step);
    else settle();
  };
  requestAnimationFrame(step);
  const timeout = setTimeout(() => { if (!done) settle(); }, ms + 120);
  return () => { done = true; clearTimeout(timeout); };
};

export const countUp = (el, value, fmt = {}) => countFrom(el, 0, value, fmt);

export const toneOf = delta => {
  if (delta == null || delta === '') return 'flat';
  if (typeof delta === 'number') return delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  return /^[-−]/.test(String(delta)) ? 'down' : /^\+/.test(String(delta)) ? 'up' : 'flat';
};
