/* 模型计算层：纯函数，禁止触碰 DOM、禁止 Math.random()、禁止依赖系统时钟。
 * 同时支持浏览器（globalThis.CaseModel）与 Node 独立验算（verify-model.mjs）。
 */
globalThis.CaseModel = (() => {
  function getScenario(data, id) {
    return (data.scenarios || []).find(s => s.id === id) || data.scenarios[0];
  }

  function evaluatePoint(data, state, axisVal) {
    const sc = getScenario(data, state.scenario);
    const boost = state.extra ? 1.2 : 1.0;
    const x = Number(axisVal);
    const p = Number(state.param2);
    // TODO_DEMO 替换为本题真实数学公式
    const baseline = 12 * Math.sin(x * 0.45) + 18;
    const current = baseline * (0.65 + 0.25 * p) * sc.factor / boost;
    const margin = Math.max(0, 30 - current);
    return { axis: x, baseline, current, margin };
  }

  function derive(data, state) {
    const [lo, hi] = (data.meta && data.meta.driverRange) || [0, 10, 0.1];
    const point = evaluatePoint(data, state, state.axis);
    const curve = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const a = lo + (hi - lo) * i / steps;
      curve.push(evaluatePoint(data, state, a));
    }
    const items = [
      { id: 'item1', label: '分项甲', baseline: point.baseline * 0.45, value: point.current * 0.45 },
      { id: 'item2', label: '分项乙', baseline: point.baseline * 0.35, value: point.current * 0.35 },
      { id: 'item3', label: '分项丙', baseline: point.baseline * 0.20, value: point.current * 0.20 },
    ];
    return {
      point,
      curve,
      items,
      kpis: [
        { label: '核心响应', value: point.current, unit: data.meta.rightUnit || '' },
        { label: '基准参考', value: point.baseline, unit: data.meta.rightUnit || '' },
        { label: '安全裕度', value: point.margin, unit: data.meta.rightUnit || '' },
      ],
    };
  }

  return { evaluatePoint, derive };
})();
