/* Exact subset tours and partition dynamic programming for the supplied small instance. */
globalThis.DeliveryModel = {
  createPlanner(data) {
    const stops=data.stops, depot=data.depot, n=stops.length, full=(1<<n)-1;
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    const loads=Array(1<<n).fill(0), tours=Array(1<<n);
    tours[0]={distance:0,order:[]};
    for(let mask=1;mask<=full;mask++){
      const members=stops.map((_,i)=>i).filter(i=>mask&(1<<i));
      loads[mask]=members.reduce((s,i)=>s+stops[i].demand,0);
      let best=Infinity,order=[];
      function visit(current,remaining,len,route){
        if(!remaining.length){const total=len+distance(current,depot);if(total<best-1e-9){best=total;order=route.slice();}return;}
        for(const i of remaining)visit(stops[i],remaining.filter(j=>j!==i),len+distance(current,stops[i]),[...route,i]);
      }
      visit(depot,members,0,[]);tours[mask]={distance:best,order};
    }
    function summarize(routes){
      const trips=routes.map(order=>{const sequence=[depot,...order.map(i=>stops[i]),depot];return {ids:order.map(i=>stops[i].id),load:order.reduce((s,i)=>s+stops[i].demand,0),distance:sequence.slice(1).reduce((s,p,i)=>s+distance(sequence[i],p),0),sequence};});
      const km=trips.reduce((s,r)=>s+r.distance,0);
      return {routes:trips,distance:km,vehicles:trips.length,cost:km*data.unitCost+trips.length*data.dispatchCost};
    }
    function solve(capacity){
      const dp=Array(1<<n).fill(Infinity),pick=Array(1<<n).fill(0);dp[0]=0;
      for(let mask=1;mask<=full;mask++){
        const first=mask&-mask;
        for(let sub=mask;sub;sub=(sub-1)&mask){
          if(!(sub&first)||loads[sub]>capacity)continue;
          const cost=tours[sub].distance*data.unitCost+data.dispatchCost+dp[mask^sub];
          if(cost<dp[mask]-1e-9){dp[mask]=cost;pick[mask]=sub;}
        }
      }
      const routes=[];for(let mask=full;mask;){const sub=pick[mask];if(!sub)throw Error('容量无法容纳单点需求');routes.push(tours[sub].order);mask^=sub;}
      return summarize(routes);
    }
    function greedy(capacity){
      const remaining=new Set(stops.map((_,i)=>i)),routes=[];
      while(remaining.size){
        let current=depot,load=0;const route=[];
        while(true){const fitting=[...remaining].filter(i=>load+stops[i].demand<=capacity).sort((a,b)=>distance(current,stops[a])-distance(current,stops[b])||a-b);if(!fitting.length)break;const i=fitting[0];route.push(i);load+=stops[i].demand;current=stops[i];remaining.delete(i);}
        if(!route.length)throw Error('容量无法容纳单点需求');routes.push(route);
      }
      return summarize(routes);
    }
    return {solve,greedy,distance,summarize};
  }
};
