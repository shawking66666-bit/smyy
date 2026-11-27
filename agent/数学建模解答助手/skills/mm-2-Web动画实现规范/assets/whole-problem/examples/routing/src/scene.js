globalThis.DeliveryScene=class {
  constructor(host,labelHost,data,onSelect){
    this.host=host;this.labels=labelHost;this.data=data;this.onSelect=onSelect;this.lines=[];this.pointMeshes=new Map();this.labelEls=new Map();this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;this.yaw=-.48;this.targetYaw=-.48;this.pitch=.8;this.targetPitch=.8;this.radius=24;this.selected=null;this.plan=null;this.phase=1;this.morph=1;this.alive=true;
    this.mount();
  }
  mount(){
    const T=THREE;
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));this.renderer.setClearColor(0xf3fcfb,0);this.renderer.outputEncoding=T.sRGBEncoding;this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFSoftShadowMap;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.88;this.host.appendChild(this.renderer.domElement);
    this.scene=new T.Scene();this.scene.fog=new T.Fog(0xf2fcfb,38,64);this.camera=new T.PerspectiveCamera(37,1,.1,100);this.center=new T.Vector3(0,0,0);
    this.scene.add(new T.HemisphereLight(0xffffff,0x91c0bb,.8));const sun=new T.DirectionalLight(0xfff6e7,.95);sun.position.set(-8,19,6);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-13,right:13,top:13,bottom:-13,near:1,far:50});sun.shadow.bias=-.0005;this.scene.add(sun);const fill=new T.DirectionalLight(0xbff7f1,.3);fill.position.set(10,10,-10);this.scene.add(fill);
    const box=(w,h,d,color,x,y,z,parent=this.scene)=>{const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,roughness:.76,metalness:.02}));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;};
    box(17,.32,15,0xbae0db,0,-.32,0);box(16.6,.08,14.6,0xe8f6f4,0,-.12,0);
    const grid=new T.GridHelper(16,16,0xd1e9e7,0xe7f4f3);grid.position.y=-.066;this.scene.add(grid);
    for(const x of [-7.5,-3.6,0,3.6,7.5])box(.34,.015,14.5,0xe5f4f2,x,-.055,0);
    for(const z of [-6.5,-3,0,3.4,6.5])box(16.5,.015,.34,0xe5f4f2,0,-.054,z);
    const parks=[[-5.2,-.6],[-1.3,-4.8],[1.5,2.3],[6,4.6],[-5,5.5],[5.8,-5.7]];
    parks.forEach(([x,z],i)=>{box(1.3,.03,.85,0xd7ece6,x,-.02,z);for(let k=0;k<3;k++){box(.07,.3,.07,0xb8c4bf,x-.35+k*.35,.13,z);const tree=new T.Mesh(new T.IcosahedronGeometry(.25,1),new T.MeshStandardMaterial({color:i%2?0x97b9ae:0xa9cbb7,roughness:1}));tree.position.set(x-.35+k*.35,.5,z);tree.castShadow=true;this.scene.add(tree);}});
    const decor=[[-7,5.1,.8],[-6.8,-6,1.2],[-3,-6,.7],[.4,-5,1.1],[6.8,5.7,1.5],[7,-2,1.2],[-7.1,-1.8,1],[1,6.5,.8]];
    decor.forEach(([x,z,h])=>{box(.8,h,.75,0xe3f3f1,x,h/2,z);box(.83,.045,.78,0xd7eeeb,x,h+.02,z);for(let k=.25;k<h;k+=.3)box(.82,.025,.76,0xcceae6,x,k,z);});
    const warehouse=new T.Group();warehouse.position.set(0,0,0);this.scene.add(warehouse);box(1.75,.85,1.2,0xe9fcfa,0,.425,0,warehouse);box(1.86,.13,1.32,0x4ae9d6,0,.91,0,warehouse);box(.65,.62,.04,0x8be3d8,0,.31,.63,warehouse);box(2.3,.025,1.9,0xddf8f5,0,.02,0,warehouse);for(let x=-.7;x<=.7;x+=.35)box(.2,.28,.045,0xf6fefd,x,.57,.64,warehouse);
    this.depotRing=new T.Mesh(new T.RingGeometry(1.25,1.29,64),new T.MeshBasicMaterial({color:0x59ebda,transparent:true,opacity:.25,side:T.DoubleSide}));this.depotRing.rotation.x=-Math.PI/2;this.depotRing.position.y=.04;this.scene.add(this.depotRing);
    [this.data.depot,...this.data.stops].forEach((p,index)=>{
      let group;
      if(index){group=new T.Group();group.position.set(p.x,0,p.y);this.scene.add(group);const h=1+p.demand*.12;box(.95,h,.85,0xf3fefc,0,h/2,0,group);box(1.03,.12,.93,0x7ae0d4,0,h+.04,0,group);box(.99,.07,.87,0x80d6cc,0,h*.5,0,group);for(let a=-.29;a<=.3;a+=.29)box(.14,.21,.025,0x5eb1a7,a,h*.65,.44,group);
        const pedestal=new T.Mesh(new T.CylinderGeometry(.83,.83,.045,40),new T.MeshStandardMaterial({color:0xe7f9f7,roughness:.9}));pedestal.position.y=.04;group.add(pedestal);
        const dot=new T.Mesh(new T.SphereGeometry(.12,16,12),new T.MeshStandardMaterial({color:0x4ae9d6,emissive:0x2ba395,emissiveIntensity:.2}));dot.position.y=h+.3;group.add(dot);
        const ring=new T.Mesh(new T.RingGeometry(.85,.9,48),new T.MeshBasicMaterial({color:0x43e8d5,transparent:true,opacity:0,side:T.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=.075;group.add(ring);this.pointMeshes.set(p.id,{group,dot,ring,h});
      }
      const label=document.createElement('button');label.className='point-label';label.dataset.point=p.id;label.setAttribute('aria-label',index?`${p.name}，需求 ${p.demand} 件`:'配送中心');label.innerHTML=index?`<b>${p.id}</b>${p.name}<em>${p.demand}件</em>`:'<b>O</b>配送中心';label.addEventListener('click',()=>this.onSelect(p.id));this.labels.append(label);this.labelEls.set(p.id,label);
    });
    this.raycaster=new T.Raycaster();this.pointer=new T.Vector2();this.drag=null;
    const canvas=this.renderer.domElement;
    canvas.addEventListener('pointerdown',e=>{this.drag={x:e.clientX,y:e.clientY,yaw:this.targetYaw,pitch:this.targetPitch,moved:false};canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener('pointermove',e=>{if(!this.drag)return;const dx=e.clientX-this.drag.x,dy=e.clientY-this.drag.y;if(Math.abs(dx)+Math.abs(dy)>5)this.drag.moved=true;this.targetYaw=this.drag.yaw-dx*.006;this.targetPitch=THREE.MathUtils.clamp(this.drag.pitch+dy*.004,.45,1.45);});
    canvas.addEventListener('pointerup',e=>{if(this.drag&&!this.drag.moved){const r=canvas.getBoundingClientRect();this.pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);this.raycaster.setFromCamera(this.pointer,this.camera);const found=this.raycaster.intersectObjects([...this.pointMeshes.values()].map(v=>v.group),true);if(found.length){let object=found[0].object;while(object.parent!==this.scene)object=object.parent;const item=[...this.pointMeshes].find(([,v])=>v.group===object);if(item)this.onSelect(item[0]);}}this.drag=null;});
    canvas.addEventListener('pointercancel',()=>this.drag=null);
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.host);this.resize();this.frame(0);
  }
  resize(){const w=this.host.clientWidth,h=this.host.clientHeight;this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.fov=w<500?47:37;this.camera.updateProjectionMatrix();}
  sampleRoute(sequence){
    const T=THREE,parts=[];let distance=0;
    for(let i=0;i<sequence.length-1;i++){const a=sequence[i],b=sequence[i+1],length=Math.hypot(b.x-a.x,b.y-a.y);parts.push({a,b,length,start:distance});distance+=length;}
    return Array.from({length:97},(_,i)=>{const target=i/96*distance;const seg=parts.find(p=>p.start+p.length>=target-1e-8)||parts.at(-1);const u=Math.max(0,Math.min(1,(target-seg.start)/seg.length));return new T.Vector3(seg.a.x+(seg.b.x-seg.a.x)*u,.16+Math.sin(u*Math.PI)*.22,seg.a.y+(seg.b.y-seg.a.y)*u);});
  }
  update({plan,phase,selected}){
    const T=THREE;this.plan=plan;this.phase=phase;this.selected=selected;this.morph=0;
    const colors=[0x42e8d4,0x12a5a0,0xa08bd2,0xcb9b51];
    const visible=phase!==0;
    const routes=[...plan.routes].sort((a,b)=>Math.min(...a.ids.map(x=>x.charCodeAt(0)))-Math.min(...b.ids.map(x=>x.charCodeAt(0))));
    for(let i=0;i<Math.max(this.lines.length,routes.length);i++){
      let record=this.lines[i];const route=routes[i];
      if(!record&&route){
        const mesh=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(this.sampleRoute(route.sequence)),96,.038,7,false),new T.MeshBasicMaterial({color:colors[i%colors.length],transparent:true,opacity:0}));mesh.renderOrder=2;this.scene.add(mesh);
        const vehicle=new T.Group();const body=new T.Mesh(new T.BoxGeometry(.23,.18,.36),new T.MeshStandardMaterial({color:colors[i%colors.length],roughness:.45}));body.position.y=.12;vehicle.add(body);const roof=new T.Mesh(new T.BoxGeometry(.2,.08,.2),new T.MeshStandardMaterial({color:0xffffff}));roof.position.set(0,.24,-.05);vehicle.add(roof);this.scene.add(vehicle);record={mesh,vehicle,points:this.sampleRoute(route.sequence),target:null,from:null,active:true,opacity:0};this.lines.push(record);
      }
      if(!record)continue;record.active=!!route;record.desiredOpacity=route&&visible?1:0;record.from=record.points.map(p=>p.clone());record.target=route?this.sampleRoute(route.sequence):record.points.map(p=>new T.Vector3(0,.16,0));
    }
    this.select(selected);
  }
  select(id){this.selected=id;this.labelEls.forEach((label,key)=>label.classList.toggle('selected',key===id));this.pointMeshes.forEach((v,key)=>{v.ring.material.opacity=key===id ? .75 : 0;});}
  setView(top){this.targetPitch=top?1.46:.8;this.targetYaw=top?0:-.48;}
  reset(){this.targetPitch=.8;this.targetYaw=-.48;}
  updateTube(record){
    const geometry=record.mesh.geometry,curve=geometry.parameters.path;
    curve.points=record.points;curve.updateArcLengths();
    const frames=curve.computeFrenetFrames(96,false),positions=geometry.attributes.position,normals=geometry.attributes.normal;
    for(let i=0;i<=96;i++){
      const point=curve.getPointAt(i/96),normal=frames.normals[i],binormal=frames.binormals[i];
      for(let j=0;j<=7;j++){
        const angle=j/7*Math.PI*2,c=-Math.cos(angle),s=Math.sin(angle),index=i*8+j;
        const nx=c*normal.x+s*binormal.x,ny=c*normal.y+s*binormal.y,nz=c*normal.z+s*binormal.z;
        positions.setXYZ(index,point.x+.038*nx,point.y+.038*ny,point.z+.038*nz);normals.setXYZ(index,nx,ny,nz);
      }
    }
    positions.needsUpdate=true;normals.needsUpdate=true;geometry.computeBoundingSphere();
  }
  frame(now){
    if(!this.alive)return;const T=THREE;const dt=Math.min(.05,(now-(this.last||now))/1000);this.last=now;this.morph=Math.min(1,this.morph+(this.reduced?1:dt*1.7));const ease=1-Math.pow(1-this.morph,3);this.yaw+=(this.targetYaw-this.yaw)*(this.reduced?1:.09);this.pitch+=(this.targetPitch-this.pitch)*(this.reduced?1:.09);
    const radius=this.host.clientWidth<500?25:24;this.camera.position.set(Math.sin(this.yaw)*radius*Math.cos(this.pitch),Math.sin(this.pitch)*radius,Math.cos(this.yaw)*radius*Math.cos(this.pitch));this.camera.lookAt(0,0,0);
    this.lines.forEach((r,i)=>{
      if(r.target&&this.morph<1){r.points=r.target.map((p,j)=>r.from[j].clone().lerp(p,ease));this.updateTube(r);}else if(r.target){r.points=r.target;r.target=null;this.updateTube(r);}
      r.opacity+=(r.desiredOpacity-r.opacity)*(this.reduced?1:.12);r.mesh.material.opacity=r.opacity;r.mesh.visible=r.opacity>.01;r.vehicle.visible=r.active&&this.phase!==0&&r.opacity>.6;
      const t=this.reduced ? .22 : (now*.000035+i*.31)%1,idx=Math.min(95,Math.floor(t*96)),f=t*96-idx;const pos=r.points[idx].clone().lerp(r.points[idx+1],f);r.vehicle.position.copy(pos);r.vehicle.lookAt(r.points[Math.min(96,idx+2)].x,pos.y,r.points[Math.min(96,idx+2)].z);
    });
    this.renderer.render(this.scene,this.camera);
    [this.data.depot,...this.data.stops].forEach(p=>{const point=new T.Vector3(p.x,p.id==='O'?1.8:this.pointMeshes.get(p.id).h+.72,p.y).project(this.camera);const label=this.labelEls.get(p.id);label.style.left=`${(point.x*.5+.5)*this.host.clientWidth}px`;label.style.top=`${(-point.y*.5+.5)*this.host.clientHeight}px`;label.style.opacity=point.z>1?'0':'1';});
    this.frameId=requestAnimationFrame(t=>this.frame(t));
  }
  dispose(){this.alive=false;cancelAnimationFrame(this.frameId);this.observer.disconnect();this.scene.traverse(o=>{o.geometry?.dispose();if(o.material){for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();}});this.renderer.dispose();this.host.replaceChildren();this.labels.replaceChildren();}
};
