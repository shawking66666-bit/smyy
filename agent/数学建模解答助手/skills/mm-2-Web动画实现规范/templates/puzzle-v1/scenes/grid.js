// puzzle-v1 · scenes/grid.js — 电网
// 远山脚下的两基铁塔把高压送进站内：主变、母线构架、控制房、配电线。
// 只画设备与接线关系，不带任何题面文字与数值，可安全作为背景板。

import { stage, siteBase, paintRail, solid, strut, drum, disc, wire, sagWire, railing, ribs, plate, groundRing } from './_scene.js';

export const meta = {
  id: 'scene.grid',
  label: '电网',
  family: 'scene',
  summary: '输电铁塔与变电站，高压进站后经主变降到配网',
  req: [],
  opt: {
    flow: 'false 时关掉导线上的流动虚线',
    paused: 'true 时整体静止，适合截图'
  },
  limits: {},
  sizes: {
    sm: '铁塔去掉交叉斜材，站内只留一台主变',
    md: '完整铁塔与站内构架',
    lg: '加二次设备柜与站内巡视小道',
    xl: '同 lg，补全绝缘子串与接地引线'
  },
  chain: ['发电', '升压', '输电', '降压', '配电', '负荷'],
  keys: [
    { label: '铁塔与导线：输电走廊', mark: 'line' },
    { label: '主变：高压降到配网电压', mark: 'lit' },
    { label: '母线构架：汇流与分配', mark: 'mid' },
    { label: '控制房：保护与计量', mark: 'mid' }
  ],
  interact: [],
  pitfalls: ['这是背景资料板，不要往里塞数据；要出数据请换 chart.*', '环节链只写行业里的通用环节，不要写题面里的具体编号'],
  example: { type: 'scene.grid', caption: '电力从电厂到负荷的路径' }
};

// 一基铁塔：基础墩、四条斜腿、四层横材与交叉斜材、三层横担、绝缘子
function tower(S, x, y, h, opt = {}) {
  const P = S.P;
  const base = opt.base ?? 16;
  const top = opt.top ?? 5.2;
  const detail = S.detail;
  let out = solid(P, { x: x - base - 5, y: y - base - 5, w: (base + 5) * 2, d: (base + 5) * 2, r: 3 }, 0, 2.2,
    { tone: 'lo', bevel: 0.7 });
  const half = (t) => base + (top - base) * t;
  const corners = (t) => {
    const b = half(t);
    return [[x - b, y - b], [x + b, y - b], [x + b, y + b], [x - b, y + b]];
  };
  const z0 = 2.2;
  const levels = detail >= 2 ? 5 : detail >= 1 ? 4 : 3;
  // 四条腿
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
    out += strut(P, [x + sx * base, y + sy * base, z0], [x + sx * top, y + sy * top, h], 1.9, { tone: 'mid' });
  // 横材与斜材
  for (let i = 0; i <= levels; i++) {
    const t = i / levels;
    const z = z0 + (h - z0) * t;
    const cs = corners(t);
    for (let k = 0; k < 4; k++) {
      const a = cs[k];
      const b = cs[(k + 1) % 4];
      out += strut(P, [a[0], a[1], z], [b[0], b[1], z], i === 0 ? 1.4 : 0.85, { tone: 'lo' });
    }
    if (detail >= 1 && i < levels) {
      const t2 = (i + 1) / levels;
      const z2 = z0 + (h - z0) * t2;
      const cs2 = corners(t2);
      for (let k = 0; k < 4; k++) {
        if (k === 3 && detail < 2) continue;
        const a = cs[k];
        const b = cs2[(k + 1) % 4];
        out += strut(P, [a[0], a[1], z], [b[0], b[1], z2], 0.62, { tone: 'lo' });
      }
    }
  }
  // 横担：三层，逐层收短
  (opt.arms ?? [24, 20, 15]).forEach((len, i) => {
    const z = h - i * 15;
    for (const dir of [-1, 1]) {
      const tip = [x + dir * len, y, z];
      out += strut(P, [x + dir * top * 0.8, y, z + 3], tip, 1.3, { tone: 'mid' });
      out += strut(P, [x + dir * top * 0.8, y, z - 5], tip, 1.1, { tone: 'mid' });
      out += strut(P, [x + dir * top * 0.8, y, z - 5], [x + dir * top * 0.8, y, z + 3], 1, { tone: 'lo' });
      // 绝缘子串：三只小鼓
      const count = S.detail >= 2 ? 3 : 2;
      for (let k = 0; k < count; k++)
        out += drum(P, tip[0], tip[1], 1.8, z - 6 - k * 3.2, 1.6, { tone: 'hi', crease: 'none' });
    }
  });
  // 塔顶地线支架
  out += strut(P, [x, y, h], [x, y, h + 12], 1.2, { tone: 'mid' });
  out += strut(P, [x, y, h + 12], [x - 7, y, h + 9], 0.8, { tone: 'lo' });
  out += strut(P, [x, y, h + 12], [x + 7, y, h + 9], 0.8, { tone: 'lo' });
  return out;
}

