import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import T from './vendor/three-r128.min.js';
import './src/model.js';
const root=path.dirname(fileURLToPath(import.meta.url)),data=JSON.parse(fs.readFileSync(path.join(root,'model-data.json'),'utf8')),M=SolarModel,checks=[];
function check(condition,name,detail){checks.push({name,pass:!!condition,detail});assert.ok(condition,name);}
const faces=M.facades(data),height=data.given.floors*data.assumptions.floorHeight;
for(const f of faces)check(Math.abs(f.count*f.windowWidth*f.windowHeight/(f.length*height)-f.wwr)<1e-12,'Window area preserves original '+f.id+' WWR',f.wwr);
let sunChecks=0;for(const latitude of [25,60])for(const day of [80,172,355])for(const hour of [6,8,10.5,12,16,18]){const s=M.sunPosition(latitude,day,hour);assert.ok(Math.abs(s.east**2+s.up**2+s.south**2-1)<1e-12);if(hour<12)assert.ok(s.east>=0);if(hour>12)assert.ok(s.east<=0);if(hour===12)assert.ok(Math.abs(s.altitude-(90-Math.abs(latitude-s.declination)))<1e-9);sunChecks++;}check(true,'Solar vector norm, east/west sign and independent solar-noon identity',sunChecks);
let rayCount=0,maxConvergenceError=0;let seed=7123;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
for(const state of [{latitude:25,day:80,hour:10.5,depth:1,fins:0},{latitude:25,day:172,hour:16,depth:1.5,fins:.6},{latitude:60,day:355,hour:12,depth:1,fins:0},{latitude:25,day:80,hour:8,depth:2,fins:.6}]){
  const sun=M.sunPosition(state.latitude,state.day,state.hour);
  for(const f of faces){
    const local=M.localSun(sun,f.angle);if(local.up<=0||local.normal<=0)continue;const a=data.assumptions,material=new T.MeshBasicMaterial({side:T.DoubleSide});
    const top=new T.Mesh(new T.PlaneGeometry(f.windowWidth+2*a.overhangSideExtension,state.depth),material);top.rotation.x=-Math.PI/2;top.position.set(0,f.windowHeight+a.overhangGap,state.depth/2);top.updateMatrixWorld();const obstacles=[top];
    if(state.fins>0)for(const side of [-1,1]){const fin=new T.Mesh(new T.PlaneGeometry(state.fins,f.windowHeight+a.overhangGap),material);fin.rotation.y=Math.PI/2;fin.position.set(side*(f.windowWidth/2+a.overhangSideExtension),(f.windowHeight+a.overhangGap)/2,state.fins/2);fin.updateMatrixWorld();obstacles.push(fin);}
    for(let i=0;i<180;i++){const x=(rand()-.5)*f.windowWidth,y=rand()*f.windowHeight;const ray=new T.Raycaster(new T.Vector3(x,y,0),new T.Vector3(local.along,local.up,local.normal).normalize());const meshBlocked=ray.intersectObjects(obstacles,false).length>0;assert.equal(M.blockedAt(x,y,f,local,state.depth,state.fins,a),meshBlocked,'Independent triangle ray intersection');rayCount++;}
    const coarse=M.windowExposure(f,sun,state.depth,state.fins,a,32),fine=M.windowExposure(f,sun,state.depth,state.fins,a,160);maxConvergenceError=Math.max(maxConvergenceError,Math.abs(coarse.fraction-fine.fraction));
    for(const object of obstacles)object.geometry.dispose();material.dispose();
  }
}
check(true,'Geometric blocker compared with actual Three.js triangle ray intersections',rayCount);check(maxConvergenceError<.04,'32-grid shading compared with 160-grid calculation',{maxAbsoluteFractionError:maxConvergenceError});
const south=faces[0],noon=M.sunPosition(60,355,12),local=M.localSun(noon,0),depth=1;const analytical=Math.max(0,Math.min(1,1-(depth*local.up/local.normal-data.assumptions.overhangGap)/south.windowHeight));const sampled=M.windowExposure(south,noon,depth,0,data.assumptions,160);check(Math.abs(sampled.fraction-analytical)<.01,'Finite top shade agrees with independent frontal cross-section formula',{analytical,sampled:sampled.fraction});
const scenarioResults=[];
for(const latitude of [25,60])for(const day of [80,172,355]){
  let previous=Infinity;
  for(const d of [0,.5,1,1.5,2]){const state={latitude,day,hour:12,depth:d,fins:0,mass:'heavy'},report=M.dayAnalysis(data,state);assert.ok(report.energy>=0&&report.energy<=report.baseline+1e-8);assert.ok(report.energy<=previous+1e-6);previous=report.energy;assert.ok(report.curve.every(p=>p.light>=0&&p.heavy>=0));
    for(const [key,capacity]of [['light',data.assumptions.lightCapacity],['heavy',data.assumptions.heavyCapacity]]){const at22=report.curve.find(p=>p.hour===22)[key],at24=report.curve.at(-1)[key];assert.ok(Math.abs(at24-at22*Math.exp(-data.assumptions.heatLoss*2/capacity))<1e-7,'Nighttime exponential decay');}
    scenarioResults.push({latitude,day,depth:d,beamEnergyKWh:report.energy,unshadedBeamEnergyKWh:report.baseline,lightPeakK:report.lightPeak,heavyPeakK:report.heavyPeak});
  }
}
check(true,'Daily nonnegative energy, shading monotonicity and analytic nighttime thermal decay',scenarioResults.length);
const report={status:'PASS',checks,scenarioResults,scope:'Physical model consistency and independent ray intersection verification. No measured building energy performance validation.'};fs.writeFileSync(path.join(root,'model-verification.json'),JSON.stringify(report,null,2));console.log('PASS',checks.length,'model checks;',rayCount,'independent rays;',scenarioResults.length,'daily scenarios; grid error',maxConvergenceError);
