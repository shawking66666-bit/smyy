// puzzle-v1 · charts/_check.js — 组件数据契约校验
// 只查「能不能画出来」，不查业务含义。同一套规则同时约束运行时传入的数据与库自带示例：
// assemble.core#validate 与 scan.mjs 都调这里，避免两套口径。

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isArr = Array.isArray;
const given = v => !(v == null || v === '' || (isArr(v) && v.length === 0));

const isPoint = p => isNum(p?.x) && isNum(p?.y);

// 只有「按序连线」的图要求 x 单调：散点/气泡是点云，顺序没有含义
const CONNECTED = new Set(['chart.line', 'chart.area', 'chart.areaStack']);

function checkSeriesPoints(points, at, err, connected = true) {
  if (!isArr(points) || !points.length) {
    err('POINTS_NOT_ARRAY', `${at}.points`, 'points 必须是非空数组');
    return;
  }
  if (connected && points.length < 2) err('POINTS_TOO_FEW', `${at}.points`, `至少要 2 个点才能连线，实际 ${points.length}`);
  let prev = -Infinity, mono = true, bad = 0;
  points.forEach((p, i) => {
    if (!isPoint(p)) { bad++; return; }
    if (p.x < prev) mono = false;
    prev = p.x;
    // 置信带是成对的，单边会出现无法闭合的填充路径
    if ((p.lo == null) !== (p.hi == null)) err('BAND_UNPAIRED', `${at}.points[${i}]`, 'lo / hi 必须成对出现');
    else if (p.lo != null && (!isNum(p.lo) || !isNum(p.hi))) err('BAND_NOT_FINITE', `${at}.points[${i}]`, 'lo / hi 必须是有限数值');
  });
  if (bad) err('POINT_NOT_FINITE', `${at}.points`, `${bad} 个点缺少有限数值的 x / y`);
  if (connected && !mono) err('X_NOT_MONOTONIC', `${at}.points`, 'x 必须单调递增，回折会被连成打结的线');
}

