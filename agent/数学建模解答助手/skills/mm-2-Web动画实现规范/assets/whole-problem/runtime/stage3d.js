/* S2Stage3D · 跨设备一致的 Three.js 整题三维舞台引擎
 * 统一正交视口 Framing、三点 studio 光照、阻尼轨道相机、3D->2D 浮动标签、基础几何构建与 SVG 安全降级。
 * 依赖全局变量 THREE（由 vendors:["three"] 内联注入）；非 3D 页面加载时不报错。
 */
globalThis.S2Stage3D = (() => {
  function linearColor(hex) {
    return new THREE.Color(hex).convertSRGBToLinear();
  }

  function create(host, labelHost, options = {}) {
    if (typeof THREE === 'undefined') {
      throw new Error('THREE 未加载，请在 demo.json.vendors 中声明 "three"');
    }
    const T = THREE;
    const halfSize = typeof options.halfSize === 'number' && options.halfSize > 0
      ? options.halfSize
      : 27;
    const scale = halfSize / 27;
    const distance = typeof options.distance === 'number' && options.distance > 0
      ? options.distance
      : Math.max(110, halfSize * 4);
    const opts = {
      angle: 0.62,
      pitch: 0.64,
      zoom: 1,
      near: Math.max(0.1, distance * 0.002),
      far: Math.max(360, distance * 3.5),
      target: [0, 4, 0],
      fogColor: 0xdbf3ee,
      fogNear: distance * 1.6,
      fogFar: distance * 2.8,
      shadowSize: 1024,
      shadowRange: halfSize * 2,
      minPitch: 0.25,
      maxPitch: 1.35,
      minZoom: 0.65,
      maxZoom: 1.8,
      ...options,
      distance,
      halfSize,
    };

    const renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0xdbf3ef, 0);
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new T.Scene();
    scene.fog = new T.Fog(opts.fogColor, opts.fogNear, opts.fogFar);

    const camera = new T.OrthographicCamera(-50, 50, 28, -28, opts.near, opts.far);
    const lookTarget = new T.Vector3(...opts.target);

    scene.add(new T.HemisphereLight(0xffffff, 0x5ac7b9, 0.85));
    const keyLight = new T.DirectionalLight(0xfdf7eb, 1.35);
    keyLight.position.set(45 * scale, 72 * scale, 42 * scale);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(opts.shadowSize, opts.shadowSize);
    const sr = opts.shadowRange;
    Object.assign(keyLight.shadow.camera, {
      left: -sr, right: sr, top: sr, bottom: -sr, near: Math.max(1, scale), far: Math.max(220, 220 * scale),
    });
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    keyLight.target.position.copy(lookTarget);
    scene.add(keyLight, keyLight.target);

    const fillLight = new T.DirectionalLight(0x83d4ca, 0.32);
    fillLight.position.set(-28 * scale, 42 * scale, -30 * scale);
    scene.add(fillLight);

    const state = {
      angle: opts.angle,
      targetAngle: opts.angle,
      pitch: opts.pitch,
      targetPitch: opts.pitch,
      zoom: opts.zoom,
      targetZoom: opts.zoom,
      reduced: typeof matchMedia === 'function'
        ? matchMedia('(prefers-reduced-motion: reduce)').matches
        : false,
      alive: true,
      last: null,
      frameId: 0,
    };

    const labels = [];
    const frameHooks = [];
    const projVec = new T.Vector3();

    function resize() {
      const w = Math.max(1, host.clientWidth || 720);
      const h = Math.max(1, host.clientHeight || 480);
      const half = w < 500 ? Math.max(opts.halfSize * 1.25, opts.halfSize * 1.55 * h / w) : opts.halfSize;
      camera.left = -half * w / h;
      camera.right = half * w / h;
      camera.top = half;
      camera.bottom = -half;
      camera.zoom = state.zoom;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }

    function addPlinth(w = 72, d = 48, { grid = true, divisions = 24 } = {}) {
      const group = new T.Group();
      box(w, 0.55, d, { color: 0x75d0c4, x: 0, y: -0.68, z: 0, parent: group });
      box(w - 0.5, 0.14, d - 0.5, { color: 0xd5f1ec, x: 0, y: -0.34, z: 0, parent: group });
      if (grid) {
        const size = Math.min(w, d) - 2;
        const helper = new T.GridHelper(size, divisions, 0x7dd2c7, 0xcfefe9);
        helper.position.y = -0.24;
        group.add(helper);
      }
      const plinthRadius = 0.5 * Math.hypot(w, d);
      if (plinthRadius >= opts.distance * 0.85) {
        opts.distance = Math.max(opts.distance, plinthRadius * 1.8);
        camera.far = Math.max(camera.far, opts.distance * 3.5);
        camera.updateProjectionMatrix();
        const lightScale = Math.max(scale, plinthRadius / 45);
        keyLight.position.set(45 * lightScale, 72 * lightScale, 42 * lightScale);
        fillLight.position.set(-28 * lightScale, 42 * lightScale, -30 * lightScale);
        const newSr = Math.max(opts.shadowRange, plinthRadius * 1.15);
        Object.assign(keyLight.shadow.camera, {
          left: -newSr, right: newSr, top: newSr, bottom: -newSr,
          near: Math.max(1, lightScale), far: Math.max(220, 220 * lightScale),
        });
        keyLight.shadow.camera.updateProjectionMatrix();
        if (scene.fog) {
          scene.fog.near = Math.max(scene.fog.near, opts.distance * 1.6);
          scene.fog.far = Math.max(scene.fog.far, opts.distance * 2.8);
        }
      }
      scene.add(group);
      return group;
    }

    function box(w, h, l, cfg = {}) {
      const {
        color = 0xd7f2ed, x = 0, y = 0, z = 0,
        edge = false, edgeColor = 0x31b7a6, opacity = 1,
        roughness = 0.72, metalness = 0.04,
        castShadow = true, receiveShadow = true, parent = scene,
      } = cfg;
      const mat = new T.MeshStandardMaterial({
        color: linearColor(color),
        roughness,
        metalness,
        transparent: opacity < 1,
        opacity,
      });
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, l), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      if (edge) {
        const edges = new T.LineSegments(
          new T.EdgesGeometry(mesh.geometry),
          new T.LineBasicMaterial({ color: edgeColor, transparent: true, opacity: 0.22 })
        );
        mesh.add(edges);
      }
      return mesh;
    }

    function cylinder(rt, rb, h, cfg = {}) {
      const {
        color = 0x12a594, x = 0, y = 0, z = 0, segs = 24,
        opacity = 1, roughness = 0.55, metalness = 0.05,
        castShadow = true, receiveShadow = true, parent = scene,
      } = cfg;
      const mat = new T.MeshStandardMaterial({
        color: linearColor(color),
        roughness,
        metalness,
        transparent: opacity < 1,
        opacity,
      });
      const mesh = new T.Mesh(new T.CylinderGeometry(rt, rb, h, segs), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      return mesh;
    }

    function sphere(r = 1, cfg = {}) {
      const {
        color = 0xe0a04a, x = 0, y = 0, z = 0, segs = 24,
        unlit = false, opacity = 1, roughness = 0.45,
        castShadow = !unlit, receiveShadow = !unlit, parent = scene,
      } = cfg;
      const mat = unlit
        ? new T.MeshBasicMaterial({
            color,
            transparent: opacity < 1,
            opacity,
            toneMapped: false,
          })
        : new T.MeshStandardMaterial({
            color: linearColor(color),
            roughness,
            metalness: 0.04,
            transparent: opacity < 1,
            opacity,
          });
      const mesh = new T.Mesh(new T.SphereGeometry(r, segs, Math.max(12, Math.round(segs * 0.7))), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      return mesh;
    }

    function surface(nx, nz, w, d, heightFn, colorFn, cfg = {}) {
      const { parent = scene, opacity = 0.94, wireframe = false } = cfg;
      const geo = new T.PlaneGeometry(w, d, nx, nz);
      geo.rotateX(-Math.PI / 2);
      const count = geo.attributes.position.count;
      geo.setAttribute('color', new T.BufferAttribute(new Float32Array(count * 3), 3));
      const mat = new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.04,
        side: T.DoubleSide,
        transparent: opacity < 1,
        opacity,
        wireframe,
      });
      const mesh = new T.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      updateSurface(mesh, heightFn, colorFn);
      parent.add(mesh);
      return mesh;
    }

    function updateSurface(mesh, heightFn, colorFn) {
      const pos = mesh.geometry.attributes.position;
      const col = mesh.geometry.attributes.color;
      const tmp = new T.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = heightFn(x, z, i);
        pos.setY(i, y);
        const hex = colorFn ? colorFn(x, z, y, i) : 0x12a594;
        tmp.setHex(hex).convertSRGBToLinear();
        col.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }

    function line(points, cfg = {}) {
      const { color = 0x12a594, dashed = false, dashSize = 0.7, gapSize = 0.4, opacity = 0.85, parent = scene } = cfg;
      const vecs = points.map(p => (p instanceof T.Vector3 ? p : new T.Vector3(...p)));
      const geo = new T.BufferGeometry().setFromPoints(vecs);
      const mat = dashed
        ? new T.LineDashedMaterial({ color, dashSize, gapSize, transparent: opacity < 1, opacity })
        : new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
      const obj = new T.Line(geo, mat);
      if (dashed) obj.computeLineDistances();
      parent.add(obj);
      return obj;
    }

    function updateLine(obj, points) {
      const vecs = points.map(p => (p instanceof T.Vector3 ? p : new T.Vector3(...p)));
      obj.geometry.dispose();
      obj.geometry = new T.BufferGeometry().setFromPoints(vecs);
      if (obj.material && obj.material.isLineDashedMaterial) obj.computeLineDistances();
    }

    function addLabel(id, text, vec3 = [0, 0, 0], cfg = {}) {
      if (!labelHost) return null;
      const { className = '', sceneObject = '', visible = true } = cfg;
      const el = document.createElement('span');
      el.className = ('scene-label ' + className).trim();
      el.textContent = text;
      if (sceneObject) el.setAttribute('data-scene-object', sceneObject);
      el.hidden = !visible;
      labelHost.appendChild(el);
      const point = vec3 instanceof T.Vector3 ? vec3.clone() : new T.Vector3(...vec3);
      const entry = { id, el, point };
      labels.push(entry);
      return entry;
    }

    function setLabel(id, text, vec3, visible) {
      const entry = labels.find(l => l.id === id);
      if (!entry) return;
      if (text !== undefined && text !== null) entry.el.textContent = text;
      if (vec3) {
        if (vec3 instanceof T.Vector3) entry.point.copy(vec3);
        else entry.point.set(vec3[0], vec3[1], vec3[2]);
      }
      if (typeof visible === 'boolean') entry.el.hidden = !visible;
    }

    function setView(view = {}) {
      if (typeof view.angle === 'number') state.targetAngle = view.angle;
      if (typeof view.pitch === 'number') state.targetPitch = T.MathUtils.clamp(view.pitch, opts.minPitch, opts.maxPitch);
      if (typeof view.zoom === 'number') state.targetZoom = T.MathUtils.clamp(view.zoom, opts.minZoom, opts.maxZoom);
      if (Array.isArray(view.target)) lookTarget.set(...view.target);
    }

    function reset() {
      state.targetAngle = opts.angle;
      state.targetPitch = opts.pitch;
      state.targetZoom = opts.zoom;
      lookTarget.set(...opts.target);
    }

    function setLowMotion(on) {
      state.reduced = Boolean(on);
    }

    function onFrame(fn) {
      if (typeof fn === 'function') frameHooks.push(fn);
    }

    const canvas = renderer.domElement;
    let drag = null;
    canvas.addEventListener('pointerdown', e => {
      drag = { x: e.clientX, y: e.clientY, angle: state.targetAngle, pitch: state.targetPitch };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      state.targetAngle = drag.angle - (e.clientX - drag.x) * 0.006;
      state.targetPitch = T.MathUtils.clamp(drag.pitch + (e.clientY - drag.y) * 0.004, opts.minPitch, opts.maxPitch);
    });
    const endDrag = () => { drag = null; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      state.targetZoom = T.MathUtils.clamp(state.targetZoom - e.deltaY * 0.00055, opts.minZoom, opts.maxZoom);
    }, { passive: false });

    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => resize())
      : null;
    if (observer) observer.observe(host);
    resize();

    function frame(now) {
      if (!state.alive) return;
      const dt = Math.min(0.1, (now - (state.last ?? now)) / 1000);
      state.last = now;
      const blend = state.reduced ? 1 : 1 - Math.exp(-dt * 8);

      state.angle += (state.targetAngle - state.angle) * blend;
      state.pitch += (state.targetPitch - state.pitch) * blend;
      if (Math.abs(state.targetZoom - state.zoom) > 1e-4) {
        state.zoom += (state.targetZoom - state.zoom) * blend;
        camera.zoom = state.zoom;
        camera.updateProjectionMatrix();
      }

      for (const hook of frameHooks) hook(dt, blend, now / 1000);

      const d = opts.distance;
      camera.position.set(
        lookTarget.x + Math.sin(state.angle) * d * Math.cos(state.pitch),
        lookTarget.y + Math.sin(state.pitch) * d,
        lookTarget.z + Math.cos(state.angle) * d * Math.cos(state.pitch)
      );
      camera.lookAt(lookTarget);
      renderer.render(scene, camera);

      const hw = host.clientWidth || 720;
      const hh = host.clientHeight || 480;
      for (const label of labels) {
        if (label.el.hidden) continue;
        projVec.copy(label.point).project(camera);
        label.el.style.left = `${(projVec.x * 0.5 + 0.5) * hw}px`;
        label.el.style.top = `${(-projVec.y * 0.5 + 0.5) * hh}px`;
        label.el.style.opacity = (Math.abs(projVec.x) > 1.02 || Math.abs(projVec.y) > 1.02) ? '0' : '1';
      }

      state.frameId = requestAnimationFrame(frame);
    }
    state.frameId = requestAnimationFrame(frame);

    function dispose() {
      state.alive = false;
      cancelAnimationFrame(state.frameId);
      if (observer) observer.disconnect();
      scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
        }
      });
      renderer.dispose();
      host.replaceChildren();
      if (labelHost) labelHost.replaceChildren();
    }

    return {
      T, THREE: T, scene, camera, renderer, keyLight, lookTarget,
      addPlinth, box, cylinder, sphere, surface, updateSurface, line, updateLine,
      addLabel, setLabel, setView, reset, setLowMotion, onFrame, resize, dispose,
      linearColor,
    };
  }

  function mountSafe(host, labelHost, options, onFallback) {
    const fallbackEl = document.getElementById('fallback');
    const activateFallback = err => {
      host.replaceChildren();
      if (labelHost) labelHost.replaceChildren();
      if (fallbackEl) fallbackEl.hidden = false;
      document.body.dataset.renderer = 'svg';
      if (err) window.__rendererFailure = err.stack || String(err);
      if (typeof onFallback === 'function') onFallback(err);
    };

    try {
      const stage = create(host, labelHost, options);
      stage.renderer.domElement.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        stage.dispose();
        activateFallback(new Error('WebGL context lost'));
      });
      if (fallbackEl) fallbackEl.hidden = true;
      document.body.dataset.renderer = 'webgl';
      return stage;
    } catch (err) {
      activateFallback(err);
      return null;
    }
  }

  return { create, mountSafe, linearColor };
})();
