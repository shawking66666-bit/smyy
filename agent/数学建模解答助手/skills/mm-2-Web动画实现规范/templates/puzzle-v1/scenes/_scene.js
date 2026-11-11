// puzzle-v1 · scenes/_scene.js — 场景组件共用的等距底座与零件
// 只做两件事：把世界坐标装进给定宽高、给常见零件一套统一画法。
// 所有零件都按「先远后近」排序，不靠手调顺序；语义色只用于真正带语义的零件。

import * as K from './iso-kit.js';

export const DEPTH_SIGN = 1;

// 一份站点底板：10 个场景共用，保证并排出现时尺度与比例一致
export const SITE = { x: -10, y: -10, w: 600, d: 260, r: 16 };

export const plan = (x0, y0, x1, y1, r = 0) => ({
  x: Math.min(x0, x1), y: Math.min(y0, y1),
  w: Math.abs(x1 - x0), d: Math.abs(y1 - y0), r,
});

export function stage(o, cfg = {}) {
  const detail = ({ sm: 0, md: 1, lg: 2, xl: 3 })[o.size] ?? 1;
  // 资料条浮动在图的下沿，不参与布局；取景时把这段高度让出来，避免图被压到条下
  const w = o.w;
  const h = Math.max(150, o.h - (cfg.reserve || 0));
  const pad = cfg.pad ?? Math.round(Math.min(w, h) * 0.035);
  const box = cfg.box || { x: SITE.x, y: SITE.y, w: SITE.w, d: SITE.d, h: 240 };
  const corners = [];
  for (const x of [box.x, box.x + box.w])
    for (const y of [box.y, box.y + box.d])
      for (const z of [0, box.h]) corners.push([x, y, z]);
  const P = K.fitProjection(corners, w, h, { pad, azimuth: cfg.azimuth ?? 45, elevation: cfg.elevation ?? 23 });

  const under = [];
  const items = [];
  let counter = 0;

  return {
    P, detail, o, cfg,
    /** 地面与地面绘制件：永远最底层，不参与排序 */
    under(svg) { under.push(svg); },
    /** 立体件：按锚点远近排序，近的压住远的 */
    put(svg, at = [0, 0, 0]) { items.push({ svg, depth: K.depthOf(at, P) }); },
    /** 远景背景件：强制排在最前（最远） */
    putBack(svg) { items.push({ svg, depth: -1e6 }); },
    at(x, y, z = 0) { return [x, y, z]; },
    screen(pt) { return K.iso(pt, P); },
    finish(g) {
      const ordered = items
        .map((item, i) => ({ ...item, i }))
        .sort((a, b) => a.depth - b.depth || a.i - b.i);
      const body = under.join('')
        + ordered.map((item, n) => wrap(item.svg, n)).join('');
      g.innerHTML = `<g class="pz-iso">${body}</g>`;
      return body;
    },
  };
}

// 出场动画：每个零件按装配顺序轻微上浮，循环件用 --i 错峰
function wrap(svg, index) {
  return `<g class="pz-iso__i" style="--i:${index}">${svg}</g>`;
}

// ── 几何：常用实心件 ─────────────────────────────────

export function solid(P, pl, z, h, opt = {}) {
  const steps = pl.r > 0 ? 8 : 4;
  const paths = K.slabOf(pl, z, h, P, steps, opt.bevel ?? 0);
  return K.solidSvg(paths, {
    tone: opt.tone ?? 'mid',
    crease: opt.crease ?? 'faint',
    lit: opt.lit,
    flat: opt.flat || h === 0,
    halo: opt.halo,
    className: opt.cls,
    inner: opt.inner,
  });
}

/** 竖直圆柱：罐体、柱脚、鼓形件 */
export function drum(P, cx, cy, r, z, h, opt = {}) {
  const paths = K.cylinder(cx, cy, r, z, h, P, 28, opt.bevel ?? 0);
  return K.solidSvg(paths, { tone: opt.tone ?? 'mid', crease: opt.crease ?? 'faint', lit: opt.lit, className: opt.cls });
}

/** 侧面圆盘：车轮、卷盘、轴承端面 */
export function disc(P, at, r, axis = 'x', opt = {}) {
  const d = K.sideRing(at, r, axis, P, 24);
  const [hx, hy] = K.iso(at, P);
  const hub = opt.hub === false ? '' : `<circle class="iso-hub" cx="${hx}" cy="${hy}" r="${Math.max(0.6, r * 0.22)}"/>`;
  return `<g class="iso-solid${opt.cls ? ' ' + opt.cls : ''}"${opt.lit ? ' data-lit=""' : ''}>`
    + `<path class="iso-fill" d="${d}"/><path class="iso-top" d="${d}"/>${hub}`
    + `<path class="iso-line iso-edge" data-tone="${opt.tone ?? 'mid'}" d="${d}"/></g>`;
}