// 主变：本体、散热片、套管、油枕
function transformer(S, x, y) {
  const P = S.P;
  let out = solid(P, { x, y, w: 30, d: 20, r: 1.5 }, 2.2, 20, { tone: 'hi', bevel: 0.9 });
  out += ribs(P, { x: x + 3, y: y + 3, w: 24, d: 14 }, 22.2, { count: 7, axis: 'x', tone: 'faint' });
  // 散热器：本体右侧一排薄片
  for (let i = 0; i < 5; i++)
    out += solid(P, { x: x + 30.5, y: y + 2 + i * 2.9, w: 6, d: 1.4, r: 0 }, 4, 16, { tone: 'mid', crease: 'none' });
  // 套管
  [[x + 7, y + 6], [x + 15, y + 6], [x + 23, y + 6]].forEach(([bx, by], i) => {
    const hh = 9 - i * 0.8;
    out += drum(P, bx, by, 1.7, 22.2, hh, { tone: 'mid', crease: 'none' });
    out += drum(P, bx, by, 2.6, 22.2, 2, { tone: 'lo', crease: 'none' });
  });
  // 油枕
  out += drum(P, x + 15, y - 3.6, 2.2, 24, 12, { tone: 'lo', crease: 'none' });
  out += solid(P, { x: x + 6, y: y + 17, w: 12, d: 3, r: 0.6 }, 2.2, 2.4, { tone: 'lo' });
  return out;
}

