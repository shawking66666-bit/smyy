globalThis.S2Svg = (() => {
  const running = new WeakMap();
  const fades = new WeakMap();
  const geometry = new Set(['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'd', 'points', 'transform', 'opacity']);
  const numbers = /[-+]?(?:\d*\.?\d+)(?:[eE][-+]?\d+)?/g;

  function update(root, markup, { duration = 360, animate = true } = {}) {
    cancelAnimationFrame(running.get(root));
    const moving = animate && duration > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    target.innerHTML = markup;
    const pending = new Map();
    morphdom(root, target, {
      childrenOnly: true,
      getNodeKey: node => node.nodeType === 1 ? node.id || node.getAttribute('data-s2-key') : undefined,
      onBeforeElUpdated(from, to) {
        fades.get(from)?.animation.cancel();
        fades.delete(from);
        const changes = [];
        if (moving) {
          for (const attr of to.attributes) {
            const previous = from.getAttribute(attr.name);
            if (geometry.has(attr.name) && previous !== null && previous !== attr.value) {
              const interpolate = interpolator(previous, attr.value, attr.name);
              if (interpolate) {
                changes.push({ name: attr.name, final: attr.value, interpolate });
                to.setAttribute(attr.name, previous);
              }
            }
          }
        }
        if (changes.length) pending.set(from, changes);
        return true;
      },
      onNodeAdded(node) {
        if (moving && node.nodeType === 1 && node.parentNode === root) fade(node, [0, 1], duration);
      },
      onBeforeNodeDiscarded(node) {
        if (!moving || node.nodeType !== 1 || node.parentNode !== root) return true;
        if (!fades.get(node)?.exiting) {
          const animation = fade(node, [1, 0], duration * .65, true);
          animation.finished.then(() => node.remove(), () => {});
        }
        return false;
      }
    });
    if (pending.size) tween(root, pending, duration);
  }

  function interpolator(from, to, attribute) {
    const start = from.match(numbers), end = to.match(numbers);
    if (!start || !end || start.length !== end.length || from.replace(numbers, '#') !== to.replace(numbers, '#')) return null;
    // Arc flags are discrete; incompatible paths must not invent intermediate geometry.
    if (attribute === 'd' && /[aA]/.test(to)) return null;
    return progress => {
      let index = 0;
      return to.replace(numbers, () => {
        const at = index++;
        return String(Number(start[at]) + (Number(end[at]) - Number(start[at])) * progress);
      });
    };
  }

  function tween(root, pending, duration) {
    const since = performance.now();
    const tick = now => {
      const progress = Math.min(1, (now - since) / duration);
      const eased = 1 - (1 - progress) ** 3;
      for (const [node, changes] of pending) {
        for (const change of changes) node.setAttribute(change.name, progress === 1 ? change.final : change.interpolate(eased));
      }
      if (progress < 1) running.set(root, requestAnimationFrame(tick));
      else running.delete(root);
    };
    running.set(root, requestAnimationFrame(tick));
  }

  function fade(node, values, duration, exiting = false) {
    fades.get(node)?.animation.cancel();
    const animation = node.animate(values.map(opacity => ({ opacity })), { duration, easing: 'ease-out' });
    fades.set(node, { animation, exiting });
    return animation;
  }

  return { update };
})();