/** 长方体：x0,y0 → x1,y1，从 z 起高 h */
export function boxAt(P, x0, y0, x1, y1, z, h, opt = {}) {
  return solid(P, plan(x0, y0, x1, y1, opt.r ?? 0), z, h, opt);
}

/** 平面上的短线（地面绘制件：车道线、刻线、沟槽） */
export function groundLine(P, from, to, z, opt = {}) {
  return K.lineSvg(K.lineOnTop([from[0], from[1]], [to[0], to[1]], z, P), {
    tone: opt.tone ?? 'faint', dotted: opt.dotted, dashed: opt.dashed, className: opt.cls,
  });
}

/** 平面矩形轮廓：凹槽、分区框 */
export function groundRing(P, pl, z, opt = {}) {
  return K.lineSvg(K.planOutline(pl, z, P, pl.r > 0 ? 12 : 4), { tone: opt.tone ?? 'faint', dashed: opt.dashed });
}

/** 空间折线：缆线、拉线、管线走向 */
export function wire(P, points, opt = {}) {
  const pts = points.map((p) => K.iso(p, P));
  return K.lineSvg(K.pathOf(pts), { tone: opt.tone ?? 'lo', dotted: opt.dotted, flow: opt.flow, dashed: opt.dashed });
}

/** 下垂缆线：两端挂点之间按抛物线取点，避免直线显得绷死 */
export function sagWire(P, a, b, sag = 10, opt = {}) {
  const n = opt.steps ?? 12;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const z = a[2] + (b[2] - a[2]) * t - Math.sin(t * Math.PI) * sag;
    pts.push(K.iso([x, y, z], P));
  }
  return K.lineSvg(K.pathOf(pts), { tone: opt.tone ?? 'lo', flow: opt.flow, dotted: opt.dotted });
}

/** 竖直杆件：灯杆、立柱、栏杆立柱 */
export function pole(P, x, y, z0, z1, size = 2.2, opt = {}) {
  return drum(P, x, y, size / 2, z0, z1 - z0, { tone: opt.tone ?? 'mid', crease: opt.crease ?? 'none' });
}

/** 栏杆：两根横杆 + 等距立柱，端点落在立柱上 */
export function railing(P, from, to, z, opt = {}) {
  const h = opt.h ?? 9;
  const span = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const count = Math.max(2, Math.round(span / (opt.gap ?? 16)) + 1);
  let out = '';
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    out += pole(P, x, y, z, z + h, 1.5, { tone: opt.tone ?? 'lo' });
  }
  out += wire(P, [[from[0], from[1], z + h], [to[0], to[1], z + h]], { tone: opt.tone ?? 'lo' });
  out += wire(P, [[from[0], from[1], z + h * 0.55], [to[0], to[1], z + h * 0.55]], { tone: 'faint' });
  return out;
}

/** 梯架 / 线槽：两条边梁 + 等距横档 */
export function tray(P, from, to, z, opt = {}) {
  const w = opt.w ?? 3;
  const gap = opt.gap ?? 7;
  const alongX = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]);
  const span = alongX ? Math.abs(to[0] - from[0]) : Math.abs(to[1] - from[1]);
  const start = alongX ? from[0] : from[1];
  let out = '';
  for (let t = 0; t <= span + 0.01; t += gap) {
    const a = alongX ? [start + t, from[1] - w / 2] : [from[0] - w / 2, start + t];
    const b = alongX ? [start + t, from[1] + w / 2] : [from[0] + w / 2, start + t];
    out += wire(P, [[a[0], a[1], z], [b[0], b[1], z]], { tone: opt.tone ?? 'lo' });
  }
  out += wire(P, [from, to], { tone: opt.tone ?? 'lo' });
  return out;
}

/** 面上的平行细线：波纹、瓦楞、垄沟、百叶，两端贴边 */
export function ribs(P, pl, z, opt = {}) {
  const count = opt.count ?? Math.max(3, Math.round(pl.w / (opt.gap ?? 7)));
  const along = opt.axis ?? 'x';
  let out = '';
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const a = along === 'x'
      ? [pl.x + pl.w * t, pl.y + (opt.inset ?? 0.8)]
      : [pl.x + (opt.inset ?? 0.8), pl.y + pl.d * t];
    const b = along === 'x'
      ? [pl.x + pl.w * t, pl.y + pl.d - (opt.inset ?? 0.8)]
      : [pl.x + pl.w - (opt.inset ?? 0.8), pl.y + pl.d * t];
    out += wire(P, [[a[0], a[1], z], [b[0], b[1], z]], { tone: opt.tone ?? 'faint' });
  }
  return out;
}

