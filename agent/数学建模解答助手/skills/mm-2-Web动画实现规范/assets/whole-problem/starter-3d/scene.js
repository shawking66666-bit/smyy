/* 三维与二维降级渲染层：只认 (data, state, result)，禁止在这里重算业务公式。 */
globalThis.CaseScene = (() => {
  function mount(host, labelHost, data) {
    let stage = null;
    const objs = {};

    if (typeof S2Stage3D !== 'undefined') {
      stage = S2Stage3D.mountSafe(host, labelHost, {
        angle: 0.62,
        pitch: 0.64,
        halfSize: 25,
        target: [0, 4, 0],
      });
    }

    if (stage) {
      stage.addPlinth(56, 36, { grid: true, divisions: 20 });

      // TODO_DEMO 替换为本题的真实三维几何体（使用 stage.box / cylinder / sphere / surface / line）
      objs.baseBar = stage.box(10, 6, 10, { color: 0x75d0c4, x: -10, y: 3, z: 0, edge: true });
      objs.mainBar = stage.box(10, 8, 10, { color: 0x12a594, x: 2, y: 4, z: 0, edge: true });
      objs.marginRing = stage.cylinder(4, 4, 2, { color: 0xe0a04a, x: 14, y: 1, z: 0 });
      objs.linkLine = stage.line([[-10, 6, 0], [2, 8, 0], [14, 2, 0]], { color: 0xe0a04a, dashed: true });

      // TODO_DEMO sceneObject 须与 demo.json scene.objects 中的对象名一致（至少 3 个）
      stage.addLabel('obj1', 'TODO_DEMO_OBJ1', [-10, 8, 0], { sceneObject: 'TODO_DEMO_OBJ1' });
      stage.addLabel('obj2', 'TODO_DEMO_OBJ2', [2, 10, 0], { className: 'accent-label', sceneObject: 'TODO_DEMO_OBJ2' });
      stage.addLabel('obj3', 'TODO_DEMO_OBJ3', [14, 5, 0], { className: 'warm-label', sceneObject: 'TODO_DEMO_OBJ3' });
      stage.addLabel('obj4', '参考地台', [0, 0.5, 16], { className: 'dim-label', sceneObject: 'TODO_DEMO_OBJ4' });
    }

    function update(state, result) {
      if (stage) {
        const bH = Math.max(0.4, result.point.baseline * 0.35);
        const cH = Math.max(0.4, result.point.current * 0.35);
        const mH = Math.max(0.4, result.point.margin * 0.35);
        objs.baseBar.scale.y = bH / 6;
        objs.baseBar.position.y = bH / 2;
        objs.mainBar.scale.y = cH / 8;
        objs.mainBar.position.y = cH / 2;
        objs.marginRing.scale.y = mH / 2;
        objs.marginRing.position.y = mH / 2;
        stage.updateLine(objs.linkLine, [[-10, bH, 0], [2, cH, 0], [14, mH, 0]]);
        stage.setLabel('obj1', `基准 ${result.point.baseline.toFixed(1)}`, [-10, bH + 2.2, 0], true);
        stage.setLabel('obj2', `当前 ${result.point.current.toFixed(1)}`, [2, cH + 2.2, 0], true);
        stage.setLabel('obj3', `裕度 ${result.point.margin.toFixed(1)}`, [14, mH + 2.2, 0], true);
        stage.setView({ pitch: state.altView ? 0.96 : 0.64 });
      }
      renderFallback(state, result);
    }

    function renderFallback(state, result) {
      const svg = document.getElementById('fallback-scene');
      if (!svg || document.getElementById('fallback')?.hidden) return;
      const bH = Math.min(240, Math.max(12, result.point.baseline * 6));
      const cH = Math.min(240, Math.max(12, result.point.current * 6));
      const mH = Math.min(240, Math.max(12, result.point.margin * 6));
      svg.innerHTML = `
        <rect width="760" height="440" fill="#def4f0"/>
        <rect data-scene-object="TODO_DEMO_OBJ1" x="140" y="${340 - bH}" width="110" height="${bH}" rx="6" fill="#75d0c4"/>
        <rect data-scene-object="TODO_DEMO_OBJ2" x="325" y="${340 - cH}" width="110" height="${cH}" rx="6" fill="#12a594"/>
        <rect data-scene-object="TODO_DEMO_OBJ3" x="510" y="${340 - mH}" width="110" height="${mH}" rx="6" fill="#e0a04a"/>
        <line data-scene-object="TODO_DEMO_OBJ4" x1="80" y1="340" x2="680" y2="340" stroke="#0b6e68" stroke-width="2"/>
        <text x="195" y="370" text-anchor="middle" font-size="13" fill="#0b6e68">基准 ${result.point.baseline.toFixed(1)}</text>
        <text x="380" y="370" text-anchor="middle" font-size="13" fill="#0b6e68">当前 ${result.point.current.toFixed(1)}</text>
        <text x="565" y="370" text-anchor="middle" font-size="13" fill="#8a6313">裕度 ${result.point.margin.toFixed(1)}</text>
      `;
    }

    return {
      update,
      setLowMotion: on => stage?.setLowMotion(on),
      reset: () => stage?.reset(),
      dispose: () => stage?.dispose(),
    };
  }

  return { mount };
})();