export default function drawGrid(g, o) {
  const rail = paintRail(o.host, o.spec, meta, o.size);
  const S = stage(o, { box: { x: -10, y: -10, w: 600, d: 260, h: 158 }, reserve: rail });
  const P = S.P;
  siteBase(S);

  // 站前道路：贴前缘的一条带，压住构图底部
  S.under(solid(P, { x: 18, y: 264, w: 584, d: 22, r: 2 }, 0.2, 0.6, { tone: 'faint', crease: 'none', flat: true }));
  S.under(wire(P, [[26, 275, 0.9], [594, 275, 0.9]], { tone: 'faint', dashed: true }));

  // 站区地坪
  S.under(solid(P, { x: 248, y: 162, w: 208, d: 122, r: 6 }, 0, 1.4, { tone: 'faint', crease: 'none' }));
  S.under(groundRing(P, { x: 248, y: 162, w: 208, d: 122, r: 6 }, 1.6, { tone: 'lo' }));

  // 远景：两基铁塔与档距内的导线
  S.put(tower(S, 95, 62, 142, { base: 17, arms: [26, 21, 16] }), [95, 62, 0]);
  S.put(tower(S, 398, 98, 128, { base: 15, arms: [23, 18, 14] }), [398, 98, 0]);

  const spans = [
    [[121, 62, 142], [375, 98, 128]],
    [[69, 62, 142], [421, 98, 128]],
    [[121, 62, 127], [375, 98, 113]],
    [[95, 62, 154], [398, 98, 140]],
  ];
  spans.forEach(([a, b], i) => {
    S.putBack(sagWire(P, a, b, 22, { flow: i < 2, tone: i === 3 ? 'faint' : 'lo' }));
  });

  // 站内主变两台：站内唯一被点亮的设备
  S.put(transformer(S, 268, 176), [268, 176, 0]);
  S.put(transformer(S, 316, 196), [316, 196, 0]);

  // 母线构架：两柱一梁，梁下挂三串绝缘子
  const gx = 424;
  let gantry = solid(P, { x: gx, y: 176, w: 5, d: 4, r: 1 }, 1.4, 40, { tone: 'mid' });
  gantry += solid(P, { x: gx, y: 236, w: 5, d: 4, r: 1 }, 1.4, 40, { tone: 'mid' });
  gantry += strut(P, [gx + 2.5, 174, 41.4], [gx + 2.5, 242, 41.4], 2.6, { tone: 'mid' });
  for (let i = 0; i < 3; i++) {
    const yy = 186 + i * 21;
    gantry += drum(P, gx + 2.5, yy, 1.6, 30, 7, { tone: 'hi', crease: 'none' });
    gantry += drum(P, gx + 2.5, yy, 2.2, 29.4, 1.6, { tone: 'lo', crease: 'none' });
  }
  gantry += plate(P, gx + 6, 174, 12, 10);
  S.put(gantry, [gx, 200, 0]);

  // 控制房：带出檐、门、百叶与铭牌
  let hut = solid(P, { x: 256, y: 232, w: 48, d: 26, r: 2 }, 1.4, 19, { tone: 'hi', bevel: 0.9 });
  hut += solid(P, { x: 253, y: 229, w: 54, d: 32, r: 2 }, 20.4, 2.6, { tone: 'mid', bevel: 0.5 });
  hut += solid(P, { x: 262, y: 257.6, w: 13, d: 1, r: 0.4 }, 2, 13, { tone: 'lo', crease: 'none' });
  const knob = S.screen([273, 258.8, 10]);
  hut += `<circle class="iso-hub" cx="${knob[0].toFixed(1)}" cy="${knob[1].toFixed(1)}" r="1.1"/>`;
  for (let x = 300; x <= 316; x += 3.4)
    hut += wire(P, [[x, 258.2, 6], [x, 258.2, 15]], { tone: 'faint' });
  hut += plate(P, 282, 258.1, 9, 14);
  S.put(hut, [256, 232, 0]);

  // 站区围栏：只沿两条远边，不挡设备
  S.put(railing(P, [250, 165], [450, 165], 1.4, { h: 10, gap: 20, tone: 'lo' })
    + railing(P, [250, 165], [250, 280], 1.4, { h: 10, gap: 20, tone: 'lo' }), [250, 165, 0]);

  // 配电杆：双杆、两层横担、杆上变压器
  const px = 108;
  const py = 226;
  let feeder = drum(P, px, py, 2.6, 0, 78, { tone: 'mid', crease: 'none' });
  feeder += drum(P, px + 10, py, 2.6, 0, 78, { tone: 'mid', crease: 'none' });
  for (const dz of [66, 52]) {
    feeder += strut(P, [px - 6, py, dz], [px + 16, py, dz], 1.6, { tone: 'mid' });
    for (let i = 0; i < 3; i++)
      feeder += drum(P, px - 5 + i * 8, py, 1.3, dz + 0.6, 3.4, { tone: 'hi', crease: 'none' });
  }
  feeder += solid(P, { x: px + 11, y: py + 2, w: 10, d: 9, r: 1 }, 42, 11, { tone: 'hi' });
  feeder += drum(P, px + 16, py + 6.5, 1.1, 53, 5, { tone: 'mid', crease: 'none' });
  feeder += groundRing(P, { x: px - 8, y: py - 8, w: 28, d: 18, r: 2 }, 0, { tone: 'faint' });
  S.put(feeder, [px, py, 0]);

  // 配电线：杆塔横担 → 站内构架，沿路边走，不穿设备
  const feeders = [
    [[px - 2, py, 66], [gx + 2.5, 186, 31]],
    [[px + 6, py, 66], [gx + 2.5, 207, 31]],
    [[px + 13, py, 52], [gx + 2.5, 228, 31]],
  ];
  feeders.forEach(([a, b]) => S.put(sagWire(P, a, b, 10, { tone: 'lo', flow: S.detail >= 1 }), [a[0], a[1], a[2]]));

  // 电缆盘:站前空地堆放的三只盘，给场地一点尺度参照
  let drums = '';
  [[36, 200], [58, 216], [40, 226]].forEach(([dx, dy], i) => {
    drums += disc(P, [dx, dy, 9], 9, 'x', { tone: 'mid' });
    drums += disc(P, [dx + 12, dy, 9], 9, 'x', { tone: 'mid' });
    drums += strut(P, [dx, dy, 9], [dx + 12, dy, 9], 2.2, { tone: 'lo' });
  });
  S.put(drums, [40, 215, 0]);

  // 两丛低矮灌木，压住远角
  [[46, 40], [548, 58]].forEach(([bx, by]) => {
    let bush = drum(P, bx, by, 1.2, 0, 9, { tone: 'lo', crease: 'none' });
    bush += drum(P, bx, by, 8, 8, 7, { tone: 'mid', crease: 'none' });
    bush += drum(P, bx, by, 5.4, 15, 6, { tone: 'mid', crease: 'none' });
    bush += drum(P, bx, by, 3, 20.5, 4, { tone: 'lo', crease: 'none' });
    S.put(bush, [bx, by, 0]);
  });

  // 站前接地扁铁：地坪上的浅槽，两端落在设备基础
  S.under(wire(P, [[283, 200, 1.5], [283, 230, 1.5], [260, 230, 1.5]], { tone: 'faint' }));

  // 强调：主变顶上的运行指示点，全图唯一会呼吸的元素
  const led = S.screen([283, 176, 27]);
  S.put(`<circle class="pz-iso__pulse" cx="${led[0].toFixed(1)}" cy="${led[1].toFixed(1)}" r="2.8" fill="#12a594"/>`, [283, 176, 27]);

  S.finish(g);
}
