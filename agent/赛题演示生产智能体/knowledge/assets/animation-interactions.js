/* =============================================================================
 * animation-interactions.js —— 动画交互构件库（v1，2026-11-03 从 2026 D 题实跑沉淀）
 *
 * 用途：把「内容密度 + 交互深度」做成可复用能力。生成器把本文件整体内联进
 *       动画的 DATA 段之后即可直接用，无需每题重写。
 *
 * 依赖（由 animation-shell.html / replay-shell.html 提供，勿重复定义）：
 *   el(tag, attrs) / txt(x,y,s,attrs) / anim(node,kind) / countUp(node,v,opt)
 *   fmtInt(v) / lookup(key) / mkPills(boxId,labels,onPick) / mkSlider(...)
 *   GET(id) —— replay 在 shadow DOM 内须走 $（root.getElementById），
 *              本库所有取节点都经 GET，故动画与复现页可共用同一份实现。
 *
 * 两条硬纪律：
 *   1) 每个构件在重绘前必须清空容器（clear2 / innerHTML=''）。
 *      药丸与滑块会反复回调绘图函数，只 appendChild 会让新图叠加在旧图之后，
 *      用户看到的一直是第一张。无头 DOM 桩查不出（querySelector 恒取首个节点），
 *      必须靠真实浏览器点一遍确认「切换后 svg 数恒为 1」。
 *   2) 构件只做查表重绘，不现算业务结论。任何随交互变化的序列，都由
 *      _stage/code/ 实算后落进 data.json（derived 通道），前端按 key 取用。
 * ========================================================================== */

/* ---------- 配套样式：assets/animation-interactions.css（生成器须一并内联） ---------- */

/* ---------- 通用小工具 ---------- */
function mk(tag, cls, txtv){
  var d = document.createElement(tag);
  if (cls) d.className = cls;
  if (txtv !== undefined) d.textContent = txtv;
  return d;
}
function clear2(id){ var e = GET(id); if (e) e.innerHTML = ''; }

/* ---------- 1) 步进播放器：把「过程」展开成可逐步查看的帧 ----------
 * 适用于：逐件落位、逐次使用展开、逐件装箱等有次序的过程。
 * 序列必须由实算脚本预生成（如 q2_curve / q3_curve / expand_C），前端只按下标取帧。
 */
function mkStep(boxId, opt){
  var box = GET(boxId); if (!box) return null;
  var n = opt.n || 1, cur = 0, timer = null;
  box.innerHTML = '';
  var bar = mk('div', 'ixbar');
  var bPrev = mk('button', 'ixbtn', '上一步');
  var bNext = mk('button', 'ixbtn', '下一步');
  var bPlay = mk('button', 'ixbtn', '自动播放');
  var bHome = mk('button', 'ixbtn', '回到起点');
  [bPrev, bNext, bPlay, bHome].forEach(function(b){ b.setAttribute('type', 'button'); bar.appendChild(b); });
  var prog = mk('div', 'ixprog'); var pfill = mk('i'); prog.appendChild(pfill); bar.appendChild(prog);
  var cap = mk('div', 'ixcap');
  box.appendChild(bar); box.appendChild(cap);
  function render(){
    pfill.style.width = (n > 1 ? (cur / (n - 1) * 100) : 100) + '%';
    bPrev.disabled = (cur <= 0); bNext.disabled = (cur >= n - 1);
    cap.innerHTML = '';
    if (opt.render) opt.render(cur, cap);
  }
  function go(i){ cur = Math.max(0, Math.min(n - 1, i)); render(); }
  function stop(){ if (timer) { clearInterval(timer); timer = null; } bPlay.textContent = '自动播放'; bPlay.className = 'ixbtn'; }
  bPrev.addEventListener('click', function(){ stop(); go(cur - 1); });
  bNext.addEventListener('click', function(){ stop(); go(cur + 1); });
  bHome.addEventListener('click', function(){ stop(); go(0); });
  bPlay.addEventListener('click', function(){
    if (timer) { stop(); return; }
    if (cur >= n - 1) go(0);
    bPlay.textContent = '暂停'; bPlay.className = 'ixbtn on';
    timer = setInterval(function(){ if (cur >= n - 1) { stop(); return; } go(cur + 1); }, opt.ms || 700);
  });
  go(0);
  return { go: go, stop: stop, pos: function(){ return cur; } };
}

