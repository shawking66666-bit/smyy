globalThis.SolarModel=(()=>{
  const rad=Math.PI/180,deg=180/Math.PI;
  function sunPosition(latitude,day,hour){
    const gamma=2*Math.PI/365*(day-1+(hour-12)/24);
    const declination=.006918-.399912*Math.cos(gamma)+.070257*Math.sin(gamma)-.006758*Math.cos(2*gamma)+.000907*Math.sin(2*gamma)-.002697*Math.cos(3*gamma)+.00148*Math.sin(3*gamma);
    const phi=latitude*rad,h=(hour-12)*15*rad;
    const east=-Math.cos(declination)*Math.sin(h),up=Math.sin(phi)*Math.sin(declination)+Math.cos(phi)*Math.cos(declination)*Math.cos(h),south=Math.sin(phi)*Math.cos(declination)*Math.cos(h)-Math.cos(phi)*Math.sin(declination);
    return {east,up,south,altitude:Math.asin(Math.max(-1,Math.min(1,up)))*deg,azimuth:(Math.atan2(east,-south)*deg+360)%360,declination:declination*deg};
  }
  function facades(data){
    const g=data.given,a=data.assumptions,height=g.floors*a.floorHeight;
    return [{id:'south',label:'南',length:g.length,wwr:g.southWWR,columns:a.southNorthColumns,angle:0},{id:'east',label:'东',length:g.width,wwr:g.otherWWR,columns:a.eastWestColumns,angle:Math.PI/2},{id:'west',label:'西',length:g.width,wwr:g.otherWWR,columns:a.eastWestColumns,angle:-Math.PI/2},{id:'north',label:'北',length:g.length,wwr:g.otherWWR,columns:a.southNorthColumns,angle:Math.PI}].map(f=>({...f,area:f.length*height*f.wwr,count:f.columns*g.floors,windowHeight:a.windowHeight,windowWidth:f.length*height*f.wwr/(f.columns*g.floors*a.windowHeight)}));
  }
  function localSun(sun,angle){return {normal:sun.east*Math.sin(angle)+sun.south*Math.cos(angle),along:sun.east*Math.cos(angle)-sun.south*Math.sin(angle),up:sun.up};}
  function blockedAt(x,y,window,sun,depth,fins,assumptions){
    const half=window.windowWidth/2,top=window.windowHeight+assumptions.overhangGap;
    const t=(top-y)/sun.up,atX=x+t*sun.along,atZ=t*sun.normal;
    if(atZ>=0&&atZ<=depth&&atX>=-half-assumptions.overhangSideExtension&&atX<=half+assumptions.overhangSideExtension)return true;
    if(fins>0&&Math.abs(sun.along)>1e-10){
      const side=sun.along>0?half+assumptions.overhangSideExtension:-half-assumptions.overhangSideExtension;
      const sideT=(side-x)/sun.along,sideY=y+sideT*sun.up,sideZ=sideT*sun.normal;
      if(sideT>=0&&sideZ>=0&&sideZ<=fins&&sideY>=0&&sideY<=top)return true;
    }
    return false;
  }
  function windowExposure(window,sun,depth,fins,assumptions,resolution=32,wantMask=false){
    const local=localSun(sun,window.angle),available=local.up>0&&local.normal>1e-8;
    if(!available)return {available:false,fraction:0,blocked:null,normal:0,mask:wantMask?Array(resolution*resolution).fill(false):null,resolution};
    let lit=0;const mask=wantMask?[]:null;
    for(let row=0;row<resolution;row++)for(let col=0;col<resolution;col++){
      const x=(col+.5)/resolution*window.windowWidth-window.windowWidth/2,y=window.windowHeight*(1-(row+.5)/resolution);
      const visible=!blockedAt(x,y,window,local,depth,fins,assumptions);if(visible)lit++;if(mask)mask.push(visible);
    }
    return {available:true,fraction:lit/(resolution*resolution),blocked:1-lit/(resolution*resolution),normal:local.normal,mask,resolution};
  }
  function evaluate(data,state,resolution=32,wantMask=false){
    const sun=sunPosition(state.latitude,state.day,state.hour),a=data.assumptions;
    const faces=facades(data).map(f=>{const exposure=windowExposure(f,sun,state.depth,state.fins,a,resolution,wantMask),unshaded=a.beamIrradiance*exposure.normal*f.area*a.glassSolarGain/1000;return {...f,...exposure,unshaded,power:unshaded*exposure.fraction};});
    return {sun,faces,total:faces.reduce((s,f)=>s+f.power,0),unshaded:faces.reduce((s,f)=>s+f.unshaded,0)};
  }
  function dayAnalysis(data,state){
    const a=data.assumptions,south=facades(data)[0],dt=1/12,loss=a.heatLoss;
    const capacities=[a.lightCapacity,a.heavyCapacity],temperatures=[0,0],curve=[];
    let energy=0,baseline=0;
    for(let i=0;i<288;i++){
      const hour=(i+.5)*dt,sun=sunPosition(state.latitude,state.day,hour);
      const faces=facades(data);let total=0,unshaded=0,southPower=0;
      for(const f of faces){const e=windowExposure(f,sun,state.depth,state.fins,a,18),q=a.beamIrradiance*e.normal*f.area*a.glassSolarGain/1000;total+=q*e.fraction;unshaded+=q;if(f.id==='south')southPower=a.beamIrradiance*e.normal*south.windowWidth*south.windowHeight*a.glassSolarGain*e.fraction/1000;}
      energy+=total*dt;baseline+=unshaded*dt;
      for(let k=0;k<2;k++){const decay=Math.exp(-loss*dt/capacities[k]);temperatures[k]=temperatures[k]*decay+southPower/loss*(1-decay);}
      if(i%3===2)curve.push({hour:(i+1)*dt,light:temperatures[0],heavy:temperatures[1],solar:southPower});
    }
    return {curve:[{hour:0,light:0,heavy:0,solar:0},...curve],energy,baseline,reduction:baseline>0?1-energy/baseline:0,lightPeak:Math.max(...curve.map(p=>p.light)),heavyPeak:Math.max(...curve.map(p=>p.heavy))};
  }
  return {sunPosition,facades,localSun,blockedAt,windowExposure,evaluate,dayAnalysis};
})();