/** 面上的点阵：穿孔地砖、散热孔、门板排气 */
export function perforate(P, pl, z, opt = {}) {
  const cols = opt.cols ?? 6;
  const rows = opt.rows ?? 4;
  const pts = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = pl.x + (pl.w * (c + 0.5)) / cols;
      const y = pl.y + (pl.d * (r + 0.5)) / rows;
      pts.push(K.iso([x, y, z], P));
    }
  return K.dotsSvg(pts, { size: opt.size ?? 0.75, tone: opt.tone ?? 'lo', pulse: opt.pulse });
}

/** 立面上的三点刻度牌：代表铭牌，不写具体字 */
export function plate(P, x, y, z, w, opt = {}) {
  const h = opt.h ?? 5;
  let out = solid(P, plan(x, y, x + w, y + 0.6), z, h, { tone: 'faint', crease: 'none', bevel: 0.3 });
  for (let i = 0; i < 3; i++) {
    const zz = z + h * (0.28 + i * 0.2);
    out += wire(P, [[x + 1.4, y + 0.6, zz], [x + w - 1.4 - i * w * 0.18, y + 0.6, zz]], { tone: opt.tone ?? 'faint' });
  }
  return out;
}

/** 轮式底盘：四角轮盘 + 轴，供车辆、拖车复用 */
export function wheels(P, pl, z, r, opt = {}) {
  const pts = [
    [pl.x + r, pl.y + r], [pl.x + pl.w - r, pl.y + r],
    [pl.x + r, pl.y + pl.d - r], [pl.x + pl.w - r, pl.y + pl.d - r],
  ];
  let out = '';
  pts.forEach(([x, y]) => {
    out += disc(P, [x, y, z + r], r, 'x', { tone: opt.tone ?? 'lo' });
  });
  return out;
}

/** 支脚：底板四角的小圆柱，让站点看起来站在地上 */
export function feet(P, pl, z, opt = {}) {
  const inset = opt.inset ?? 10;
  const r = opt.r ?? 2.6;
  let out = '';
  for (const [x, y] of [[pl.x + inset, pl.y + inset], [pl.x + pl.w - inset, pl.y + inset],
    [pl.x + inset, pl.y + pl.d - inset], [pl.x + pl.w - inset, pl.y + pl.d - inset]])
    out += drum(P, x, y, r, z - (opt.h ?? 6), opt.h ?? 6, { tone: 'lo', crease: 'none' });
  return out;
}

/** 螺丝：极小的点 + 环，只在高细节档出现 */
export function screws(P, pl, z, opt = {}) {
  const inset = opt.inset ?? 5;
  const pts = [];
  for (const x of [pl.x + inset, pl.x + pl.w - inset])
    for (const y of [pl.y + inset, pl.y + pl.d - inset]) pts.push(K.iso([x, y, z], P));
  return K.dotsSvg(pts, { size: opt.size ?? 0.62, tone: opt.tone ?? 'lo' });
}

/** 地面水纹：几条贴边的淡线，两端收笔 */
export function waterRibs(P, pl, z, opt = {}) {
  const count = opt.count ?? 7;
  let out = '';
  for (let i = 0; i < count; i++) {
    const y = pl.y + pl.d * (0.12 + (i / count) * 0.78);
    const inset = (i % 3) * 6 + 4;
    const pts = [[pl.x + inset, y], [pl.x + pl.w - inset, y + (i % 2 ? 2 : -2)]]
      .map((p) => K.iso([p[0], p[1], z], P));
    out += K.fadeLineSvg(pts, { fade: [8, 8], tone: opt.tone ?? 'faint' });
  }
  return out;
}

/** 站点底座：10 个场景共用同一块承台，并排出现时尺度才一致 */
export function siteBase(S, opt = {}) {
  const P = S.P;
  const pl = SITE;
  let out = feet(P, pl, -9, { h: 9, r: 3.2, inset: 26 });
  out += solid(P, { x: pl.x, y: pl.y, w: pl.w, d: pl.d, r: pl.r }, -9, 9,
    { tone: 'lo', crease: 'faint', bevel: 2.6, halo: true });
  if (opt.groove !== false) out += groundRing(P, { x: pl.x + 7, y: pl.y + 7, w: pl.w - 14, d: pl.d - 14, r: pl.r - 6 }, 0, { tone: 'faint' });
  // 前沿刻度条：只在台面上刻，端点落在台面边缘
  const edge = pl.y + pl.d - 2;
  for (let x = pl.x + 14; x <= pl.x + pl.w - 14; x += 12) {
    const major = Math.round((x - pl.x - 14) / 12) % 5 === 0;
    out += wire(P, [[x, edge, 0], [x, edge - (major ? 5 : 2.6), 0]], { tone: major ? 'lo' : 'faint' });
  }
  if (S.detail >= 1) out += screws(P, { x: pl.x + 10, y: pl.y + 10, w: pl.w - 20, d: pl.d - 20 }, 0, { inset: 1.5 });
  S.under(out);
  return out;
}