/* ---------- 2) 可点击行表格：把明细表变成可探索对象 ----------
 * 单元可传字符串，或 {key, opt} 走 countUp（数字仍溯源到 DATA）。
 * onRow(i) 回调里只做「取该行已在 DATA 中的值 + 组织说明」，不现算。
 */
function mkTable(id, opt){
  var box = GET(id); if (!box) return;
  box.innerHTML = '';
  var tb = mk('table', 'tb');
  var thead = mk('tr');
  (opt.head || []).forEach(function(h){ thead.appendChild(mk('th', null, h)); });
  tb.appendChild(thead);
  (opt.rows || []).forEach(function(r, i){
    var base = (opt.dim && opt.dim(i)) ? 'dim' : '';
    var tr = mk('tr', 'clk' + (base ? ' ' + base : ''));
    tr.setAttribute('data-i', i);
    tr.setAttribute('data-cls', 'clk' + (base ? ' ' + base : ''));
    r.forEach(function(c, j){
      var td = mk('td');
      if (c && typeof c === 'object' && c.key){
        var sp = mk('span'); td.appendChild(sp); countUp(sp, lookup(c.key), c.opt || {});
      } else {
        td.textContent = String(c === null || c === undefined ? '' : c);
      }
      if (j === 0) td.className = 'l';
      tr.appendChild(td);
    });
    tr.addEventListener('click', function(){
      [].forEach.call(tb.querySelectorAll('tr[data-i]'), function(x){ x.className = x.getAttribute('data-cls'); });
      tr.className = 'clk on';
      if (opt.onRow) opt.onRow(i);
    });
    tb.appendChild(tr);
  });
  box.appendChild(tb);
}

/* ---------- 3) 可点击网格热力：二维分布逐格可查 ----------
 * data 为二维数组（如时间 × 频段的占用格数），颜色按最大值归一。
 */
function mkHeat(id, opt){
  var box = GET(id); if (!box) return;
  box.innerHTML = '';
  var data = opt.data || [], R = data.length, C = data.length ? data[0].length : 0;
  var grid = mk('div', 'ixgrid');
  grid.style.gridTemplateColumns = 'repeat(' + C + ',1fr)';
  var maxv = 1e-9;
  data.forEach(function(row){ row.forEach(function(v){ if (v > maxv) maxv = v; }); });
  for (var r = 0; r < R; r++){
    for (var c = 0; c < C; c++){
      var v = data[r][c];
      var d = mk('div', 'ixcell');
      d.setAttribute('data-r', r); d.setAttribute('data-c', c);
      d.style.background = 'rgba(30,159,196,' + (0.10 + 0.82 * (maxv ? v / maxv : 0)).toFixed(3) + ')';
      d.setAttribute('title', opt.tip ? opt.tip(r, c, v) : String(v));
      (function(rr, cc, vv, node){
        node.addEventListener('click', function(){
          [].forEach.call(box.querySelectorAll('.ixcell'), function(x){ x.classList.remove('on'); });
          node.classList.add('on');
          if (opt.onPick) opt.onPick(rr, cc, vv);
        });
      })(r, c, v, d);
      grid.appendChild(d);
    }
  }
  box.appendChild(grid);
}

/* ---------- 4) 多选开关组：叠加/隐藏若干序列 ---------- */
function mkCheck(boxId, items, onChange){
  var box = GET(boxId); if (!box) return;
  box.innerHTML = '';
  var st = items.map(function(it){ return it.on !== false; });
  items.forEach(function(it, i){
    var b = mk('button', 'ixchk' + (st[i] ? ' on' : ''));
    b.setAttribute('type', 'button');
    b.appendChild(mk('i')); b.appendChild(mk('span', null, it.label));
    b.addEventListener('click', function(){
      st[i] = !st[i];
      b.className = 'ixchk' + (st[i] ? ' on' : '');
      onChange(st.slice());
    });
    box.appendChild(b);
  });
  onChange(st.slice());
}

/* ---------- 5) 直方图：柱可点击 ----------
 * items = [{label, n, color}]；回调 (索引, 项)。用于度数分布、幅度分布、组合分布。
 */
