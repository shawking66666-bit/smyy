import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import './src/model.js';
const root=path.dirname(fileURLToPath(import.meta.url));
const data=JSON.parse(fs.readFileSync(path.join(root,'data.json'),'utf8'));
const planner=DeliveryModel.createPlanner(data),stops=data.stops,n=stops.length;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const candidates=[];
function permute(prefix,remaining){
  if(remaining.length){for(const i of remaining)permute([...prefix,i],remaining.filter(j=>j!==i));return;}
  for(let cuts=0;cuts<(1<<(n-1));cuts++){
    let last=data.depot,load=0,maxLoad=0,km=0,trips=1;
    for(let i=0;i<n;i++){
      const point=stops[prefix[i]];km+=dist(last,point);load+=point.demand;last=point;
      if(i===n-1||(cuts&(1<<i))){km+=dist(last,data.depot);maxLoad=Math.max(maxLoad,load);load=0;last=data.depot;if(i<n-1)trips++;}
    }
    candidates.push({maxLoad,cost:km*data.unitCost+trips*data.dispatchCost});
  }
}
permute([],stops.map((_,i)=>i));
const results=[];let previous=Infinity;
for(let capacity=10;capacity<=28;capacity++){
  const optimum=planner.solve(capacity),greedy=planner.greedy(capacity);
  const brute=Math.min(...candidates.filter(c=>c.maxLoad<=capacity).map(c=>c.cost));
  assert.ok(Math.abs(optimum.cost-brute)<1e-7,`Independent exhaustive check at capacity ${capacity}`);
  assert.ok(optimum.cost<=previous+1e-7,'Relaxing capacity must not worsen minimum cost');previous=optimum.cost;
  for(const plan of [optimum,greedy]){
    assert.deepEqual(plan.routes.flatMap(r=>r.ids).sort(),stops.map(s=>s.id).sort());
    assert.ok(plan.routes.every(r=>r.load<=capacity&&r.sequence[0].id==='O'&&r.sequence.at(-1).id==='O'));
    assert.ok(plan.routes.every(r=>r.load===r.ids.reduce((sum,id)=>sum+stops.find(s=>s.id===id).demand,0)));
  }
  assert.ok(optimum.cost<=greedy.cost+1e-7);
  results.push({capacity,optimalCost:optimum.cost,greedyCost:greedy.cost,trips:optimum.vehicles,independentExhaustiveCost:brute});
}
const report={status:'PASS',method:'Independent enumeration of all 720 full permutations and 32 cut patterns, compared with subset-tour partition DP',candidateCount:candidates.length,capacitiesTested:results.length,results};
fs.writeFileSync(path.join(root,'model-verification.json'),JSON.stringify(report,null,2));
console.log('PASS: independent exhaustive verification, 19 capacities,',candidates.length,'candidate routes/partitions');