const FAMILY = {
  series(spec, err, meta) {
    if (!isArr(spec.series)) return err('SERIES_NOT_ARRAY', 'series', 'series 必须是数组');
    if (!spec.series.length) return err('SERIES_EMPTY', 'series', 'series 不能为空');
    const usesAxes = meta.id === 'chart.radar' || meta.id === 'chart.parallel';
    if (usesAxes && !isArr(spec.axes)) return err('AXES_NOT_ARRAY', 'axes', 'axes 必须是数组');
    const connected = CONNECTED.has(meta?.id);
    const firstPoints = spec.series[0]?.points;
    spec.series.forEach((se, i) => {
      const at = `series[${i}]`;
      if (!se || typeof se !== 'object') return err('SERIES_ITEM_INVALID', at, '每一项必须是对象');
      // 雷达 / 平行坐标走 axes + values，其余走 points
      if (usesAxes) {
        if (!isArr(se.values)) return err('VALUES_NOT_ARRAY', `${at}.values`, '需要 values 数组');
        if (se.values.length !== spec.axes.length) {
          err('AXIS_LENGTH_MISMATCH', `${at}.values`, `values 长度须等于 axes（${spec.axes.length}），实际 ${se.values.length}`);
        }
        if (!se.values.every(isNum)) err('VALUE_NOT_FINITE', `${at}.values`, 'values 只能含有限数值');
        return;
      }
      checkSeriesPoints(se.points, at, err, connected);
      if (connected && i > 0 && isArr(firstPoints) && isArr(se.points) &&
          (se.points.length !== firstPoints.length || se.points.some((p, j) => p?.x !== firstPoints[j]?.x))) {
        err('SERIES_X_MISMATCH', `${at}.points`, '各序列必须使用相同的 x 坐标，才能对齐图形和读数');
      }
    });
    if (spec.fit != null && (!isNum(spec.fit?.k) || !isNum(spec.fit?.b))) {
      err('FIT_INVALID', 'fit', 'fit 需要数值 k 与 b');
    }
    if (spec.residuals != null) {
      if (!isArr(spec.residuals)) err('RESIDUALS_NOT_ARRAY', 'residuals', 'residuals 必须是数组');
      else spec.residuals.forEach((r, i) => {
        if (!isNum(r?.x) || !isNum(r?.y)) err('RESIDUAL_NOT_FINITE', `residuals[${i}]`, '残差点需要有限数值的 x / y');
      });
    }
  },

  category(spec, err) {
    if (!isArr(spec.categories) || !spec.categories.length) return err('CATEGORIES_EMPTY', 'categories', 'categories 必须是非空数组');
    if (!isArr(spec.series) || !spec.series.length) return err('SERIES_EMPTY', 'series', 'series 必须是非空数组');
    spec.series.forEach((se, i) => {
      const at = `series[${i}].values`;
      if (!isArr(se?.values)) return err('VALUES_NOT_ARRAY', at, '需要 values 数组');
      // 长度不等会缺柱或错位，而且不会报错
      if (se.values.length !== spec.categories.length) {
        err('CATEGORY_LENGTH_MISMATCH', at, `长度须等于 categories（${spec.categories.length}），实际 ${se.values.length}`);
      }
      if (!se.values.every(isNum)) err('VALUE_NOT_FINITE', at, 'values 只能含有限数值');
    });
  },

  share(spec, err) {
    const pts = spec.series?.[0]?.points || spec.items;
    if (!isArr(pts) || !pts.length) return err('SHARE_EMPTY', 'series[0].points', '需要一个非空的 points（或 items）数组');
    pts.forEach((p, i) => {
      const v = p?.value ?? p?.y;
      if (!isNum(v) || v < 0) err('SHARE_VALUE_INVALID', `points[${i}]`, '扇区需要非负的有限数值');
      if (!given(p?.label)) err('SHARE_LABEL_MISSING', `points[${i}]`, '扇区需要 label，悬停读数与图例都靠它');
    });
    if (!pts.some(p => (p?.value ?? p?.y) > 0)) err('SHARE_TOTAL_ZERO', 'series[0].points', '至少一个扇区的数值须大于零');
  },

  matrix(spec, err) {
    const { x_labels: xl, y_labels: yl, values: vs } = spec;
    if (!isArr(xl) || !xl.length) err('X_LABELS_EMPTY', 'x_labels', 'x_labels 必须是非空数组');
    if (!isArr(yl) || !yl.length) err('Y_LABELS_EMPTY', 'y_labels', 'y_labels 必须是非空数组');
    if (!isArr(vs) || !vs.length) return err('VALUES_NOT_ARRAY', 'values', 'values 必须是二维数组');
    if (isArr(yl) && vs.length !== yl.length) err('MATRIX_ROW_MISMATCH', 'values', `行数须等于 y_labels（${yl.length}），实际 ${vs.length}`);
    vs.forEach((row, i) => {
      if (!isArr(row)) return err('MATRIX_ROW_NOT_ARRAY', `values[${i}]`, '每一行必须是数组');
      if (isArr(xl) && row.length !== xl.length) err('MATRIX_COL_MISMATCH', `values[${i}]`, `列数须等于 x_labels（${xl.length}），实际 ${row.length}`);
      // 缺值用 null 占位是合法的，只挡字符串之类的错类型
      if (!row.every(v => v == null || isNum(v))) err('MATRIX_VALUE_INVALID', `values[${i}]`, '格值只能是数值或 null');
    });
  },

  grid(spec, err) {
    if (!isNum(spec.nx) || !isNum(spec.ny)) return err('GRID_SIZE_INVALID', 'nx/ny', 'nx 与 ny 必须是数值');
    if (!isArr(spec.values)) return err('VALUES_NOT_ARRAY', 'values', 'values 必须是一维数组（行主序）');
    const need = spec.nx * spec.ny;
    if (spec.values.length !== need) {
      err('GRID_LENGTH_MISMATCH', 'values', `长度须正好 nx × ny = ${need}，实际 ${spec.values.length}，少一个就整体错行`);
    }
  },

  distribution(spec, err) {
    if (!isArr(spec.series) || !spec.series.length) return err('SERIES_EMPTY', 'series', 'series 必须是非空数组');
    spec.series.forEach((se, i) => {
      const p = se?.points?.[0];
      const at = `series[${i}].points[0]`;
      if (!p) return err('BOX_MISSING', at, '每组需要一个五数概括对象');
      ['min', 'q1', 'med', 'q3', 'max'].forEach(k => {
        if (!isNum(p[k])) err('BOX_FIELD_NOT_FINITE', `${at}.${k}`, `${k} 必须是数值`);
      });
      if (isNum(p.min) && isNum(p.max) && p.min > p.max) err('BOX_INVERTED', at, 'min 不能大于 max');
      if (isNum(p.q1) && isNum(p.q3) && p.q1 > p.q3) err('BOX_INVERTED', at, 'q1 不能大于 q3');
      if (p.outliers != null && (!isArr(p.outliers) || !p.outliers.every(isNum))) {
        err('OUTLIERS_INVALID', `${at}.outliers`, 'outliers 必须是数值数组');
      }
    });
  },

  bridge(spec, err) {
    if (!isArr(spec.items) || !spec.items.length) return err('ITEMS_EMPTY', 'items', 'items 必须是非空数组');
    if (spec.items.length < 3) err('ITEMS_TOO_FEW', 'items', `瀑布至少 3 项（起点 / 增减 / 终点），实际 ${spec.items.length}`);
    spec.items.forEach((it, i) => {
      if (!isNum(it?.value)) err('ITEM_VALUE_INVALID', `items[${i}].value`, '每项需要有限数值 value');
      if (!given(it?.label)) err('ITEM_LABEL_MISSING', `items[${i}].label`, '每项需要 label');
    });
  },

  flow(spec, err) {
    if (!isArr(spec.nodes) || !spec.nodes.length) return err('NODES_EMPTY', 'nodes', 'nodes 必须是非空数组');
    if (!isArr(spec.links) || !spec.links.length) return err('LINKS_EMPTY', 'links', 'links 必须是非空数组');
    const ids = new Set();
    spec.nodes.forEach((n, i) => {
      if (!given(n?.id)) err('NODE_ID_MISSING', `nodes[${i}].id`, '节点需要 id');
      else if (ids.has(n.id)) err('NODE_ID_DUPLICATE', `nodes[${i}].id`, `节点 id「${n.id}」重复`);
      else ids.add(n.id);
    });
    spec.links.forEach((l, i) => {
      if (!ids.has(l?.from)) err('LINK_FROM_UNKNOWN', `links[${i}].from`, `from「${l?.from}」不是已声明的节点`);
      if (!ids.has(l?.to)) err('LINK_TO_UNKNOWN', `links[${i}].to`, `to「${l?.to}」不是已声明的节点`);
      if (!isNum(l?.value) || l.value <= 0) err('LINK_VALUE_INVALID', `links[${i}].value`, '流量 value 必须是正数');
    });
  },

  graph(spec, err) {
    if (!isArr(spec.nodes) || !spec.nodes.length) return err('NODES_EMPTY', 'nodes', 'nodes 必须是非空数组');
    const ids = new Set();
    spec.nodes.forEach((n, i) => {
      if (!given(n?.id)) err('NODE_ID_MISSING', `nodes[${i}].id`, '节点需要 id');
      else ids.add(n.id);
      // x / y 可缺省（自动排布），给了就必须是数值
      if ((n?.x != null && !isNum(n.x)) || (n?.y != null && !isNum(n.y))) {
        err('NODE_XY_INVALID', `nodes[${i}]`, 'x / y 要么都不给，要么都是数值');
      }
    });
    if (!isArr(spec.links)) return err('LINKS_NOT_ARRAY', 'links', 'links 必须是数组');
    spec.links.forEach((l, i) => {
      if (!ids.has(l?.from)) err('LINK_FROM_UNKNOWN', `links[${i}].from`, `from「${l?.from}」不是已声明的节点`);
      if (!ids.has(l?.to)) err('LINK_TO_UNKNOWN', `links[${i}].to`, `to「${l?.to}」不是已声明的节点`);
    });
  },

  interval(spec, err) {
    if (!isArr(spec.lanes) || !spec.lanes.length) return err('LANES_EMPTY', 'lanes', 'lanes 必须是非空数组');
    if (!isArr(spec.bars) || !spec.bars.length) return err('BARS_EMPTY', 'bars', 'bars 必须是非空数组');
    const laneIds = spec.lanes.map((l, i) => (l?.id ?? i));
    spec.bars.forEach((b, i) => {
      if (!laneIds.includes(b?.lane)) err('BAR_LANE_UNKNOWN', `bars[${i}].lane`, `lane「${b?.lane}」不在 lanes 里，这根条不会画出来`);
      if (!isNum(b?.start) || !isNum(b?.end)) err('BAR_RANGE_INVALID', `bars[${i}]`, 'start / end 必须是数值');
      else if (b.end < b.start) err('BAR_RANGE_INVERTED', `bars[${i}]`, 'end 不能小于 start');
    });
  },

  hierarchy(spec, err) {
    if (!isArr(spec.children) || !spec.children.length) return err('CHILDREN_EMPTY', 'children', 'children 必须是非空数组');
    spec.children.forEach((c, i) => {
      if (!isNum(c?.value) || c.value < 0) err('CHILD_VALUE_INVALID', `children[${i}].value`, '需要非负数值 value');
    });
  },

  stage(spec, err) {
    if (!isArr(spec.steps) || !spec.steps.length) return err('STEPS_EMPTY', 'steps', 'steps 必须是非空数组');
    spec.steps.forEach((s, i) => {
      if (!isNum(s?.value)) err('STEP_VALUE_INVALID', `steps[${i}].value`, '需要有限数值 value');
    });
  },

  scalar(spec, err) {
    if (!isNum(spec.value)) err('SCALAR_VALUE_INVALID', 'value', 'value 必须是数值');
    if (spec.min != null && !isNum(spec.min)) err('SCALAR_RANGE_INVALID', 'min', 'min 必须是数值');
    if (spec.max != null && !isNum(spec.max)) err('SCALAR_RANGE_INVALID', 'max', 'max 必须是数值');
    if (isNum(spec.min) && isNum(spec.max) && spec.min >= spec.max) err('SCALAR_RANGE_INVALID', 'min/max', 'min 必须小于 max');
  },
};

