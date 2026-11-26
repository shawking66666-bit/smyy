(() => {
  const data=JSON.parse(document.getElementById('model-data').textContent);
  const planner=DeliveryModel.createPlanner(data),$=id=>document.getElementById(id);
  const state={capacity:data.capacityDefault,method:'optimal',phase:1,selected:null,top:false};
  const colors=['#42e8d4','#12a5a0','#a08bd2','#cb9b51'];
  const cache=new Map();let scene,playing=false,timer=0,storyIndex=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fmt=n=>n.toLocaleString('zh-CN',{minimumFractionDigits:1,maximumFractionDigits:1});
  function results(){if(!cache.has(state.capacity))cache.set(state.capacity,{optimal:planner.solve(state.capacity),greedy:planner.greedy(state.capacity)});return cache.get(state.capacity);}
  function select(id){
    state.selected=state.selected===id?null:id;scene?.select(state.selected);
    const p=[data.depot,...data.stops].find(p=>p.id===state.selected),detail=$('selection-detail');
    if(!p){detail.hidden=true;return;}
    detail.innerHTML=`<b>${p.id} ${p.name}</b><br>${p.id==='O'?'所有车辆从这里出发并返回':`需求 ${p.demand} 件 · 坐标 (${p.x}, ${p.y}) km`}`;detail.hidden=false;
  }
  try{scene=new DeliveryScene($('scene'),$('scene-labels'),data,select);}catch(error){$('scene').replaceChildren();$('scene-labels').replaceChildren();$('fallback').hidden=false;document.body.dataset.renderer='svg';window.__rendererFailure=error.stack;console.info('WebGL unavailable; using SVG scene.',error.message);}
  function renderFallback(plan){
    const svg=$('fallback-map');if(svg.parentElement.hidden)return;
    svg.innerHTML=`<rect x="-8" y="-7" width="16" height="14" rx=".6" fill="#f9fefe"/>`+plan.routes.map((r,i)=>`<polyline points="${r.sequence.map(p=>`${p.x},${p.y}`).join(' ')}" fill="none" stroke="${colors[i%colors.length]}" stroke-width=".08" opacity="${state.phase===0?0:.9}"/>`).join('')+[data.depot,...data.stops].map(p=>`<g><circle cx="${p.x}" cy="${p.y}" r=".23" fill="${p.id==='O'?'#183733':'#3ddecb'}"/><text x="${p.x}" y="${p.y-.55}" text-anchor="middle">${p.id} ${p.demand||'中心'}</text></g>`).join('');
  }
  function animateCost(value){
    const node=$('cost'),start=Number(node.dataset.value||value);node.dataset.value=value;
    if(reduced){node.textContent=fmt(value);return;}
    cancelAnimationFrame(animateCost.frame);const since=performance.now();
    const tick=t=>{const p=Math.min(1,(t-since)/430);node.textContent=fmt(start+(value-start)*(1-(1-p)**3));if(p<1)animateCost.frame=requestAnimationFrame(tick);};animateCost.frame=requestAnimationFrame(tick);
  }
  function render(){
    const pair=results(),plan=pair[state.method],saved=pair.greedy.cost-pair.optimal.cost;
    animateCost(plan.cost);$('distance').innerHTML=`${fmt(plan.distance)}<small>km</small>`;$('vehicles').innerHTML=`${plan.vehicles}<small>趟</small>`;
    $('difference').textContent=state.method==='optimal'?(saved>.05?`较就近配送节省 ${fmt(saved)} 元 · ${(saved/pair.greedy.cost*100).toFixed(1)}%`:'当前容量下，就近配送也达到最小成本'):'每一步就近选择，再看整题还有多少改善空间';
    $('method-description').textContent=state.method==='optimal'?'把配送点如何分组、每组怎样走一起比较':'从中心出发，每一步优先选择装得下的最近点';
    $('greedy-cost').textContent=`¥ ${fmt(pair.greedy.cost)}`;$('optimal-cost').textContent=`¥ ${fmt(pair.optimal.cost)}`;
    const max=Math.max(pair.greedy.cost,pair.optimal.cost);$('greedy-bar').style.width=`${pair.greedy.cost/max*100}%`;$('optimal-bar').style.width=`${pair.optimal.cost/max*100}%`;
    $('capacity').value=state.capacity;$('capacity').style.setProperty('--fill',`${(state.capacity-10)/18*100}%`);$('capacity-output').value=`${state.capacity} 件`;
    document.querySelectorAll('[data-method]').forEach(b=>{const on=b.dataset.method===state.method;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);});
    document.querySelectorAll('[data-phase]').forEach(b=>{const on=Number(b.dataset.phase)===state.phase;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on);});
    $('scene-state').textContent=state.phase===0?'先看需求与配送中心':state.method==='optimal'?'整体优化后的配送路线':'逐点就近选择的配送路线';
    const explanation=[['先确定什么必须满足','六个点合计需要 27 件货物。每个点都要送到，每趟不能超载，车辆最后回到中心。'],['局部最近，整体未必更省',`当前容量 ${state.capacity} 件。整体优化的成本为 ${fmt(pair.optimal.cost)} 元，已同时比较所有可行分组与组内路线。`],['容量改变了可行的分组',`容量 ${state.capacity} 件时，最优方案需要 ${pair.optimal.vehicles} 趟，总行程 ${fmt(pair.optimal.distance)} km。继续拖动，比较容量门槛两侧的路线。`]][state.phase];
    $('explanation-title').textContent=explanation[0];$('explanation-body').textContent=explanation[1];
    $('route-count').textContent=state.phase===0?'路线将在比较方案时显示':`${plan.vehicles} 趟 · 载重 / 容量`;
    const ordered=[...plan.routes].sort((a,b)=>Math.min(...a.ids.map(x=>x.charCodeAt(0)))-Math.min(...b.ids.map(x=>x.charCodeAt(0))));
    $('route-list').innerHTML=ordered.map((r,i)=>`<div class="route-row" style="--route:${colors[i%colors.length]};animation-delay:${i*45}ms"><span class="route-title"><i class="route-dot"></i>路线 ${i+1}</span><span class="route-path">${['O',...r.ids,'O'].map((id,j)=>(j?'<i>›</i>':'')+`<span>${id}</span>`).join('')}</span><span class="route-load"><span class="load-track"><i style="width:${r.load/state.capacity*100}%"></i></span>${r.load}/${state.capacity}</span></div>`).join('');
    document.querySelector('.visual-column').classList.toggle('stage-hidden-routes',state.phase===0);
    scene?.update({plan,phase:state.phase,selected:state.selected});renderFallback(plan);
    window.demo.snapshot={...state,optimal:pair.optimal,greedy:pair.greedy,displayed:plan};
  }
  function set(patch){Object.assign(state,patch);render();}
  function pause(){playing=false;clearTimeout(timer);$('play').querySelector('span').textContent=storyIndex?'继续讲解':'播放整题讲解';$('play').querySelector('path').setAttribute('d','m9 5 11 7-11 7Z');}
  const story=[
    {label:'认识问题',text:'中心要为六个配送点送货。建筑旁的数字是需求，总量为 27 件。',state:{phase:0,capacity:16,method:'optimal'},point:'O'},
    {label:'写清约束',text:'每个点恰好访问一次；一趟最多装 16 件；送完必须回到中心。',state:{phase:0},point:'D'},
    {label:'先试直觉方案',text:'从当前位置选择装得下的最近点。每一步都近，整条路线就一定最好吗？',state:{phase:1,method:'greedy'},point:null},
    {label:'比较整体方案',text:'同时比较点位分组和每组路线。注意线路怎样变化，再对照总成本。',state:{phase:1,method:'optimal'}},
    {label:'让约束发生变化',text:'把容量降到 10 件。原来同车的配送点可能要拆开，趟数和成本随之变化。',state:{phase:2,capacity:10}},
    {label:'看见容量的门槛',text:'把容量提高到 27 件，全部需求可由一趟承担。比较节约的发车费用和行程变化。',state:{phase:2,capacity:27}},
    {label:'回到整题判断',text:'需求、容量、距离和发车费用共同决定方案。你现在可以自行调节容量，检查不同条件。',state:{phase:2,capacity:16}}
  ];
  function playStep(){
    const step=story[storyIndex];set(step.state);if('point'in step){state.selected=null;select(step.point);}
    $('narration-label').textContent=`${storyIndex+1} / ${story.length} · ${step.label}`;$('narration').textContent=step.text;$('progress').style.width=`${(storyIndex+1)/story.length*100}%`;
    $('play').querySelector('span').textContent='暂停讲解';$('play').querySelector('path').setAttribute('d','M8 5v14 M16 5v14');
    timer=setTimeout(()=>{storyIndex++;if(storyIndex>=story.length){storyIndex=0;pause();$('play').querySelector('span').textContent='重播整题讲解';}else if(playing)playStep();},5800);
  }
  window.demo={set,snapshot:null,get scene(){return scene;},planner,data};
  document.querySelectorAll('[data-method]').forEach(b=>b.addEventListener('click',()=>{pause();set({method:b.dataset.method,phase:state.phase===0?1:state.phase});}));
  document.querySelectorAll('[data-phase]').forEach(b=>b.addEventListener('click',()=>{pause();set({phase:Number(b.dataset.phase)});}));
  $('capacity').addEventListener('input',e=>{pause();set({capacity:Number(e.target.value),phase:2});});
  $('top-view').addEventListener('click',()=>{state.top=!state.top;scene?.setView(state.top);$('top-view').setAttribute('aria-pressed',state.top);});
  $('reset-view').addEventListener('click',()=>{state.top=false;scene?.reset();});
  $('play').addEventListener('click',()=>{if(playing)pause();else{playing=true;playStep();}});
  $('restart').addEventListener('click',()=>{pause();storyIndex=0;playing=true;playStep();});
  $('evidence-button').addEventListener('click',()=>$('evidence').showModal());$('close-evidence').addEventListener('click',()=>$('evidence').close());
  $('source-data').innerHTML=[data.depot,...data.stops].map(p=>`<tr><td>${p.id} ${p.name}</td><td>(${p.x}, ${p.y})</td><td>${p.demand}</td></tr>`).join('');
  render();
})();