function hist(id, items, opt){
  opt = opt || {};
  var box = GET(id); if (!box) return;
  clear2(id);
  var W = 640, H = 250, mL = 44, mB = 36, mT = 20, mR = 14;
  var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%' });
  var maxv = 1e-9;
  items.forEach(function(it){ if (it.n > maxv) maxv = it.n; });
  var plotH = H - mB - mT, plotW = W - mL - mR, gap = plotW / items.length, bw = gap * 0.7;
  svg.appendChild(el('line', { x1: mL, y1: H - mB, x2: W - mR, y2: H - mB, stroke: '#dfe9ea', 'stroke-width': 1 }));
  items.forEach(function(it, i){
    var h = maxv ? Math.round(it.n / maxv * plotH) : 0;
    var x = mL + i * gap + (gap - bw) / 2, y = H - mB - h;
    var r = el('rect', { x: x, y: y, width: bw, height: Math.max(h, 1), rx: 3, fill: it.color || '#1e9fc4' });
    anim(r, 'grow'); svg.appendChild(r);
    (function(ii, it2, node){
      node.addEventListener('click', function(){
        [].forEach.call(svg.querySelectorAll('rect'), function(q){ q.setAttribute('opacity', '1'); });
        node.setAttribute('opacity', '.6');
        if (opt.onPick) opt.onPick(ii, it2);
      });
    })(i, it, r);
    svg.appendChild(txt(x + bw / 2, H - mB + 16, it.label, { fill: '#57727c', 'font-size': 11, 'text-anchor': 'middle' }));
    if (it.n > 0)
      svg.appendChild(txt(x + bw / 2, y - 5, fmtInt(it.n), { fill: '#0b2e36', 'font-size': 10.5, 'text-anchor': 'middle', 'font-weight': 700 }));
  });
  if (opt.unit) svg.appendChild(txt(6, mT + 6, opt.unit, { fill: '#8aa0a8', 'font-size': 10.5 }));
  box.appendChild(svg);
}

/* ---------- 6) 折线：多条序列对比 / 扫描轨迹 ----------
 * series = [{name, color, pts:[[x,y]...], dots}]；用于灵敏度扫描与累计曲线。
 */
function curveChart(id, series, opt){
  opt = opt || {};
  var box = GET(id); if (!box) return;
  clear2(id);
  var W = 640, H = 250, mL = 48, mB = 34, mT = 18, mR = 16;
  var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%' });
  var maxx = 1e-9, maxy = 1e-9;
  series.forEach(function(s){ s.pts.forEach(function(p){ if (p[0] > maxx) maxx = p[0]; if (p[1] > maxy) maxy = p[1]; }); });
  var plotW = W - mL - mR, plotH = H - mB - mT;
  function X(v){ return mL + v / maxx * plotW; }
  function Y(v){ return H - mB - v / maxy * plotH; }
  svg.appendChild(el('line', { x1: mL, y1: H - mB, x2: W - mR, y2: H - mB, stroke: '#dfe9ea' }));
  svg.appendChild(el('line', { x1: mL, y1: mT, x2: mL, y2: H - mB, stroke: '#dfe9ea' }));
  series.forEach(function(s){
    var d = s.pts.map(function(p, i){ return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(' ');
    svg.appendChild(el('path', { d: d, fill: 'none', stroke: s.color || '#1e9fc4', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }));
    if (s.dots) s.pts.forEach(function(p){ svg.appendChild(el('circle', { cx: X(p[0]), cy: Y(p[1]), r: 2.6, fill: s.color || '#1e9fc4' })); });
  });
  svg.appendChild(txt(mL, H - mB + 16, '0', { fill: '#8aa0a8', 'font-size': 10.5, 'text-anchor': 'middle' }));
  svg.appendChild(txt(W - mR, H - mB + 16, fmtInt(maxx), { fill: '#8aa0a8', 'font-size': 10.5, 'text-anchor': 'middle' }));
  svg.appendChild(txt(6, mT + 6, fmtInt(maxy), { fill: '#8aa0a8', 'font-size': 10.5 }));
  svg.appendChild(txt(6, H - mB, '0', { fill: '#8aa0a8', 'font-size': 10.5 }));
  if (opt.xlabel) svg.appendChild(txt(W - mR, H - 6, opt.xlabel, { fill: '#8aa0a8', 'font-size': 11, 'text-anchor': 'end' }));
  box.appendChild(svg);
}