// limits 里有的键不是数组名（gauge 的 value 是标量），长度取不到就跳过
function checkLimits(spec, meta, err) {
  const limits = meta.limits || {};
  const lengthOf = (k) => {
    if (k === 'points') return isArr(spec.series)
      ? Math.max(0, ...spec.series.map(se => (se?.points || se?.values || []).length))
      : null;
    if (k === 'groups') return isArr(spec.series) ? spec.series.length : null;
    if (Array.isArray(spec[k])) return spec[k].length;
    return null;
  };
  for (const [k, range] of Object.entries(limits)) {
    if (k === 'value' || !Array.isArray(range)) continue;
    const [lo, hi] = range;
    if (spec.type === 'chart.line' && k === 'points' && isArr(spec.series)) {
      spec.series.forEach((series, i) => {
        const n = series?.points?.length;
        if (isArr(series?.points) && (n < lo || n > hi)) {
          err('LIMIT_EXCEEDED', `series[${i}].points`, `points 数量应在 ${lo}–${hi}，实际 ${n}`);
        }
      });
      continue;
    }
    const n = lengthOf(k);
    if (n == null) continue;
    if (n < lo || n > hi) err('LIMIT_EXCEEDED', k, `${k} 数量应在 ${lo}–${hi}，实际 ${n}`);
  }
}

// 返回 { ok, errors }。meta 缺失时只做「有没有」的浅检查，并明确告知校验被跳过。
export function checkWidget(spec, meta) {
  const errors = [];
  const err = (code, field, message) => errors.push({ code, field, message });
  if (!spec || typeof spec !== 'object') {
    return { ok: false, errors: [{ code: 'WIDGET_NOT_OBJECT', field: '', message: '组件 spec 必须是对象' }] };
  }
  if (!meta) return { ok: true, errors, skipped: true };

  (meta.req || []).forEach(k => {
    if (!given(spec[k])) err('MISSING_REQ', k, `缺少必填字段 ${k}`);
  });
  // 缺字段就不再往结构里猜，否则会一次报出十几条噪声
  if (errors.length) return { ok: false, errors };

  checkLimits(spec, meta, err);
  const fam = FAMILY[meta.family];
  if (fam) fam(spec, err, meta);
  return { ok: errors.length === 0, errors };
}

export default checkWidget;
