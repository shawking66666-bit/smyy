/* 纯函数模型层。
   规则：只吃 (data, state)，只吐结果。不许碰 DOM、不许读 Date / performance、不许随机。
   同一组输入必须得到同一组输出，这样才能被 verify-model.mjs 单独复算。
   TODO_DEMO 把 derive 里的占位换成本题的公式与派生量。 */
globalThis.CaseModel = (() => {
  /* 占位：线性响应。换成题目里真实的映射关系 */
  function derive(data, state) {
    const span = data.span || [0, 1];
    const lo = span[0], hi = span[1];
    const t = Math.min(hi, Math.max(lo, state.axis));
    const u = hi === lo ? 0 : (t - lo) / (hi - lo);

    const curve = [];
    for (let i = 0; i <= 60; i++) {
      const x = lo + (hi - lo) * i / 60;
      curve.push({ t: x, v: data.base * (1 + (x - lo) / (hi - lo)) });
    }

    return {
      t, u,
      curve,
      marker: { t, v: data.base * (1 + u) },
      readout: { value: data.base * (1 + u), progress: u },
    };
  }

  return { derive };
})();
