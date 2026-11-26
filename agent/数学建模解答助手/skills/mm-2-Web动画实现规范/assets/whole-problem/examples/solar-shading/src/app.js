(()=>{
  const data=JSON.parse(document.getElementById('model-data').textContent),$=id=>document.getElementById(id),state={...data.defaultState,cutaway:false};
  let scene,playing=false,storyIndex=0,timer=0,lastDailyKey='',daily;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const time=hour=>`${Math.floor(hour).toString().padStart(2,'0')}:${Math.round(hour%1*60).toString().padStart(2,'0')}`;
  const season=day=>({80:'春分',172:'夏至',355:'冬至'})[day];
  try{scene=new ShadingScene($('scene'),$('labels'),data);}catch(error){$('scene').replaceChildren();$('labels').replaceChildren();$('fallback').hidden=false;document.body.dataset.renderer='svg';window.__rendererFailure=error.stack;}
  function thermalChart(day){
    const svg=$('thermal-chart'),width=svg.clientWidth||600,height=144,left=29,right=8,top=12,bottom=23,w=width-left-right,h=height-top-bottom;
    const points=day.curve.filter(p=>p.hour>=6),maximum=Math.max(6,Math.ceil(Math.max(day.lightPeak,day.heavyPeak)/3)*3),x=t=>left+(t-6)/18*w,y=v=>height-bottom-v/maximum*h;
    let content='';for(let i=0;i<4;i++){const v=i*maximum/3;content+=`<line x1="${left}" y1="${y(v)}" x2="${width-right}" y2="${y(v)}" stroke="#eaf5f3"/><text x="${left-7}" y="${y(v)+3}" text-anchor="end" font-size="9" fill="#a3b0c1">${v.toFixed(0)}</text>`;}
    for(const t of [6,12,18,24])content+=`<text x="${x(t)}" y="${height-5}" text-anchor="middle" font-size="9" fill="#a3b0c1">${String(t).padStart(2,'0')}:00</text>`;
    ['light','heavy'].forEach(key=>{const selected=key===state.mass,color=key==='heavy'?'#54d4c5':'#accdc9';content+=`<path data-thermal="${key}" d="${points.map((p,i)=>`${i?'L':'M'}${x(p.hour).toFixed(2)},${y(p[key]).toFixed(2)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${selected?2.5:1.5}" opacity="${selected?1:.65}"/>`;});
    const idx=state.hour*4,low=Math.floor(idx),f=idx-low,curve=day.curve,value=curve[low][state.mass]*(1-f)+(curve[Math.min(curve.length-1,low+1)][state.mass])*f;
    content+=`<line x1="${x(state.hour)}" y1="${top}" x2="${x(state.hour)}" y2="${height-bottom}" stroke="#a6dbd5" stroke-dasharray="3 3"/><circle id="thermal-dot" cx="${x(state.hour)}" cy="${y(value)}" r="3.5" fill="#3cd3c1" stroke="white" stroke-width="2"/>`;
    svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.innerHTML=content;$('thermal-caption').textContent=`当前 ${state.mass==='heavy'?'重质':'轻质'}元温升 ${value.toFixed(2)} K`;
    return value;
  }
  function fallback(result){
    if($('fallback').hidden)return;const south=result.faces[0],N=south.resolution,x=219,y=171,W=150,H=108;
    let cells='';south.mask.forEach((lit,i)=>{cells+=`<rect x="${x+i%N*W/N}" y="${y+Math.floor(i/N)*H/N}" width="${W/N+.2}" height="${H/N+.2}" fill="${lit?'#efbd66':'#4c948c'}"/>`;});
    const D=state.depth*48,profile=south.available?Math.atan2(result.sun.up,south.normal):Math.PI/4;
    $('fallback-scene').innerHTML=`<rect width="700" height="420" fill="#effaf9"/><rect x="170" y="100" width="255" height="240" rx="6" fill="#d6eae8"/><rect x="215" y="167" width="158" height="116" fill="#a3ccc7"/>${cells}<rect x="213" y="157" width="${Math.max(2,D)}" height="7" fill="#4ea298"/><circle cx="${440+Math.cos(profile)*80}" cy="${230-Math.sin(profile)*150}" r="16" fill="#efbd66"/><line x1="${440+Math.cos(profile)*80}" y1="${230-Math.sin(profile)*150}" x2="${x+W}" y2="${y+H/2}" stroke="#d69a40" stroke-width="2" stroke-dasharray="6 5"/><text x="297" y="365" font-size="13" text-anchor="middle" fill="#607b9d">南窗局部 · ${south.available?`直射遮挡 ${(south.blocked*100).toFixed(1)}%`:'此时无正面直射'}</text><text x="510" y="300" font-size="12" text-anchor="middle" fill="#8a9cb4">太阳高度 ${result.sun.altitude.toFixed(1)}°</text>`;
  }
  function render(){
    const result=SolarModel.evaluate(data,state,32,true),key=[state.latitude,state.day,state.depth,state.fins].join('|');
    if(key!==lastDailyKey){daily=SolarModel.dayAnalysis(data,state);lastDailyKey=key;}
    $('scene-title').textContent=`Academic Hall North · ${season(state.day)}`;$('scene-clock').textContent=time(state.hour);$('hour-value').value=time(state.hour);$('depth-value').value=`${state.depth.toFixed(2)} m`;$('hour').value=state.hour;$('depth').value=state.depth;
    $('hour').style.setProperty('--fill',`${(state.hour-6)/12*100}%`);$('depth').style.setProperty('--fill',`${state.depth/2*100}%`);
    $('altitude').innerHTML=`${result.sun.altitude.toFixed(1)}<small>°</small>`;$('shade').innerHTML=result.faces[0].available?`${(result.faces[0].blocked*100).toFixed(1)}<small>%</small>`:'<small>无正面直射</small>';$('power').innerHTML=`${result.total.toFixed(1)}<small>kW</small>`;
    for(const [attribute,field]of [['lat','latitude'],['day','day'],['mass','mass']])document.querySelectorAll(`[data-${attribute}]`).forEach(b=>{const active=String(state[field])===b.dataset[attribute];b.classList.toggle('active',active);b.setAttribute('aria-pressed',active);});
    $('fins').setAttribute('aria-pressed',state.fins>0);$('cutaway').setAttribute('aria-pressed',state.cutaway);$('cutaway').textContent=state.cutaway?'恢复屋顶':'透视屋顶';
    const max=Math.max(1,...result.faces.map(f=>f.unshaded));$('facade-bars').innerHTML=result.faces.map(f=>`<div class="facade-row" data-face="${f.id}"><span>${f.label}侧</span><div class="bar-stage"><i style="width:${f.unshaded/max*100}%"></i><b style="width:${f.power/max*100}%"></b></div><output>${f.power.toFixed(1)}</output></div>`).join('');
    const temperature=thermalChart(daily);
    let title,text;
    if(result.sun.up<=0){title='太阳已在地平线下';text='直射输入归零。蓄热元中剩余的温升仍按热容与散热系数逐渐衰减；几何遮阳不能替代热响应分析。';}
    else if(state.latitude===60&&state.day===355){title='高纬冬季 要留住低角度阳光';text=`太阳高度仅 ${result.sun.altitude.toFixed(1)}°。应比较冬季得热与蓄热释放，同时用真实气象数据核算采暖需求。`;}
    else if(state.day===172){title='正午遮住了 早晚呢';text=`查看东西立面的读数，再把时刻拖到早晚。全年评价需要多个朝向和全天过程，不能只看夏至正午。`;}
    else if(state.depth===0&&state.fins===0){title='先建立无遮阳基准';text='此时窗面只受太阳方向影响。增加挑檐后，对比同一时刻的入射能量，才能把变化归因于设计。';}
    else{title='遮阳和冬季得热需要一起考虑';text=`当前设计使本日模型直射得热较无遮阳基准减少 ${(daily.reduction*100).toFixed(1)}%。这是晴空假设下的比较，不是年度节能率。`;}
    $('insight-title').textContent=title;$('insight-text').textContent=text;
    scene?.update(state,result);scene?.setCutaway(state.cutaway);fallback(result);
    window.solarDemo.snapshot={state:{...state},result,daily,temperature};
  }
  function set(patch){Object.assign(state,patch);render();}
  function pause(){playing=false;clearTimeout(timer);$('play').querySelector('span').textContent=storyIndex?'继续分析':'播放整题分析';$('play').querySelector('path').setAttribute('d','m9 5 11 7-11 7Z');}
  const story=[
    {chain:0,label:'从原题对象开始',text:'原题给定一栋 60 × 24 米、两层的教学楼。南侧窗墙比 45%，其余立面 30%。其余参数必须明确作为模型假设。',state:{latitude:25,day:80,hour:10.5,depth:0,fins:0,mass:'heavy',cutaway:false}},
    {chain:0,label:'让太阳走起来',text:'只看正午会漏掉早晚斜射。改变真太阳时，观察太阳方向以及不同朝向的窗面入射。',state:{hour:8}},
    {chain:1,label:'先把几何变成可计算的面积',text:'光线要先照到立面，再穿过窗户。背向太阳的窗面没有正面直射，但这不等于整栋楼没有热负荷。',state:{hour:12}},
    {chain:2,label:'加上水平挑檐',text:'把挑檐加深到 1 米。蓝色区域是被遮挡的窗面，金色区域仍可被直射。面积和入射角共同决定直射得热。',state:{depth:1}},
    {chain:2,label:'检查夏季早晚',text:'切换到夏至下午。比较水平挑檐加侧翼前后的四个朝向，不能把南窗的表现代表整栋楼。',state:{day:172,hour:16,fins:.6}},
    {chain:3,label:'把热容放进评价链',text:'在高纬冬季保留太阳得热，再比较轻质与重质响应元。曲线来自同一扇南窗，表示相对环境的温升。',state:{latitude:60,day:355,hour:12,depth:1,fins:0,mass:'light',cutaway:true}},
    {chain:3,label:'观察延后的释放',text:'增加有效热容并观察傍晚：较大的热容改变升温峰值和释放时刻。它不是凭空增加能量。',state:{mass:'heavy',hour:17}},
    {chain:4,label:'把链条迁移到新场地与新建筑',text:'整题最终要共同评价日照、采光、冷热需求与长期气候。新建原型可沿用这条链，但需另定体形、窗分布和真实气象输入。',state:{latitude:25,day:80,hour:10.5,depth:1,fins:0,mass:'heavy',cutaway:false}}
  ];
  function playStep(){const step=story[storyIndex];set(step.state);document.querySelectorAll('[data-chain]').forEach(el=>el.classList.toggle('active',Number(el.dataset.chain)===step.chain));$('story-label').textContent=`${storyIndex+1} / ${story.length} · ${step.label}`;$('story-text').textContent=step.text;$('story-progress').style.width=`${(storyIndex+1)/story.length*100}%`;$('play').querySelector('span').textContent='暂停分析';$('play').querySelector('path').setAttribute('d','M8 5v14 M16 5v14');timer=setTimeout(()=>{storyIndex++;if(storyIndex===story.length){storyIndex=0;pause();$('play').querySelector('span').textContent='重播整题分析';}else if(playing)playStep();},6500);}
  window.solarDemo={data,set,get scene(){return scene;},snapshot:null};
  document.querySelectorAll('[data-lat]').forEach(b=>b.addEventListener('click',()=>{pause();set({latitude:Number(b.dataset.lat)});}));document.querySelectorAll('[data-day]').forEach(b=>b.addEventListener('click',()=>{pause();set({day:Number(b.dataset.day)});}));document.querySelectorAll('[data-mass]').forEach(b=>b.addEventListener('click',()=>{pause();set({mass:b.dataset.mass,cutaway:true});}));
  $('hour').addEventListener('input',e=>{pause();set({hour:Number(e.target.value)});});$('depth').addEventListener('input',e=>{pause();set({depth:Number(e.target.value)});});$('fins').addEventListener('click',()=>{pause();set({fins:state.fins?0:.6});});$('cutaway').addEventListener('click',()=>set({cutaway:!state.cutaway}));$('reset-camera').addEventListener('click',()=>scene?.reset());$('reset-state').addEventListener('click',()=>{pause();set({...data.defaultState,cutaway:false});});
  $('source-open').addEventListener('click',()=>$('sources').showModal());$('source-close').addEventListener('click',()=>$('sources').close());$('play').addEventListener('click',()=>{if(playing)pause();else{playing=true;playStep();}});$('replay').addEventListener('click',()=>{pause();storyIndex=0;playing=true;playStep();});
  new ResizeObserver(()=>{if(daily)thermalChart(daily);}).observe($('thermal-chart'));
  render();
})();
