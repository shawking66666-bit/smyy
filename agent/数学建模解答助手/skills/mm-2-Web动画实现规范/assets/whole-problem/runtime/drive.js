/* S2Drive · 连续驱动内核（与图形无关）
 *
 * 只负责"把驱动量往前推"和"把目标值逼近"，不关心画什么。
 * 渲染逻辑写在 scene.js 的 tick / update 里，由调用方传入。
 *
 * 三条约定：
 *   1. loop 的 tick 只改会变的属性，不重建整图（重建走 render）。
 *   2. follow 用与帧率无关的指数逼近，禁止手写 x += (t-x)*0.1。
 *   3. reduced 为真时不做缓动，但照样重算 —— 低动效不等于不更新。
 */
globalThis.S2Drive = (() => {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  /* 与帧率无关的指数逼近平滑系数；k 越大越快 */
  function factor(dt, k) {
    if (dt <= 0) return 0;
    return 1 - Math.exp(-dt * Math.max(0.001, k));
  }

  function ease(current, target, dt, k = 8) {
    return current + (target - current) * factor(dt, k);
  }

  /* 自动推进：驱动量按 speed（单位/秒）单调前进，可选回卷 */
  function loop(options) {
    const opt = options || {};
    const speed = typeof opt.speed === 'number' ? opt.speed : 1;
    const get = typeof opt.get === 'function' ? opt.get : null;
    const set = typeof opt.set === 'function' ? opt.set : null;
    if (!get || !set) throw new Error('S2Drive.loop 需要 get 与 set');

    let raf = 0;
    let last = 0;
    let running = false;

    function frame(ts) {
      if (!running) return;
      const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
      last = ts;
      if (dt > 0) {
        const next = get() + dt * speed;
        set(opt.wrap ? opt.wrap(next) : next);
      }
      if (typeof opt.tick === 'function') opt.tick(dt);
      raf = requestAnimationFrame(frame);
    }

    return {
      play() {
        if (running) return;
        running = true;
        last = 0;
        raf = requestAnimationFrame(frame);
      },
      pause() {
        running = false;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      },
      get running() { return running; },
      dispose() { this.pause(); },
    };
  }

  /* 目标趋近：把某个状态量平滑拉向目标，每帧回调 */
  function follow(options) {
    const opt = options || {};
    const k = typeof opt.k === 'number' ? opt.k : 8;
    const reduced = typeof opt.reduced === 'function' ? opt.reduced : () => false;
    const read = typeof opt.read === 'function' ? opt.read : null;
    const write = typeof opt.write === 'function' ? opt.write : null;
    if (!read || !write) throw new Error('S2Drive.follow 需要 read 与 write');

    let target = read();
    let raf = 0;
    let last = 0;
    let alive = false;

    function frame(ts) {
      if (!alive) return;
      const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
      last = ts;
      const current = read();
      const next = reduced() ? target : ease(current, target, dt, k);
      const settled = Math.abs(target - next) < 1e-5;
      write(settled ? target : next);
      if (typeof opt.tick === 'function') opt.tick(dt);
      if (settled) { alive = false; raf = 0; return; }
      raf = requestAnimationFrame(frame);
    }

    return {
      to(value) {
        target = value;
        if (alive) return;
        alive = true;
        last = 0;
        raf = requestAnimationFrame(frame);
      },
      settle() {
        write(target);
        if (typeof opt.tick === 'function') opt.tick(0);
      },
      dispose() {
        alive = false;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      },
    };
  }

  /* 把 0–1 的归一化进度映射到区间内，用于滑块与驱动量互转 */
  function lerp(a, b, t) { return a + (b - a) * Math.max(0, Math.min(1, t)); }
  function inverse(a, b, v) { return b === a ? 0 : Math.max(0, Math.min(1, (v - a) / (b - a))); }

  return { ease, factor, loop, follow, lerp, inverse, now };
})();