/** 世界位移 → 屏幕位移，供 CSS 平移动画使用 */
export function stepOf(S, from, to) {
  const a = K.iso(from, S.P);
  const b = K.iso(to, S.P);
  return { dx: Math.round((b[0] - a[0]) * 10) / 10, dy: Math.round((b[1] - a[1]) * 10) / 10 };
}

/* 背景资料条
   图本身只画设备与关系，背景里的结构信息放在图下的信息条里：
   第一行是这套系统跑通的环节链，第二行是图里能认出的实体。
   这样既保留白板性，读者也能对上「背景里到底有哪些要素」。 */
export const RAIL_H = 76;

export function paintRail(host, spec = {}, meta = {}, size = 'md') {
  host.querySelectorAll('.pz-scene-rail').forEach(n => n.remove());

  const chain = meta.chain || [];
  if (!chain.length) return 0;

  const rail = document.createElement('div');
  rail.className = 'pz-scene-rail';

  const line = document.createElement('div');
  line.className = 'pz-scene-rail__chain';
  if (spec.caption) {
    const tag = document.createElement('span');
    tag.className = 'pz-scene-rail__tag';
    tag.textContent = spec.caption;
    line.append(tag);
  }
  chain.forEach((step, i) => {
    if (i) {
      const arrow = document.createElement('i');
      arrow.className = 'pz-scene-rail__arrow';
      line.append(arrow);
    }
    const cell = document.createElement('span');
    cell.className = 'pz-scene-rail__step';
    cell.style.setProperty('--i', i);
    cell.textContent = step;
    line.append(cell);
  });
  rail.append(line);

  const keys = size === 'sm' ? [] : (meta.keys || []);
  if (keys.length) {
    const row = document.createElement('div');
    row.className = 'pz-scene-rail__keys';
    keys.forEach(k => {
      const item = document.createElement('span');
      item.className = 'pz-scene-rail__key';
      const mark = document.createElement('em');
      mark.dataset.mark = k.mark || 'mid';
      item.append(mark, document.createTextNode(k.label));
      row.append(item);
    });
    rail.append(row);
  }

  host.append(rail);
  return RAIL_H;
}

// ── 任意方向的杆件 ───────────────────────────────────
// 等距内核只沿 z 挤出，塔腿、桁架、斜撑、吊臂都需要斜杆，这里按面法线单独上色。

function hullOf(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (const p of sorted.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

export function strut(P, a, b, w = 1.6, opt = {}) {
  const half = w / 2;
  const ring = (p) => [
    [p[0] - half, p[1] - half, p[2]], [p[0] + half, p[1] - half, p[2]],
    [p[0] + half, p[1] + half, p[2]], [p[0] - half, p[1] + half, p[2]],
  ];
  const world = [...ring(a), ...ring(b)];
  const flat = world.map((p) => K.iso(p, P));
  const [vx, vy] = K.towardViewer(P);
  const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const shadePaths = ['', '', '', ''];
  let topPath = '';
  for (const face of faces) {
    const p0 = world[face[0]];
    const p1 = world[face[1]];
    const p3 = world[face[3]];
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const v = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map((c) => c / len);
    const up = n[2] > 0.72;
    const towardSide = n[0] * vx + n[1] * vy;
    const facing = up ? towardSide > -0.25 : towardSide > 1e-6;
    if (!facing) continue;
    const d = K.pathOf(face.map((i) => flat[i]), true);
    if (up) { topPath += d; continue; }
    const lit = (n[0] * -0.7071 + n[1] * 0.7071 + 1) / 2;
    const bucket = Math.min(3, Math.max(0, Math.floor(lit * 4)));
    shadePaths[bucket] += d;
  }
  const body = `<path class="iso-fill" d="${K.pathOf(hullOf(flat), true)}"/>`
    + shadePaths.map((d, i) => (d ? `<path class="iso-shade" data-shade="${i}" d="${d}"/>` : '')).join('')
    + (topPath ? `<path class="iso-top" d="${topPath}"/>` : '');
  const edge = K.pathOf(hullOf(flat), true);
  return `<g class="iso-solid${opt.cls ? ' ' + opt.cls : ''}"${opt.lit ? ' data-lit=""' : ''}>${body}`
    + `<path class="iso-line iso-edge" data-tone="${opt.tone ?? 'mid'}" d="${edge}"/></g>`;
}
