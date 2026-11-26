globalThis.ShadingScene=class {
  constructor(host,labels,data){this.host=host;this.labelHost=labels;this.data=data;this.windowFaces=[];this.labels=[];this.angle=.62;this.targetAngle=.62;this.pitch=.64;this.targetPitch=.64;this.zoom=1;this.cutaway=false;this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;this.alive=true;this.mount();}
  mount(){
    const T=THREE,d=this.data.given,a=this.data.assumptions,height=d.floors*a.floorHeight;
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));this.renderer.setClearColor(0xebf9f7,0);this.renderer.outputEncoding=T.sRGBEncoding;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.94;this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFSoftShadowMap;this.host.appendChild(this.renderer.domElement);
    this.scene=new T.Scene();this.scene.fog=new T.Fog(0xeaf9f7,170,280);this.camera=new T.OrthographicCamera(-50,50,28,-28,.1,350);
    this.scene.add(new T.HemisphereLight(0xffffff,0xa7d0cb,.85));this.sunlight=new T.DirectionalLight(0xfff0d0,1.35);this.sunlight.castShadow=true;this.sunlight.shadow.mapSize.set(2048,2048);Object.assign(this.sunlight.shadow.camera,{left:-54,right:54,top:46,bottom:-46,near:1,far:210});this.sunlight.shadow.bias=-.0004;this.sunlight.shadow.normalBias=.025;this.sunlight.target.position.set(0,0,0);this.scene.add(this.sunlight,this.sunlight.target);const fill=new T.DirectionalLight(0xbef7f0,.3);fill.position.set(20,40,-20);this.scene.add(fill);
    const box=(w,h,l,color,x,y,z,parent=this.scene,edge=false)=>{const mesh=new T.Mesh(new T.BoxGeometry(w,h,l),new T.MeshStandardMaterial({color:new T.Color(color).convertSRGBToLinear(),roughness:.77,metalness:.02}));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);if(edge){const line=new T.LineSegments(new T.EdgesGeometry(mesh.geometry),new T.LineBasicMaterial({color:0x7cb2ab,transparent:true,opacity:.17}));mesh.add(line);}return mesh;};
    box(83,.6,55,0xc1e0dc,0,-.7,0);box(82.5,.15,54.5,0xe2f3f1,0,-.35,0);const grid=new T.GridHelper(82,41,0xc8e4e1,0xd8ecea);grid.position.y=-.25;this.scene.add(grid);
    this.building=new T.Group();this.scene.add(this.building);box(d.length,height,.24,0xe7f3f2,0,height/2,d.width/2-.12,this.building,true);box(d.length,height,.24,0xe7f3f2,0,height/2,-d.width/2+.12,this.building,true);box(.24,height,d.width,0xe7f3f2,d.length/2-.12,height/2,0,this.building,true);box(.24,height,d.width,0xe7f3f2,-d.length/2+.12,height/2,0,this.building,true);box(d.length+.25,.18,d.width+.25,0xc8e1de,0,a.floorHeight,0,this.building,true);
    this.roof=box(d.length+.8,.24,d.width+.8,0x7bb7b0,0,height+.18,0,this.building,true);this.roof.material.transparent=true;
    box(d.length+1,.25,.22,0xcae3e0,0,height+.4,d.width/2+.3,this.building);box(d.length+1,.25,.22,0xcae3e0,0,height+.4,-d.width/2-.3,this.building);
    // The mass block identifies one response element; it does not encode whole-building temperature.
    this.mass=box(7,.35,4.5,0x84b6b0,2.5,a.floorHeight+.34,7.3,this.building,true);this.mass.visible=false;
    this.cutawaySurface=box(58,.05,22,0xdae9e7,0,a.floorHeight+.12,0,this.building);this.cutawaySurface.visible=false;
    for(const face of SolarModel.facades(this.data)){
      const group=new T.Group();group.rotation.y=face.angle;if(face.id==='south')group.position.z=d.width/2+.035;if(face.id==='north')group.position.z=-d.width/2-.035;if(face.id==='east')group.position.x=d.length/2+.035;if(face.id==='west')group.position.x=-d.length/2-.035;this.scene.add(group);
      const canvas=document.createElement('canvas');canvas.width=canvas.height=32;const texture=new T.CanvasTexture(canvas);texture.encoding=T.sRGBEncoding;texture.magFilter=T.NearestFilter;texture.minFilter=T.LinearFilter;
      const windowMaterial=new T.MeshBasicMaterial({map:texture,side:T.DoubleSide,toneMapped:false});
      const panes=new T.InstancedMesh(new T.PlaneGeometry(face.windowWidth,face.windowHeight),windowMaterial,face.count);const frameMat=new T.MeshStandardMaterial({color:0xb0d6d1,roughness:.7});
      const frames=new T.InstancedMesh(new T.BoxGeometry(face.windowWidth+.16,face.windowHeight+.16,.04),frameMat,face.count);frames.receiveShadow=true;
      const shades=new T.InstancedMesh(new T.BoxGeometry(face.windowWidth+2*a.overhangSideExtension,.06,1),new T.MeshStandardMaterial({color:new T.Color(0x53a99f).convertSRGBToLinear(),roughness:.5}),face.count);shades.castShadow=true;shades.receiveShadow=true;
      const fins=new T.InstancedMesh(new T.BoxGeometry(.05,face.windowHeight+a.overhangGap,1),new T.MeshStandardMaterial({color:new T.Color(0x68b2a9).convertSRGBToLinear(),roughness:.6}),face.count*2);fins.castShadow=true;
      group.add(frames,panes,shades,fins);const matrix=new T.Matrix4(),positions=[];
      for(let floor=0;floor<d.floors;floor++)for(let col=0;col<face.columns;col++){
        const i=floor*face.columns+col,x=-face.length/2+(col+.5)*face.length/face.columns,y=(floor+.5)*a.floorHeight;
        positions.push({x,y});matrix.makeTranslation(x,y,.012);frames.setMatrixAt(i,matrix);matrix.makeTranslation(x,y,.047);panes.setMatrixAt(i,matrix);
      }
      this.windowFaces.push({face,group,canvas,texture,panes,shades,fins,positions});
    }
    const edges=[[[-30,0,16],[30,0,16]],[[34,0,-12],[34,0,12]]];for(const points of edges){const geo=new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p)));this.scene.add(new T.Line(geo,new T.LineBasicMaterial({color:0x92c7c1,transparent:true,opacity:.7})));}
    this.sunMarker=new T.Group();this.sunSphere=new T.Mesh(new T.SphereGeometry(1.1,24,16),new T.MeshBasicMaterial({color:0xf0b956,toneMapped:false}));this.sunMarker.add(this.sunSphere);const halo=new T.Mesh(new T.SphereGeometry(1.7,20,14),new T.MeshBasicMaterial({color:0xf0c96e,transparent:true,opacity:.13,depthWrite:false,toneMapped:false}));this.sunMarker.add(halo);this.scene.add(this.sunMarker);
    this.sunPath=new T.Line(new T.BufferGeometry(),new T.LineDashedMaterial({color:0xd7aa60,transparent:true,opacity:.7,dashSize:.55,gapSize:.38}));this.scene.add(this.sunPath);
    this.rays=new T.Group();this.scene.add(this.rays);
    this.addLabel('south','南立面 · 窗墙比 45%',new T.Vector3(-7,4.7,13.6),'south-label');this.addLabel('length','60 m',new T.Vector3(0,.1,17.5),'dim-label');this.addLabel('width','24 m',new T.Vector3(35.5,.1,0),'dim-label');this.addLabel('sun','太阳',new T.Vector3(),'sun-label');this.addLabel('mass','单窗蓄热元 · 位置示意',new T.Vector3(2.5,a.floorHeight+2.8,7.3),'mass-label');this.labels.find(l=>l.id==='mass').el.hidden=true;
    this.sunCurrent=new T.Vector3(25,28,20);this.sunTarget=this.sunCurrent.clone();
    const canvas=this.renderer.domElement;this.drag=null;
    canvas.addEventListener('pointerdown',e=>{this.drag={x:e.clientX,y:e.clientY,angle:this.targetAngle,pitch:this.targetPitch};canvas.setPointerCapture(e.pointerId);});canvas.addEventListener('pointermove',e=>{if(!this.drag)return;this.targetAngle=this.drag.angle-(e.clientX-this.drag.x)*.006;this.targetPitch=T.MathUtils.clamp(this.drag.pitch+(e.clientY-this.drag.y)*.004,.35,1.25);});canvas.addEventListener('pointerup',()=>this.drag=null);canvas.addEventListener('pointercancel',()=>this.drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom=T.MathUtils.clamp(this.zoom-e.deltaY*.0005,.7,1.6);this.resize();},{passive:false});
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.host);this.resize();this.frame(0);
  }
  addLabel(id,text,point,className){const el=document.createElement('span');el.className='scene-label '+className;el.textContent=text;this.labelHost.append(el);this.labels.push({id,el,point});}
  resize(){const w=this.host.clientWidth,h=this.host.clientHeight,half=w<500?Math.max(34,42*h/w):27;this.camera.left=-half*w/h;this.camera.right=half*w/h;this.camera.top=half;this.camera.bottom=-half;this.camera.zoom=this.zoom;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h,false);}
  update(state,result){
    const T=THREE,a=this.data.assumptions;this.state={...state};this.result=result;
    this.sunTarget.set(result.sun.east*37,result.sun.up*37+4,result.sun.south*37);this.sunMarker.visible=result.sun.up>0;this.sunlight.intensity=result.sun.up>0?1.35:0;
    this.sunlight.position.set(result.sun.east*110,result.sun.up*110,result.sun.south*110);this.sunlight.shadow.needsUpdate=true;
    const points=[];for(let hour=5;hour<=19;hour+=.2){const sun=SolarModel.sunPosition(state.latitude,state.day,hour);if(sun.up>0)points.push(new T.Vector3(sun.east*37,sun.up*37+4,sun.south*37));}this.sunPath.geometry.dispose();this.sunPath.geometry=new T.BufferGeometry().setFromPoints(points);this.sunPath.computeLineDistances();
    this.windowFaces.forEach(v=>{
      const current=result.faces.find(f=>f.id===v.face.id),ctx=v.canvas.getContext('2d'),N=current.resolution;v.canvas.width=v.canvas.height=N;ctx.fillStyle='#4c948c';ctx.fillRect(0,0,N,N);ctx.fillStyle='#efbd66';current.mask.forEach((lit,i)=>{if(lit)ctx.fillRect(i%N,Math.floor(i/N),1,1);});v.texture.needsUpdate=true;
      const m=new T.Matrix4();v.positions.forEach((p,i)=>{m.compose(new T.Vector3(p.x,p.y+v.face.windowHeight/2+a.overhangGap,state.depth/2+.03),new T.Quaternion(),new T.Vector3(1,1,Math.max(.001,state.depth)));v.shades.setMatrixAt(i,m);[-1,1].forEach((side,j)=>{m.compose(new T.Vector3(p.x+side*(v.face.windowWidth/2+a.overhangSideExtension),p.y+a.overhangGap/2,state.fins/2+.03),new T.Quaternion(),new T.Vector3(1,1,Math.max(.001,state.fins)));v.fins.setMatrixAt(i*2+j,m);});});v.shades.instanceMatrix.needsUpdate=true;v.fins.instanceMatrix.needsUpdate=true;v.shades.visible=state.depth>.001;v.fins.visible=state.fins>.001;
    });
    this.mass.scale.y=state.mass==='heavy'?1:.3;this.mass.material.color.setHex(state.mass==='heavy'?0x84b6b0:0xbad7d4);
    while(this.rays.children.length){const line=this.rays.children[0];line.geometry.dispose();line.material.dispose();this.rays.remove(line);}
    const sunVec=new T.Vector3(result.sun.east,result.sun.up,result.sun.south);const south=result.faces[0];
    if(south.available){for(const x of [-12.5,2.5,17.5]){const target=new T.Vector3(x,1.8,12.12),origin=target.clone().addScaledVector(sunVec,24);const blocked=SolarModel.blockedAt(0,south.windowHeight/2,south,SolarModel.localSun(result.sun,0),state.depth,state.fins,a);let end=target;if(blocked&&state.depth>0){const t=(south.windowHeight/2+a.overhangGap)/result.sun.up;const z=t*result.sun.south;if(z<=state.depth)end=target.clone().addScaledVector(sunVec,t);}const line=new T.Line(new T.BufferGeometry().setFromPoints([origin,end]),new T.LineBasicMaterial({color:0xd99530,transparent:true,opacity:.8,toneMapped:false}));this.rays.add(line);}}
    const label=this.labels.find(l=>l.id==='sun');label.el.textContent=result.sun.up>0?`太阳高度 ${result.sun.altitude.toFixed(1)}°`:'太阳位于地平线下';label.el.style.visibility=result.sun.up>0?'visible':'hidden';
  }
  setCutaway(on){this.cutaway=on;this.roof.material.opacity=on ? .10 : 1;this.mass.visible=on;this.cutawaySurface.visible=on;this.labels.find(l=>l.id==='mass').el.hidden=!on;this.targetPitch=on ? .92 : .64;}
  reset(){this.targetAngle=.62;this.targetPitch=.64;this.zoom=1;this.resize();}
  frame(now){
    if(!this.alive)return;const dt=Math.min(.2,(now-(this.last??now))/1000);this.last=now;const blend=this.reduced?1:1-Math.exp(-dt*8);this.angle+=(this.targetAngle-this.angle)*blend;this.pitch+=(this.targetPitch-this.pitch)*blend;this.sunCurrent.lerp(this.sunTarget,blend);this.sunMarker.position.copy(this.sunCurrent);
    this.camera.position.set(Math.sin(this.angle)*110*Math.cos(this.pitch),Math.sin(this.pitch)*110,Math.cos(this.angle)*110*Math.cos(this.pitch));this.camera.lookAt(0,7,0);this.renderer.render(this.scene,this.camera);
    this.labels.forEach(label=>{if(label.id==='sun')label.point.copy(this.sunCurrent).add(new THREE.Vector3(0,3,0));const p=label.point.clone().project(this.camera);label.el.style.left=`${(p.x*.5+.5)*this.host.clientWidth}px`;label.el.style.top=`${(-p.y*.5+.5)*this.host.clientHeight}px`;label.el.style.opacity=(Math.abs(p.x)>1||Math.abs(p.y)>1)?0:1;});
    this.frameId=requestAnimationFrame(t=>this.frame(t));
  }
  dispose(){this.alive=false;cancelAnimationFrame(this.frameId);this.observer.disconnect();this.scene.traverse(o=>{o.geometry?.dispose();if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();});this.windowFaces.forEach(v=>v.texture.dispose());this.renderer.dispose();this.host.replaceChildren();this.labelHost.replaceChildren();}
};
