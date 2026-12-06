/* 镜间白模摄影棚。舞台坐标以米计，+Z 为图纸上方，+Y 为高度。 */
(function (scope) {
  'use strict';
  const DEG = Math.PI / 180;
  const bounded = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const number = (v, fallback = 0) => v !== '' && v != null && Number.isFinite(+v) ? +v : fallback;
  const list = (scene, key) => Array.isArray(scene?.[key]) ? scene[key] : [];
  const defaultShot = {id:'', name:'机位', x:0, y:1.45, z:-5.2, aimX:0, aimY:1.13, aimZ:0.5, fov:39, roll:0, move:'locked', travel:0};
  const validColor = (v, fallback) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback;
  const length = scene => Math.max(.001, number(scene?.duration, list(scene,'shots').reduce((sum,s)=>sum+Math.max(.01,number(s.duration,3)),0) || 5));

  const bodyHeights=scope.JJSets.heights;
  const seatedHeights=scope.JJSets.seated;
  function actorAt(scene, actor, seconds) {
    const t=bounded(number(seconds),0,length(scene)),state=scope.JJFilmTimeline?.actorState?.(scene,actor,t);
    const raw=state?{...actor,...state}:actor,a=raw.nativeEntity?scope.MomoNativeModels.sample(raw,t):raw,u=t/length(scene),x=number(a.x),z=number(a.z);
    const model=Object.hasOwn(bodyHeights,a.model)?a.model:'adult',pose=a.pose||'stand';
    const physicalScale=bounded(number(a.height,bodyHeights[model])/bodyHeights[model],.30,3.5);
    const rig={...a.rig};
    const poseRig=!scope.JJSets.isAnimal(model)&&scope.JJSets.poseStyles?.[pose]?.rig;
    for(const [key,value] of Object.entries(poseRig||{}))rig[key]=number(rig[key])+value;
    const crouch=Math.max(number(a.crouch),scope.JJSets.isAnimal(model)?0:bounded(number(rig.hipBend)/90,0,1));
    return {...a,x:state?x:x+(number(a.endX,x)-x)*u,z:state?z:z+(number(a.endZ,z)-z)*u,
      y:number(a.y),yaw:number(a.yaw),model,pose,physicalScale,rig,crouch,visible:!actor.stageHidden&&a.visible!==false&&scope.MomoStageTimeline.gate(scene,'actors',actor.id,t),
      height:(pose==='sit'?seatedHeights[model]:bodyHeights[model])*(1-crouch*.30)*physicalScale};
  }
  function propAt(scene,p,seconds){
    const state=scope.JJFilmTimeline?.propState?.(scene,p,bounded(number(seconds),0,length(scene)));
    const raw=state?{...p,...state}:p, o=raw.nativeEntity?scope.MomoNativeModels.sample(raw,seconds):raw;
    return {...o,x:number(o.x),y:number(o.y),z:number(o.z),yaw:number(o.yaw),visible:!p.stageHidden&&o.visible!==false&&scope.MomoStageTimeline.gate(scene,'props',p.id,seconds)};
  }
  function subjectAt(scene,id,time) {
    if(!id)return null;
    const actor=list(scene,'actors').find(a=>a.id===id);
    if(actor)return actorAt(scene,actor,time);
    const prop=list(scene,'props').find(o=>o.id===id);
    return prop?propAt(scene,prop,time):null;
  }
  function shotAt(scene, seconds) {
    const fromTimeline=Array.isArray(scene?.shots)&&scope.JJFilmTimeline?.shotAt?.(scene,seconds);
    if(fromTimeline?.shot)return fromTimeline;
    const shots = list(scene,'shots');
    const time = bounded(number(seconds),0,length(scene));
    if (!shots.length) return {shot:defaultShot,index:0,start:0,end:length(scene),local:time,u:time/length(scene)};
    let start=0;
    for (let index=0; index<shots.length; index++) {
      const shot=shots[index], span=Math.max(.01,number(shot.duration,3)), end=start+span;
      if (time<end || index===shots.length-1) {
        const local=bounded(time-start,0,span);
        return {shot,index,start,end,local,u:local/span};
      }
      start=end;
    }
  }
  const horizontalUnit = (x,z) => {const d=Math.hypot(x,z); return d>1e-7 ? [x/d,z/d] : [0,1];};
  function resolveCamera(scene, timing, seconds, baseOnly=false) {
    const {shot:s,start,u} = timing;
    let x=number(s.x,defaultShot.x), y=number(s.y,defaultShot.y), z=number(s.z,defaultShot.z);
    const origin=subjectAt(scene,s.target,start),now=subjectAt(scene,s.target,seconds);
    const ox=number(s.aimOffsetX),oz=number(s.aimOffsetZ);
    let ax=origin?origin.x+ox:number(s.aimX), ay=number(s.aimY,1.25), az=origin?origin.z+oz:number(s.aimZ);
    const dx=ax-x,dz=az-z,dist=Math.hypot(dx,dz);
    const [fx,fz]=horizontalUnit(dx,dz);
    const travel=Math.abs(number(s.travel,1));
    const d=travel*u;
    const minFov=s.gateHeight?1:9,maxFov=s.gateHeight?160:135;
    let fov=bounded(number(s.fov,39),minFov,maxFov);
    switch (s.move) {
      case 'push':
      case 'pull':
      case 'dollyZoom': {
        const originalDistance=Math.hypot(dist,ay-y);
        const step=s.move==='pull'?-d:Math.min(d,Math.max(0,dist-.18));
        x+=fx*step;z+=fz*step;
        if(s.move==='dollyZoom')fov=2*Math.atan(Math.tan(fov*DEG/2)*originalDistance/Math.max(.10,Math.hypot(ax-x,ay-y,az-z)))/DEG;
        break;
      }
      case 'truckL':
      case 'truckR': {
        const shift=(s.move==='truckR'?1:-1)*d;
        x+=fz*shift; ax+=fz*shift; z-=fx*shift; az-=fx*shift; break;
      }
      case 'panL':
      case 'panR': {
        const theta=Math.atan2(fx,fz)+(s.move==='panR'?1:-1)*d*DEG;
        ax=x+Math.sin(theta)*Math.max(.01,dist); az=z+Math.cos(theta)*Math.max(.01,dist); break;
      }
      case 'tiltUp':
      case 'tiltDown': {
        const original=Math.hypot(dist,ay-y),elevation=bounded(Math.atan2(ay-y,dist)+(s.move==='tiltUp'?1:-1)*d*DEG,-89.8*DEG,89.8*DEG);
        const horizontal=original*Math.cos(elevation);ax=x+fx*horizontal;az=z+fz*horizontal;ay=y+original*Math.sin(elevation);break;
      }
      case 'zoomIn': fov-=d;break;
      case 'zoomOut': fov+=d;break;
      case 'orbitL':
      case 'orbitR': {
        const theta=Math.atan2(-fx,-fz)+(s.move==='orbitL'?1:-1)*d*DEG;
        if (now) {ax=now.x+ox;az=now.z+oz;}
        x=ax+Math.sin(theta)*dist; z=az+Math.cos(theta)*dist; break;
      }
      case 'follow':
        if (origin && now) {x+=now.x-origin.x;z+=now.z-origin.z;ax=now.x+ox;az=now.z+oz;}
        break;
      case 'craneUp': y+=d; break;
      case 'craneDown': y=Math.max(number(scene.groundY)+.06,y-d); break;
    }
    if(s.aimTrack===true&&origin&&now&&s.move!=='follow'&&s.move!=='orbitL'&&s.move!=='orbitR'){
      const carry=s.trackingCarry,linked=carry?.id===s.target&&carry.move===s.move;
      ax+=now.x-origin.x+(linked?carry.x:0);az+=now.z-origin.z+(linked?carry.z:0);
    }
    if (Math.hypot(ax-x,ay-y,az-z)<.0001) az+=.01;
    const base={...timing,x,y,z,aimX:ax,aimY:ay,aimZ:az,fov:bounded(fov,minFov,maxFov),roll:bounded(number(s.roll),-180,180)};
    const oldCamera=s.nativeCameraId&&scene.nativeCameras?.find(e=>e.id===s.nativeCameraId);
    if(oldCamera?.motion?.length){
      const original=scope.MomoNativeStage.camera(oldCamera),animated=scope.MomoNativeStage.camera(oldCamera,seconds);
      for(const k of ['x','y','z','aimX','aimY','aimZ','roll'])base[k]+=animated[k]-original[k];
    }
    const M=scope.JJMotion;
    if(baseOnly||!M?.has(s,'shots',s.id))return base;
    return M.directed(base,M.sample(s,'shots',s.id,M.atSpan(timing,seconds)));
  }
  function cameraAt(scene,seconds,baseOnly=false){
    const time=number(seconds),c=resolveCamera(scene,shotAt(scene,time),time,baseOnly);
    c.focusMode=c.shot.focusMode||'deep';c.aperture=bounded(number(c.shot.aperture,2.8),.7,32);
    c.focusDistance=opticalDepth(scene,time,c);return c;
  }
  function axes(c) {
    const forward=[c.aimX-c.x,c.aimY-c.y,c.aimZ-c.z];
    const norm=Math.hypot(...forward)||1;
    for(let i=0;i<3;i++) forward[i]/=norm;
    const topDown=Number.isFinite(c.heading)&&Math.hypot(forward[0],forward[2])<1e-7;
    const [hx,hz]=topDown?[Math.sin(c.heading*DEG),Math.cos(c.heading*DEG)]:horizontalUnit(forward[0],forward[2]);
    const r=[hz,0,-hx], v=[-hx*forward[1],Math.hypot(forward[0],forward[2]),-hz*forward[1]];
    const co=Math.cos(c.roll*DEG), si=Math.sin(c.roll*DEG);
    return {forward,right:r.map((n,i)=>n*co+v[i]*si),up:v.map((n,i)=>n*co-r[i]*si)};
  }
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  function projectFrom(c,basis,point,aspect) {
    const d=[point.x-c.x,point.y-c.y,point.z-c.z];
    const depth=dot(d,basis.forward), h=2*depth*Math.tan(c.fov*DEG/2);
    const x=.5+dot(d,basis.right)/(h*aspect), y=.5-dot(d,basis.up)/h;
    return {x,y,depth,visible:depth>=.05 && depth<120 && x>=0 && x<=1 && y>=0 && y<=1};
  }
  function project(scene,seconds,point,aspect=scope.JJOptics.dimensions(scene.aspect).ratio){const c=cameraAt(scene,seconds);return projectFrom(c,axes(c),point,aspect);}
  function aimPoint(scene,seconds,nx,ny,aspect=scope.JJOptics.dimensions(scene.aspect).ratio) {
    const c=cameraAt(scene,seconds),{right,up}=axes(c);
    const depth=Math.hypot(c.aimX-c.x,c.aimY-c.y,c.aimZ-c.z);
    const height=2*Math.max(.05,depth)*Math.tan(c.fov*DEG/2);
    const dx=(bounded(number(nx,.5),0,1)-.5)*height*bounded(number(aspect,16/9),.15,6);
    const dy=(.5-bounded(number(ny,.5),0,1))*height;
    return {x:c.aimX+dx*right[0]+dy*up[0],y:c.aimY+dx*right[1]+dy*up[1],z:c.aimZ+dx*right[2]+dy*up[2]};
  }
  function targetDepth(scene,t,c,id,fallback){
    const target=subjectAt(scene,id,t);
    if(!target || !target.visible)return bounded(fallback,.10,120);
    const vertical=target.y+(target.model?target.height*.90:number(target.h,1)*.5);
    return bounded(dot([target.x-c.x,vertical-c.y,target.z-c.z],axes(c).forward),.10,120);
  }
  function opticalDepth(scene,seconds,c) {
    const s=c.shot, targetDistance=camera=>Math.hypot(camera.aimX-camera.x,camera.aimY-camera.y,camera.aimZ-camera.z);
    const rack=Boolean(s.focusEndTarget)||number(s.focusEndDistance)>0;
    const startCamera=rack?resolveCamera(scene,{...c,local:0,u:0},c.start):c;
    const pin=s.focusPoint;
    const fixedPoint=pin&&[pin.x,pin.y,pin.z].every(Number.isFinite)
      ? dot([pin.x-startCamera.x,pin.y-startCamera.y,pin.z-startCamera.z],axes(startCamera).forward) : null;
    const start=s.focusMode==='target'?targetDepth(scene,rack?c.start:seconds,startCamera,s.focusTarget||s.target,targetDistance(startCamera)):
      bounded(s.focusMode==='manual'?(fixedPoint??number(s.focusDistance,targetDistance(startCamera))):targetDistance(startCamera),.10,120);
    if(!rack||s.focusMode==='deep'||!s.focusMode)return start;
    const outgoing=Math.max(c.start,c.end-1e-7);
    const endCamera=s.focusEndTarget?resolveCamera(scene,{...c,local:c.end-c.start,u:1},outgoing):c;
    const end=s.focusEndTarget?targetDepth(scene,outgoing,endCamera,s.focusEndTarget,targetDistance(endCamera)):bounded(number(s.focusEndDistance,start),.10,120);
    return start+(end-start)*c.u;
  }
  const focusAt=(scene,seconds)=>cameraAt(scene,seconds).focusDistance;

  // Shared unit geometry. Each part is articulated in metres in the stage,
  // then reflected in Z once when it enters the right-handed graphics space.
  function createGeometry(T) {
    const ring=profile=>new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),16);
    const head=new T.SphereGeometry(.5,36,25);
    const vertices=head.attributes.position;
    for(let i=0;i<vertices.count;i++){
      let x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
      const mid=Math.abs(x), front=Math.max(0,-z*2)**3;
      const relief=(cx,cy,wx,wy)=>Math.exp(-(((mid-cx)/wx)**2+((y-cy)/wy)**2));
      const nose=.13*relief(0,-.005,.105,.19)+.10*relief(0,-.128,.11,.072);
      const brow=.058*relief(.19,.10,.14,.055),sockets=-.068*relief(.19,.023,.10,.061);
      const cheek=.052*relief(.24,-.12,.18,.12),chin=.105*relief(0,-.33,.24,.10);
      const lips=.026*relief(.035,-.22,.12,.038);
      z-=front*(nose+brow+sockets+cheek+chin+lips);
      if(y<-.03)x*=1-.22*bounded((-y-.03)/.4,0,1);
      vertices.setXYZ(i,x,y,z);
    }
    head.computeVertexNormals();
    function extrusion(outline) {
      const path=new T.Shape();outline.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));path.closePath();
      const geometry=new T.ExtrudeGeometry(path,{depth:1,bevelEnabled:false});
      geometry.translate(0,0,-.5);return geometry;
    }
    return {
      box:new T.BoxGeometry(1,1,1), oval:new T.SphereGeometry(.5,16,11),
      cylinder:new T.CylinderGeometry(.5,.5,1,20),
      rod:new T.CylinderGeometry(.35,.49,1,14),
      flank:ring([[0,-.5],[.29,-.48],[.43,-.36],[.47,-.25],[.42,-.10],[.43,.05],[.50,.24],[.47,.36],[.36,.44],[.16,.49],[0,.5]]).rotateX(-Math.PI/2),
      ear:extrusion([[-.5,-.42],[-.33,.04],[-.09,.5],[.08,.43],[.5,-.48]]),
      carriage:extrusion([[-.42,-.50],[-.50,-.40],[-.50,.22],[-.47,.36],[-.40,.45],[-.27,.5],[.27,.5],[.40,.45],[.47,.36],[.50,.22],[.50,-.40],[.42,-.50]]),
      head,
      chest:ring([[0,-.5],[.34,-.45],[.43,-.24],[.50,.11],[.49,.30],[.39,.43],[.24,.49],[0,.5]]),
      pelvis:ring([[0,-.5],[.32,-.41],[.45,-.16],[.49,.15],[.42,.38],[.30,.47],[0,.5]]),
      limb:ring([[0,-.5],[.35,-.44],[.49,-.32],[.50,-.12],[.42,.17],[.30,.40],[0,.5]])
    };
  }
  const resin=['#e8e6da','#dce3e1','#e6dfd6','#dfdce6','#e5e6d8','#dedde3'];
  const bands=['#9a998b','#8c9d9c','#a29a90','#9995a1','#939981','#9796a0'];
  // Model parts already include their animated heading. Work around the feet
  // in that local frame, then return the result to Three's world coordinates.
  function stageMatrix(T,object){
    const sx=object.stageScale?.[0]??1,sy=object.stageScale?.[1]??1,sz=object.stageScale?.[2]??1;
    const tiltX=number(object.stageTiltX),tiltZ=number(object.stageTiltZ);
    if(!tiltX&&!tiltZ&&sx===1&&sy===1&&sz===1)return null;
    const yaw=object.yaw*DEG,frame=new T.Object3D();
    frame.position.set(object.x,object.y,-object.z);
    frame.rotation.set(-tiltX*DEG,-yaw,tiltZ*DEG);
    frame.scale.set(sx,sy,sz);frame.updateMatrix();
    return frame.matrix.multiply(new T.Matrix4().makeRotationY(yaw))
      .multiply(new T.Matrix4().makeTranslation(-object.x,-object.y,object.z));
  }
  function lowestPoint(scene,kind,item,time){
    const pose=kind==='actors'?actorAt(scene,item,time):propAt(scene,item,time);
    const host=scope.MomoNativeModels;
    if(host?.minimumY&&(pose.nativeEntity||host.catalogReady())){
      return host.minimumY(pose,time,object=>stageMatrix(host.three,object));
    }
    return pose.y-(kind==='props'&&pose.kind==='platform'?number(pose.h):0);
  }
  class Parts {
    constructor(T){this.T=T;this.items=[];this.pins=[];this.node=new T.Object3D();this.up=new T.Vector3(0,1,0);this.axis=new T.Vector3();}
    formed(kind,at,size,color,transform) {
      const p=transform(at);
      const cols=size.map((s,k)=>{const v=at.slice();v[k]+=.001;
        const end=transform(v),scale=s*(k===2?-1000:1000);
        return [(end[0]-p[0])*scale,(end[1]-p[1])*scale,-(end[2]-p[2])*scale];});
      const [a,b,c]=cols;
      const matrix=new this.T.Matrix4().set(a[0],b[0],c[0],p[0],a[1],b[1],c[1],p[1],a[2],b[2],c[2],-p[2],0,0,0,1);
      this.items.push({id:this.owner,kind,color,matrix});
    }
    pin(id,key,p){this.pins.push({id,key,x:p[0],y:p[1],z:p[2]});}
    add(kind,p,size,color,yaw=0) {
      const obj=this.node;
      obj.position.set(p[0],p[1],-p[2]);
      obj.rotation.set(0,-yaw*DEG,0);
      obj.scale.set(...size);obj.updateMatrix();
      this.items.push({id:this.owner,kind,color,matrix:obj.matrix.clone()});
    }
    link(a,b,dx,dz,color,kind='limb'){
      const axis=this.axis.set(b[0]-a[0],b[1]-a[1],a[2]-b[2]);
      const len=axis.length();if(len<.001)return;
      this.node.position.set((a[0]+b[0])/2,(a[1]+b[1])/2,-(a[2]+b[2])/2);
      this.node.quaternion.setFromUnitVectors(this.up,axis.multiplyScalar(1/len));
      this.node.scale.set(dx,len,dz);this.node.updateMatrix();
      this.items.push({id:this.owner,kind,color,matrix:this.node.matrix.clone()});
    }
  }
  const dial=(rig,key,lo,hi)=>bounded(number(rig[key]),lo,hi)*DEG;
  function pitch(p,o,angle){
    const y=p[1]-o[1],z=p[2]-o[2],c=Math.cos(angle),s=Math.sin(angle);
    return [p[0],o[1]+y*c-z*s,o[2]+y*s+z*c];
  }
  function yawAround(p,o,angle) {
    const x=p[0]-o[0],z=p[2]-o[2],c=Math.cos(angle),s=Math.sin(angle);
    return [o[0]+x*c+z*s,p[1],o[2]+z*c-x*s];
  }
  function placement(state) {
    const angle=state.yaw*DEG,c=Math.cos(angle),s=Math.sin(angle);
    return ([x,y,z])=>[state.x+(c*x+s*z)*state.physicalScale,state.y+y*state.physicalScale,state.z+(c*z-s*x)*state.physicalScale];
  }
  function mannequin(frame,a,time,index) {
    const {rig}=a, child=a.model==='child',sit=a.pose==='sit',talk=a.pose==='gesture',listen=a.pose==='listen';
    const moving=a.pose==='walk'||(!scope.JJFilmTimeline && a.pose==='stand' && Math.hypot(number(a.endX,a.x)-a.x,number(a.endZ,a.z)-a.z)>.12);
    const stride=moving?Math.sin(time*5.1+index*.78):0,bob=moving?Math.abs(Math.cos(time*5.1+index*.78))*.019:0;
    const hips=(sit?.555:.915)+bob-(a.crouch||0)*.53, pelvis=[0,hips,0],neck=[0,hips+.527,.015];
    const lean=dial(rig,'lean',-48,55)+(a.model==='senior'?.15:0),headYaw=dial(rig,'headYaw',-100,100),headPitch=dial(rig,'headPitch',-65,70);
    const place=placement(a),childScale=child?.66:(a.model==='teen'||a.model==='senior'?bodyHeights[a.model]/1.75:1),width=child?.87:a.model==='teen'?.89:1;
    const profile=([x,y,z])=>[x*childScale*width,(child?(Math.min(y,hips)*.87+Math.max(y-hips,0)*1.065):y)*childScale,z*childScale];
    const lower=p=>place(profile(p)),upper=p=>lower(pitch(p,pelvis,lean));
    const head=p=>{
      let q=p;
      if(child)q=[neck[0]+(q[0]-neck[0])*1.40,neck[1]+(q[1]-neck[1])*1.16,neck[2]+(q[2]-neck[2])*1.23];
      return upper(yawAround(pitch(q,neck,headPitch),neck,headYaw));
    };
    const body=validColor(a.color,resin[index%resin.length]),joint=bands[index%bands.length];
    const ms=a.physicalScale*childScale,form=(k,p,size,color,f=upper)=>frame.formed(k,p,size,color,f);
    const ball=(p,size,color=joint)=>frame.add('oval',p,size.map(v=>v*ms),color,a.yaw);
    form('pelvis',pelvis,[.294,.225,.213],body,lower);
    form('oval',[0,hips+.13,0],[.199,.172,.158],joint);
    form('chest',[0,hips+.30,0],[child?.34:.358,.377,.218],body);
    if(child)form('oval',[0,hips+.453,0],[.204,.102,.147],body);
    form('cylinder',[0,hips+.515,.01],[.095,.125,.091],joint);
    form('head',[0,hips+.674,.014],[.206,.307,.222],body,head);
    form('oval',[0,hips+.610,.122],[.044,.004,.007],'#aaa99e',head);
    frame.pin(a.id,'lean',lower(pelvis));frame.pin(a.id,'headYaw',head([0,hips+.681,.112]));
    frame.pin(a.id,'headPitch',upper(neck));
    for(const side of [-1,1]){
      const hand=side===1?'R':'L';
      form('oval',[side*.098,hips+.674,.008],[.022,.049,.030],body,head);
      form('oval',[side*.039,hips+.681,.108],[.034,.008,.010],'#9ca198',head);
      const hip=[side*.098,hips-.027,0],knee=sit?[side*.119,.49,.34]:[side*(moving?.115:.127),.468+bob*.5-(a.crouch||0)*.22,.042+stride*side*.146+(a.crouch||0)*.28];
      const ankle=sit?[side*.121,.095,.34]:[side*.138,.097+Math.max(0,-side*stride)*.11,stride*side*.32+(moving?0:-side*.035)];
      const bend=dial(rig,'knee'+hand,-15,135),shin=p=>lower(pitch(p,knee,bend));
      frame.link(lower(hip),lower(knee),.158*ms,.165*ms,body);ball(lower(knee),[.119,.111,.109]);
      frame.link(lower(knee),shin(ankle),.120*ms,.13*ms,body);ball(shin(ankle),[.078,.078,.077]);
      form('oval',[ankle[0],ankle[1]-.038,ankle[2]+.053],[.117,.104,.229],body,shin);
      frame.pin(a.id,'hip'+hand,lower(hip));frame.pin(a.id,'knee'+hand,lower(knee));frame.pin(a.id,'ankle'+hand,shin(ankle));
      const shoulder=[side*(child?.171:.178),hips+(child?.460:.474),.005],elbow=[side*.224,hips+.228,-.012-side*stride*.13],wrist=[side*.203,hips+.016,.056-side*stride*.24];
      if(sit){elbow.splice(0,3,side*.216,hips+.18,.056);wrist.splice(0,3,side*.12,hips+.05,.268);}
      if(talk&&side===1){elbow.splice(0,3,.28,hips+.28,.08);wrist.splice(0,3,.26,hips+.31+Math.sin(time*3+.5)*.032,.28);}
      if(listen&&side===-1){elbow.splice(0,3,-.217,hips+.20,.044);wrist.splice(0,3,-.12,hips+.193,.204);}
      const armAngle=-dial(rig,'arm'+hand,-80,175),elbowAngle=-dial(rig,'elbow'+hand,-25,150);
      const upperSweep=side*dial(rig,'armSweep'+hand,-100,100),lowerSweep=side*dial(rig,'foreSweep'+hand,-100,100);
      const arm=p=>upper(yawAround(pitch(p,shoulder,armAngle),shoulder,upperSweep));
      const joint=pitch(elbow,shoulder,armAngle),steeredJoint=yawAround(joint,shoulder,upperSweep);
      const fore=p=>{
        const bent=pitch(pitch(p,elbow,elbowAngle),shoulder,armAngle);
        const swung=yawAround(bent,joint,lowerSweep);
        return upper(swung.map((value,i)=>value+steeredJoint[i]-joint[i]));
      };
      if(child)frame.link(upper([side*.044,hips+.479,0]),upper(shoulder),.080*ms,.091*ms,body,'rod');
      if(side===1&&scope.JJStageModels.reachArm(frame,a,upper(shoulder),arm(elbow),fore(wrist),ms,body,joint))continue;
      ball(upper(shoulder),child?[.120,.114,.114]:[.134,.128,.12],body);frame.link(upper(shoulder),arm(elbow),.105*ms,.111*ms,body);
      ball(arm(elbow),[.075,.074,.077]);frame.link(arm(elbow),fore(wrist),.090*ms,.093*ms,body);
      const extended=talk&&side===1,rest=sit||(listen&&side===-1),fy=extended?-.024:rest?-.041:-.101,fz=extended?.106:rest?.088:.022;
      frame.link(fore(wrist),fore([wrist[0],wrist[1]+fy*.70,wrist[2]+fz*.70]),.073*ms,.047*ms,body);
      for(const [n,k] of [[-.019,.87],[0,1],[.018,.84]]){
        frame.link(fore([wrist[0]+n,wrist[1]+fy*.54,wrist[2]+fz*.54]),fore([wrist[0]+n,wrist[1]+fy*k,wrist[2]+fz*k]),.024*ms,.026*ms,body);
      }
      frame.link(fore(wrist),fore([wrist[0]-side*.029,wrist[1]-(extended?.003:.050),wrist[2]+(extended?.061:.039)]),.025*ms,.028*ms,body);
      frame.pin(a.id,'arm'+hand,upper(shoulder));frame.pin(a.id,'elbow'+hand,arm(elbow));frame.pin(a.id,'hand'+hand,fore(wrist));
    }
  }
  function quadruped(frame,a,time,index) {
    const cat=a.model==='cat',sitting=a.pose==='sit',rig=a.rig;
    const size=a.physicalScale*(cat?.49:1),place=placement({...a,physicalScale:size});
    const hipH=sitting?.255:cat?.40:.415, shoulderH=sitting?.411:.455;
    const rump=[0,hipH,-.208],shoulder=[0,shoulderH,.206],neck=[0,shoulderH+.095,.27];
    const tilt=dial(rig,'lean',-35,40),faceYaw=dial(rig,'headYaw',-90,90),faceTilt=dial(rig,'headPitch',-60,60);
    const torso=p=>place(pitch(p,rump,tilt));
    const head=p=>torso(yawAround(pitch(p,neck,faceTilt),neck,faceYaw));
    const body=validColor(a.color,cat?'#d5d9d2':'#e1dfd2'),joint=cat?'#bbbfb7':'#c1c1b3',dark='#70786f';
    const form=(kind,p,dims,paint=body,transform=torso)=>frame.formed(kind,p,dims,paint,transform);
    const link=(p,q,w,d,color=body)=>frame.link(p,q,w*size,d*size,color,'rod');
    const cap=(p,diam,color=body)=>frame.add('oval',p,[diam*size,diam*size,diam*size],color,a.yaw);
    const headY=shoulderH+(cat?.165:.150),snoutZ=cat?.412:.471;
    const flank=p=>torso([p[0],p[1]+(shoulderH-hipH)*p[2]/.43,p[2]]);
    form('flank',[0,(hipH+shoulderH)/2,-.01],cat?[.211,.231,.68]:[.268,.282,.71],body,flank);
    link(torso(shoulder),head([0,headY-.023,.318]),cat?.155:.183,cat?.147:.187);
    form('oval',[0,headY,.333],cat?[.210,.177,.186]:[.211,.181,.203],body,head);
    for(const side of [-1,1]){
      if(cat){
        form('ear',[side*.067,headY+.082,.324],[.079,.120,.055],body,head);
        form('ear',[side*.067,headY+.084,.351],[.042,.067,.009],joint,head);
        form('oval',[side*.046,headY+.009,.410],[.025,.019,.014],dark,head);
        form('oval',[side*.033,headY-.043,.413],[.071,.049,.052],body,head);
      }else{
        const earEnd=head([side*.106,headY-.04,.264]);
        link(head([side*.074,headY+.06,.315]),earEnd,.082,.065,joint);cap(earEnd,.055,joint);
        form('oval',[side*.061,headY+.025,.410],[.029,.023,.017],dark,head);
      }
      const key=side===1?'R':'L',phase=time*(cat?6.1:4.8)+index*.75;
      const walk=a.pose==='walk'?Math.sin(phase)*side:0,contact=a.pose==='walk'?Math.cos(phase)*side:0;
      const frontLift=Math.max(0,contact)*.065,rearLift=Math.max(0,-contact)*.061;
      const foreHip=[side*(cat?.074:.085),shoulderH,.186],elbow=[side*.089,.251+frontLift*.35,.136+walk*.061],wrist=[side*.091,.076+frontLift,.193+walk*.126];
      const arm=-dial(rig,'arm'+key,-62,130),bend=-dial(rig,'elbow'+key,-20,132);
      // A torso lean can change shoulder height while a supporting paw stays planted.
      const shoulderShift=p=>{
        const q=pitch(p,rump,tilt),share=bounded((p[1]-.14)/(shoulderH-.14),0,1);
        return p.map((n,i)=>n+(q[i]-n)*share);
      };
      const fRoot=shoulderShift(foreHip),fElbow=shoulderShift(elbow),lift=arm+(a.pose==='gesture'&&side===1?-.60:0);
      const front=p=>place(pitch(shoulderShift(p),fRoot,lift)),paw=p=>place(pitch(pitch(shoulderShift(p),fElbow,bend),fRoot,lift));
      link(torso(foreHip),front(elbow),cat?.082:.099,cat?.078:.101);link(front(elbow),paw(wrist),cat?.059:.077,cat?.056:.074);
      cap(front(elbow),cat?.065:.080);cap(paw(wrist),cat?.049:.055);
      form('oval',[wrist[0],(cat?.033:.038)+frontLift,wrist[2]+.026],cat?[.077,.065,.112]:[.092,.075,.135],body,paw);
      const legHip=[side*(cat?.076:.092),hipH,-.197],knee=[side*.093,sitting?.144:.250,sitting?-.070:-.106-walk*.055];
      const hock=[side*.090,.117+rearLift*.74,sitting?-.281:-.281-walk*.075],ankle=[side*.090,.063+rearLift,sitting?-.227:-.247-walk*.126];
      const rear=p=>place(pitch(p,knee,dial(rig,'knee'+key,-18,125)));
      link(torso(legHip),place(knee),cat?.108:.132,cat?.114:.142);
      link(place(knee),rear(hock),cat?.074:.088,cat?.076:.095);link(rear(hock),rear(ankle),.055,.062);
      cap(place(knee),cat?.083:.10);cap(rear(hock),cat?.053:.063);cap(rear(ankle),.048);
      form('oval',[ankle[0],(cat?.030:.0365)+rearLift,ankle[2]+.03],cat?[.083,.059,.108]:[.10,.072,.139],body,rear);
      frame.pin(a.id,'arm'+key,torso(foreHip));frame.pin(a.id,'elbow'+key,front(elbow));frame.pin(a.id,'hand'+key,paw(wrist));
      frame.pin(a.id,'hip'+key,torso(legHip));frame.pin(a.id,'knee'+key,place(knee));frame.pin(a.id,'ankle'+key,rear(ankle));
    }
    if(!cat)form('oval',[0,headY-.022,.434],[.129,.087,.175],body,head);
    form('oval',[0,headY-(cat?.033:.005),cat?snoutZ+.028:snoutZ+.040],cat?[.040,.023,.023]:[.079,.036,.041],dark,head);
    const tail=cat?[[0,hipH+.03,-.28],[.018,.51,-.38],[.059,.66,-.409],[.096,.752,-.396],[.115,.77,-.345]]:
      [[0,hipH+.045,-.27],[.016,hipH+.062,-.415],[.047,hipH+.114,-.542],[.078,hipH+.164,-.625]];
    for(let i=1;i<tail.length;i++){
      const thick=(cat?.052:.088)*(1-i/(tail.length+1)*.77);
      link(torso(tail[i-1]),torso(tail[i]),thick,thick);form('oval',tail[i],[thick*.76,thick*.76,thick*.76]);
    }
    frame.pin(a.id,'lean',torso(rump));frame.pin(a.id,'headYaw',head([0,headY,.411]));frame.pin(a.id,'headPitch',torso(neck));
  }
  function propParts(frame,o) {
    const x=number(o.x),y0=number(o.y),z=number(o.z),yaw=number(o.yaw),w=Math.max(.05,number(o.w,1)),h=Math.max(.05,number(o.h,1)),d=Math.max(.05,number(o.d,1));
    const shell=validColor(o.color,'#d2d3c9'), base='#b1b6ac',edge='#ced0c8';
    function coordinates(angle){
      const co=Math.cos(angle*DEG),si=Math.sin(angle*DEG);
      return ([ox,y,oz])=>[x+ox*co+oz*si,y+y0,z+oz*co-ox*si];
    }
    const transform=coordinates(yaw);
    const piece=(kind,ox,y,oz,sx,sy,sz,c=shell)=>frame.add(kind,transform([ox,y,oz]),[sx,sy,sz],c,yaw);
    if(scope.JJStageModels.drawProp(frame,o))return;
    if(o.kind==='door'){
      const post=Math.min(w*.14,.14),cap=Math.min(h*.12,.15);
      for(const sign of [-1,1])piece('box',sign*(w-post)/2,(h-cap)/2,0,post,h-cap,d,shell);
      piece('box',0,h-cap/2,0,w,cap,d,shell);piece('box',0,.014,0,w,.028,d*.92,base);
    }else if(o.kind==='table'||o.kind==='bench'){
      const top=Math.min(.10,h*.14),leg=Math.max(.035,Math.min(w,d)*.14);
      piece('box',0,h-top/2,0,w,top,d);
      for(const side of [-1,1]){
        if(o.kind==='bench') piece('box',side*w*.36,(h-top)/2,0,leg*1.1,h-top,d*.72,base);
        else for(const sideZ of [-1,1]) piece('box',side*(w/2-leg*.9),(h-top)/2,sideZ*(d/2-leg*.9),leg,h-top,leg,base);
      }
    }else if(o.kind==='pillar'||o.kind==='cylinder'){
      piece('cylinder',0,h/2,0,w,h,d);
      if(o.kind==='pillar')piece('cylinder',0,Math.min(.045,h*.07),0,w*1.05,Math.min(.09,h*.14),d*1.05,edge);
    }else if(o.kind==='sphere')piece('oval',0,h/2,0,w,h,d);
    else if(o.kind==='platform'||o.kind==='rail'||o.kind==='train'){
      // The catalogue dimensions always describe the footprint. Keep features aligned to the long side.
      const heading=yaw+(w>d?90:0),P=coordinates(heading),A=Math.min(w,d),L=Math.max(w,d);
      const part=(k,xx,yy,zz,dx,dy,dz,color)=>frame.add(k,P([xx,yy,zz]),[dx,dy,dz],color,heading);
      if(o.kind==='rail'){
        const gauge=A*.70,steel='#a9afb1',ties='#88867c',count=Math.max(3,Math.min(34,Math.round(L/.61)));
        part('box',0,.10*h,0,A*.99,h*.20,L,'#898d88');
        for(let i=0;i<count;i++)part('box',0,h*.36,L*((i+.5)/count-.5),A*.98,h*.34,Math.min(.23,L/count*.42),ties);
        for(const side of [-1,1]){
          part('box',side*gauge/2,h*.68,0,A*.030,h*.34,L,steel);
          part('box',side*gauge/2,h*.91,0,A*.068,h*.18,L,'#d4d7d2');
        }
      }else if(o.kind==='platform'){
        // y is the walking surface. A station may set groundY lower for a visible track bed.
        part('box',0,-h*.48,0,A,h,L,shell);part('box',0,-.027,0,A*1.011,.068,L,'#ced0c5');
        const count=Math.max(2,Math.min(24,Math.round(L/.78)));
        for(const side of [-1,1]){
          part('box',side*A*.462,.011,0,Math.min(.085,A*.05),.013,L*.992,'#cfba76');
          for(let i=0;i<count;i++)part('box',side*A*.428,.012,L*((i+.5)/count-.5),Math.min(.08,A*.035),.010,L/count*.33,'#b8b396');
        }
      }else{
        const alloy=validColor(o.color,'#d5d8d3'),glass='#576b70',seal='#8b9999',iron='#747c78';
        part('carriage',0,h*.577,0,A*.98,h*.80,L*.984,alloy);
        part('box',0,h*.205,0,A*.86,h*.12,L*.94,'#969e99');
        for(const tip of [-1,1]){
          part('box',0,h*.633,tip*L*.493,A*.76,h*.25,Math.min(.08,L*.009),glass);
          part('box',0,h*.592,tip*L*.500,A*.025,h*.18,.020,alloy);
          part('box',0,h*.34,tip*L*.494,A*.83,h*.046,.03,seal);
          for(const side of [-1,1])part('oval',side*A*.319,h*.424,tip*L*.493,A*.116,h*.054,.05,'#eee5c8');
          part('box',0,h*.131,tip*L*.307,A*.73,h*.12,L*.22,iron);
          for(const axle of [-1,1]){
            const zz=tip*L*.307+axle*L*.056,diam=Math.min(h*.235,L*.10,A*.39);
            for(const side of [-1,1]){
              const xx=side*A*.374,cy=diam/2;
              const wheel=([a,b,c])=>P([xx+b,cy-a,zz+c]);
              frame.formed('cylinder',[0,0,0],[diam,A*.07,diam],iron,wheel);
              const hub=([a,b,c])=>P([xx+side*A*.039+b,cy-a,zz+c]);
              frame.formed('cylinder',[0,0,0],[diam*.46,.018,diam*.46],'#afb3ad',hub);
            }
          }
        }
        const n=Math.max(4,Math.min(15,Math.round(L/Math.max(.72,A*.47))));
        for(const side of [-1,1]){
          part('box',side*A*.492,h*.513,0,.018,h*.035,L*.95,'#91a29f');
          for(let k=0;k<n;k++){
            const zz=L*.84*((k+.5)/n-.5),span=L*.84/n,door=k===1||k===n-2;
            if(door){
              part('box',side*A*.495,h*.475,zz,.021,h*.51,span*.81,seal);
              part('box',side*A*.503,h*.46,zz,.022,h*.465,span*.74,alloy);
              part('box',side*A*.512,h*.595,zz,.012,h*.18,span*.61,glass);
              part('box',side*A*.517,h*.464,zz,.012,h*.452,Math.min(.019,span*.04),seal);
            }else{
              part('box',side*A*.492,h*.61,zz,.021,h*.235,span*.86,seal);
              part('box',side*A*.499,h*.61,zz,.015,h*.199,span*.795,glass);
            }
          }
        }
        for(const s of [-1,1])part('carriage',0,h*.99,s*L*.247,A*.49,h*.055,L*.14,'#aab2ad');
      }
    }else piece('box',0,h/2,0,w,h,d);
  }
  function subjectPoint(scene,id,time){
    const obj=subjectAt(scene,id,time);
    if(!obj||!obj.visible)return null;
    return {x:obj.x,y:obj.y+(obj.model?obj.height*.86:obj.kind==='platform'||obj.kind==='rail'?0:number(obj.h,1)*.5),z:obj.z};
  }
  function lights(scene,time=0) {
    const M=scope.JJMotion,timing=shotAt(scene,time);
    return (scope.JJShotLighting?.list(scene,timing.shot)||list(scene,'lights')).filter(l=>!l.stageHidden&&!scene.lights?.find(base=>base.id===l.id)?.stageHidden).map(l=>{
      const kind=l.kind||'key', power=scope.MomoStageTimeline.gate(scene,'lights',l.id,time)?bounded(number(l.power,1),0,8):0;
      const defaultHalf=({spot:25,key:47,fill:60,rim:37,area:79,tube:29,sun:0,point:180})[kind]||47;
      const angle=kind==='point'?180:kind==='sun'?0:kind==='area'?79:bounded(number(l.angle,defaultHalf*2),4,172)/2;
      const softness=bounded(number(l.softness,kind==='spot'?.32:.68),0,1);
      const target=kind!=='point'&&l.aimTarget?subjectPoint(scene,l.aimTarget,time):null;
      const base={id:l.id,kind,x:number(l.x),y:number(l.y,3),z:number(l.z),
        aimX:target?.x??number(l.aimX),aimY:target?.y??number(l.aimY,1),aimZ:target?.z??number(l.aimZ),
        power,color:validColor(l.color,'#fff0d3'),angle,softness,intensity:power*({key:57,spot:78,fill:39,rim:72,point:32,sun:1.65,area:64,tube:60}[kind]||57)};
      if(l.nativeLight?.motion?.length){
        const e=l.nativeLight,initial=e.pos||[(e.x-50)*.24,2.6,(e.y-50)*.24],frame=scope.MomoNativeModels.frame(e,time);
        base.x+=frame.pos[0]-initial[0];base.y+=frame.pos[1]-initial[1];base.z-=frame.pos[2]-initial[2];
      }
      if(kind==='area'||kind==='tube'){
        base.emitWidth=bounded(number(l.emitWidth,kind==='area'?1.5:1.8),.1,12);
        if(kind==='area')base.emitHeight=bounded(number(l.emitHeight,1),.1,12);
      }
      if(!M?.has(timing.shot,'lights',l.id))return base;
      return M.directed(base,M.sample(timing.shot,'lights',l.id,M.atSpan(timing,time)));
    });
  }
  // Integrate a one-sided luminous surface at spatially separated points.
  // Each sample carries a fixed share of flux; enlarging a source does not multiply its power.
  function emitterSamples(l){
    if(l.kind!=='area'&&l.kind!=='tube')return [l];
    const dir=normalise([l.aimX-l.x,l.aimY-l.y,l.aimZ-l.z]);
    const [forwardX,forwardZ]=horizontalUnit(dir[0],dir[2]);
    const right=[forwardZ,0,-forwardX],up=[-forwardX*dir[1],Math.hypot(dir[0],dir[2]),-forwardZ*dir[1]];
    // Two-point Gaussian quadrature on each panel axis, three points along a strip.
    const a=1/(2*Math.sqrt(3)),b=Math.sqrt(3/5)/2;
    const samples=l.kind==='area'?[[-a,-a,.25],[-a,a,.25],[a,-a,.25],[a,a,.25]]:
      [[-b,0,5/18],[0,0,8/18],[b,0,5/18]];
    return samples.map(([x,y,weight])=>{
      const du=x*l.emitWidth,dv=y*(l.emitHeight||0),dx=right[0]*du+up[0]*dv,dy=up[1]*dv,dz=right[2]*du+up[2]*dv;
      return {...l,x:l.x+dx,y:l.y+dy,z:l.z+dz,aimX:l.aimX+dx,aimY:l.aimY+dy,aimZ:l.aimZ+dz,intensity:l.intensity*weight};
    });
  }
  function groundMaps(T) {
    const tile=document.createElement('canvas');tile.width=tile.height=160;
    const c=tile.getContext('2d');c.fillStyle='#e7e7e7';c.fillRect(0,0,160,160);
    c.fillStyle='#cccccc';c.fillRect(0,0,1.3,160);c.fillRect(0,0,160,1.3);
    c.fillStyle='#dddddd';c.fillRect(80,0,1,160);c.fillRect(0,80,160,1);
    const floor=new T.CanvasTexture(tile);floor.wrapS=floor.wrapT=T.RepeatWrapping;floor.repeat.set(72,72);floor.colorSpace=T.SRGBColorSpace;
    const skyCanvas=document.createElement('canvas');skyCanvas.width=8;skyCanvas.height=256;
    const skyContext=skyCanvas.getContext('2d'), grad=skyContext.createLinearGradient(0,0,0,256);
    grad.addColorStop(0,'#a9a9a9');grad.addColorStop(.6,'#cccccc');grad.addColorStop(1,'#dfdfdf');
    skyContext.fillStyle=grad;skyContext.fillRect(0,0,8,256);
    const sky=new T.CanvasTexture(skyCanvas);sky.colorSpace=T.SRGBColorSpace;
    return {floor,sky};
  }
  // Focal length, gate height and focus distance are converted to metres before evaluating defocus.
  // The circle of confusion is expressed as a radius in output pixels.
  function lensScale(c,height){
    const h=scope.JJOptics.gate(c.shot)/1000,f=h/(2*Math.tan(c.fov*DEG/2)),aperture=bounded(number(c.shot.aperture,2.8),.7,32);
    return height*f*f/(2*h*aperture*Math.max(.0001,c.focusDistance-f));
  }
  const taps=[[.12,.29],[-.29,.12],[.31,-.22],[-.22,-.33],[.57,.15],[-.16,.60],[-.57,-.18],[.13,-.61],
    [.77,.48],[-.46,.78],[-.78,-.45],[.44,-.79],[.94,-.04],[-.05,-.94],[-.94,.05],[.04,.94]];
  function depthPass(T,renderer) {
    if(!T.DepthTexture||!T.WebGLRenderTarget||!T.ShaderMaterial||
       !(renderer.capabilities.isWebGL2||renderer.extensions.has('WEBGL_depth_texture')))return null;
    const view=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,0,1),quad=new T.PlaneGeometry(2,2);
    const uniforms={colorMap:{value:null},depthMap:{value:null},pixel:{value:new T.Vector2()},
      focalPlane:{value:3},cocScale:{value:1},radiusMax:{value:18}};
    const material=new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,blending:T.NoBlending,
      vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:[
        'varying vec2 vUv; uniform sampler2D colorMap,depthMap; uniform vec2 pixel; uniform float focalPlane,cocScale,radiusMax;',
        'float depthAt(vec2 p){float d=texture2D(depthMap,p).x;return 6.0/(120.0-d*119.95);}',
        'void main(){float center=depthAt(vUv);float radius=min(radiusMax,cocScale*abs(1.-focalPlane/center));',
        'vec3 sum=texture2D(colorMap,vUv).rgb;float weight=1.;',
        'if(radius>.40){vec2 p;float z,w;',
        ...taps.map(([x,y])=>'p=clamp(vUv+vec2('+x.toFixed(3)+','+y.toFixed(3)+')*radius*pixel,vec2(.0),vec2(1.));'+
          'z=depthAt(p);w=z<center*.975 ? 1.-smoothstep(.3,.9,1.-min(1.,cocScale*abs(1.-focalPlane/z)/max(.1,radius))) : 1.;sum+=texture2D(colorMap,p).rgb*w;weight+=w;'),
        '}else{vec3 l=texture2D(colorMap,vUv-vec2(pixel.x,0.)).rgb, r=texture2D(colorMap,vUv+vec2(pixel.x,0.)).rgb;',
        'vec3 u=texture2D(colorMap,vUv+vec2(0.,pixel.y)).rgb,d=texture2D(colorMap,vUv-vec2(0.,pixel.y)).rgb;vec3 luminance=vec3(.21,.72,.07);',
        'if(min(abs(dot(l-r,luminance)),abs(dot(u-d,luminance)))>.045)sum=mix(sum,.25*(l+r+u+d),.32);}',
        'gl_FragColor=vec4(sum/weight,1.0);',
        '#include <tonemapping_fragment>',
        '#include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    view.add(new T.Mesh(quad,material));
    const hdr=renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float');
    const target=new T.WebGLRenderTarget(1,1,{minFilter:T.LinearFilter,magFilter:T.LinearFilter,
      format:T.RGBAFormat,type:hdr?T.HalfFloatType:T.UnsignedByteType,depthBuffer:true,stencilBuffer:false});
    target.depthTexture=new T.DepthTexture(1,1,T.UnsignedShortType);target.depthTexture.format=T.DepthFormat;
    target.depthTexture.minFilter=target.depthTexture.magFilter=T.NearestFilter;
    uniforms.colorMap.value=target.texture;uniforms.depthMap.value=target.depthTexture;
    let width=0,height=0;
    return {
      begin(w,h){if(w!==width||h!==height){target.setSize(w,h);width=w;height=h;}renderer.setRenderTarget(target);},
      finish(c){
        uniforms.pixel.value.set(1/width,1/height);uniforms.focalPlane.value=c.focusDistance;
        uniforms.cocScale.value=lensScale(c,height);uniforms.radiusMax.value=bounded(height/40,5,25);
        renderer.setRenderTarget(null);renderer.render(view,camera);
      },
      dispose(){target.dispose();material.dispose();quad.dispose();}
    };
  }
  function graphics(T,geometry) {
    const surface=document.createElement('canvas');
    const flags={alpha:false,antialias:true,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance'};
    let gl;
    try {gl=surface.getContext('webgl2',flags)||surface.getContext('webgl',flags);} catch {}
    if (!gl) return null;
    const renderer=new T.WebGLRenderer({...flags,context:gl,canvas:surface});
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.03;renderer.outputColorSpace=T.SRGBColorSpace;
    const room=new T.Scene(), maps=groundMaps(T);
    const native=scope.MomoNativeModels?.bind(room);
    const studioKey=new T.SpotLight('#ffffff',135,40,.62,.65,1.4),studioFill=new T.DirectionalLight('#ffffff',.58);
    studioKey.position.set(2.5,10,3);studioFill.position.set(-6,4,-6);room.add(studioKey,studioFill);
    room.background=maps.sky;room.fog=new T.FogExp2('#cccccc',.018);
    const environment=new T.HemisphereLight('#ffffff','#888888',.63);room.add(environment);
    const floorGeo=new T.PlaneGeometry(144,144);
    const floorMat=new T.MeshStandardMaterial({color:'#d5d5d5',roughness:.98,map:maps.floor});
    const floor=new T.Mesh(floorGeo,floorMat);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;room.add(floor);
    const plastic=new T.MeshStandardMaterial({color:'#ffffff',roughness:.88,metalness:0});
    const groups=new Map(),lamps=[], col=new T.Color();
    const camera=new T.PerspectiveCamera(40,16/9,.05,120);
    let width=0,height=0,oldShadowKey=null,previousShadowPass=false;
    let optics;
    function models(items) {
      const parts=new Map();
      for(const item of items){if(!parts.has(item.kind))parts.set(item.kind,[]);parts.get(item.kind).push(item);}
      for(const [kind,g] of groups) if(!parts.has(kind)) g.count=0;
      for(const [kind,batch] of parts){
        let g=groups.get(kind);
        if(!g || g.instanceMatrix.count<batch.length) {
          if(g){room.remove(g);g.dispose();}
          g=new T.InstancedMesh(geometry[kind],plastic,2**Math.ceil(Math.log2(Math.max(2,batch.length))));
          g.frustumCulled=false;g.castShadow=g.receiveShadow=true;room.add(g);groups.set(kind,g);
        }
        g.count=batch.length;
        batch.forEach((item,i)=>{g.setMatrixAt(i,item.matrix);g.setColorAt(i,col.set(item.color));});
        g.instanceMatrix.needsUpdate=true;g.instanceColor.needsUpdate=true;
      }
    }
    function removeLamp(l) {
      room.remove(l);if(l.target)room.remove(l.target);l.shadow?.map?.dispose();
      l.shadow?.mapPass?.dispose();l.dispose();
    }
    function setLights(defs,frame) {
      let shadowCount=0;
      while(lamps.length>defs.length)removeLamp(lamps.pop());
      defs.forEach((l,i)=>{
        const point=l.kind==='point',sun=l.kind==='sun';
        const lampClass=point?T.PointLight:sun?T.DirectionalLight:T.SpotLight;
        let lamp=lamps[i];
        if(lamp&&!(lamp instanceof lampClass)){removeLamp(lamp);lamp=null;}
        if(!lamp){
          lamp=new lampClass();
          if(lamp.target)room.add(lamp.target);room.add(lamp);lamps[i]=lamp;
        }
        lamp.position.set(l.x,l.y,-l.z);lamp.color.set(l.color);lamp.intensity=l.intensity;
        if(!sun){lamp.decay=2;lamp.distance=0;}
        if(!point)lamp.target.position.set(l.aimX,l.aimY,-l.aimZ);
        if(!sun&&!point){lamp.angle=l.angle*DEG;lamp.penumbra=l.softness;}
        if(sun){
          // The fixture sets the direction. Center the shadow map on the shot independently of fixture distance.
          const v=normalise([l.x-l.aimX,l.y-l.aimY,l.z-l.aimZ]);
          lamp.target.position.set(frame.aimX,frame.aimY,-frame.aimZ);
          lamp.position.set(frame.aimX+v[0]*28,frame.aimY+v[1]*28,-frame.aimZ-v[2]*28);
          const cam=lamp.shadow.camera;cam.left=-16;cam.right=16;cam.top=16;cam.bottom=-16;cam.updateProjectionMatrix();
        }
        const shadowBudget=defs.length===4&&defs.every(d=>d.kind==='area')?4:3;
        const casts=l.power>0 && shadowCount<shadowBudget && (!point || defs.length===1);
        if(casts)shadowCount++;
        lamp.castShadow=casts;
        lamp.shadow.mapSize.set(point?256:768,point?256:768);
        lamp.shadow.bias=-.00035;lamp.shadow.normalBias=.012;lamp.shadow.camera.near=.14;lamp.shadow.camera.far=65;
      });
    }
    return {
      pins:id=>native?.pins?.(id)??[],
      hit:(ray,ignored)=>native?.hit(ray,ignored),
      draw(ctx,scene,parts,c,defs,w,h,key,nativeObjects,time,pass,director){
        if(gl.isContextLost())return false;
        if(width!==w||height!==h){renderer.setSize(w,h,false);width=w;height=h;}
        const focused=!pass&&(c.shot.focusMode==='manual'||c.shot.focusMode==='target');
        if(focused&&optics===undefined)optics=depthPass(T,renderer);
        if(focused&&!optics)return false;
        if(focused)optics.begin(w,h);
        const geometryChanged=native?.sync(nativeObjects,time,object=>stageMatrix(T,object));
        // A depth/label pass may replace a lamp or pose without updating its beauty shadow.
        if(pass||(geometryChanged??(nativeObjects.length>0)))oldShadowKey=null;
        studioKey.visible=studioFill.visible=!!scene.nativeStudioLighting;
        models(parts);setLights(defs,c);environment.intensity=1.8*bounded(number(scene.ambient,.35),0,1);
        floor.position.y=number(scene.groundY);
        camera.fov=c.fov;camera.aspect=w/h;camera.position.set(c.x,c.y,-c.z);
        const basis=axes(c);
        camera.up.set(basis.up[0],basis.up[1],-basis.up[2]);
        camera.lookAt(c.aimX,c.aimY,-c.aimZ);camera.updateProjectionMatrix();
        if(pass){
          const oldFog=room.fog,oldBack=room.background;let restore;
          const helper=pass==='depth'?new T.MeshDepthMaterial():new T.MeshBasicMaterial({toneMapped:false,fog:false});
          try {
            room.fog=null;room.background=new T.Color('#000000');
            if(pass==='depth'){
              // Clip-space W in a perspective camera is linear eye distance. Keep subjects distinct even in a distant wide shot.
              const middle=Math.max(1,Math.hypot(c.aimX-c.x,c.aimY-c.y,c.aimZ-c.z));
              helper.onBeforeCompile=shader=>{
                shader.uniforms.depthMiddle={value:middle};
                shader.fragmentShader='uniform float depthMiddle;\n'+shader.fragmentShader.replace('vec3( 1.0 - fragCoordZ )','vec3( depthMiddle / (depthMiddle + max(0.0, vHighPrecisionZW.y)) )');
              };
              room.overrideMaterial=helper;
            }
            else{
              floor.visible=false;restore=native?.labels(id=>pass.get(id));
              for(const g of groups.values())g.material=helper;
              models(parts.map(p=>({...p,color:pass.get(p.id)})));
            }
            renderer.render(room,camera);ctx.drawImage(surface,0,0,w,h);
          }finally{
            restore?.();room.overrideMaterial=null;room.fog=oldFog;room.background=oldBack;floor.visible=true;
            for(const g of groups.values())g.material=plastic;
            helper.dispose();
          }
          return true;
        }
        // A camera-only move does not invalidate a light's shadow texture.
        const changed=key!==oldShadowKey, casts=lamps.some(lamp=>lamp.castShadow);
        renderer.shadowMap.needsUpdate=changed;oldShadowKey=key;
        renderer.render(room,camera);
        // In r160 a shadow pass can mark an instance buffer with the next main-pass frame number.
        // When the final shadow light goes away, finish that transition before copying the image.
        if(changed && previousShadowPass && !casts)renderer.render(room,camera);
        previousShadowPass=changed&&casts;
        if(focused)optics.finish(c);
        ctx.drawImage(surface,0,0,w,h);return true;
      },
      dispose(){
        native?.dispose();
        studioKey.dispose();studioFill.dispose();
        for(const l of lamps)removeLamp(l);for(const mesh of groups.values())mesh.dispose();
        optics?.dispose();maps.floor.dispose();maps.sky.dispose();floorGeo.dispose();floorMat.dispose();plastic.dispose();
        renderer.dispose();renderer.forceContextLoss();
      }
    };
  }

  const rgb=color=>[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
  const normalise=v=>{const n=Math.hypot(...v)||1;return v.map(c=>c/n);};
  function vertexLighting(point,n,base,defs) {
    const sky=(.34+.12*Math.max(0,n[1]))*defs.ambient/.35;
    const channels=[sky,sky,sky];
    for(const l of defs){
      if(l.intensity<=0)continue;
      if(l.kind==='sun'){
        const gain=l.intensity*Math.max(0,-dot(n,l.dir))*.36;
        for(let i=0;i<3;i++)channels[i]+=l.tint[i]*gain;
        continue;
      }
      const d=[l.x-point[0],l.y-point[1],l.z-point[2]],d2=Math.max(.15,dot(d,d)),inv=1/Math.sqrt(d2);
      const nd=Math.max(0,dot(n,d)*inv);
      if(nd===0)continue;
      let beam=1;
      if(l.kind!=='point'){
        const cos=-dot(l.dir,d)*inv;
        beam=bounded((cos-l.outer)/Math.max(.0001,l.inner-l.outer),0,1);
        beam=beam*beam*(3-2*beam);
      }
      const gain=l.intensity/(d2+1)*nd*beam*.36;
      for(let i=0;i<3;i++)channels[i]+=l.tint[i]*gain;
    }
    return channels.map((value,i)=>Math.min(255,255*base[i]*Math.sqrt(value/(1+value*.46))));
  }
  // Software rendering keeps projection and per-pixel visibility on devices that refuse a WebGL context.
  // The z-buffer stores reciprocal optical depth, which interpolates linearly in screen space.
  function software(T,geometry) {
    let image,ink,zbuffer,lensBuffer,ow=0,oh=0;
    const triDb=new Map();
    for(const [name,geom] of Object.entries(geometry)){
      const index=geom.index?.array || Array.from({length:geom.attributes.position.count},(_,i)=>i);
      triDb.set(name,{index,pos:geom.attributes.position.array,norm:geom.attributes.normal.array});
    }
    const packed=(r,g,b)=>((255<<24)|(b<<16)|(g<<8)|r)>>>0;
    const clipNear=verts=>{
      const result=[];
      for(let i=0;i<verts.length;i++){
        const a=verts[i],b=verts[(i+1)%verts.length],on=a[2]>=.05,other=b[2]>=.05;
        if(on)result.push(a);
        if(on!==other){const t=(.05-a[2])/(b[2]-a[2]);result.push(a.map((value,k)=>k===2?.05:value+(b[k]-value)*t));}
      }
      return result;
    };
    function triangle(a,b,c,color,shadow=false) {
      const abx=b[0]-a[0],aby=b[1]-a[1],acx=c[0]-a[0],acy=c[1]-a[1];
      const area=abx*acy-aby*acx;if(Math.abs(area)<.01)return;
      const left=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),right=Math.min(ow-1,Math.ceil(Math.max(a[0],b[0],c[0])));
      const top=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),bottom=Math.min(oh-1,Math.ceil(Math.max(a[1],b[1],c[1])));
      const invArea=1/area, dxU=acy*invArea,dyU=-acx*invArea,dxV=-aby*invArea,dyV=abx*invArea;
      const smooth=a.length>3;
      for(let y=top;y<=bottom;y++) {
        const ax=left+.5-a[0],ay=y+.5-a[1];
        let u=ax*dxU+ay*dyU,v=ax*dxV+ay*dyV,off=y*ow+left;
        for(let x=left;x<=right;x++,off++,u+=dxU,v+=dxV)if(u>=0&&v>=0&&u+v<=1){
          const invZ=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]);
          if(invZ>=zbuffer[off]-.0000001){
            if(shadow){ if((ink[off]>>>24)===254)continue;const pix=ink[off];ink[off]=((254<<24)|(((pix>>>16)&255)*.75<<16)|(((pix>>>8)&255)*.75<<8)|((pix&255)*.75))>>>0; }
            else {
              if(smooth){
                const k=1-u-v,depth=1/invZ;
                ink[off]=packed((a[3]*k+b[3]*u+c[3]*v)*depth,(a[4]*k+b[4]*u+c[4]*v)*depth,(a[5]*k+b[5]*u+c[5]*v)*depth);
              }else ink[off]=color;
              zbuffer[off]=invZ;
            }
          }
        }
      }
    }
    return function draw(ctx,parts,c,defs,w,h,ambient,ground) {
      if(ow!==w||oh!==h||!image){ow=w;oh=h;image=ctx.createImageData(w,h);ink=new Uint32Array(image.data.buffer);zbuffer=new Float32Array(w*h);}
      zbuffer.fill(0);
      for(let y=0;y<h;y++){
        const k=y/h;ink.fill(packed(170+44*k,170+44*k,170+44*k),y*w,(y+1)*w);
      }
      const basis=axes(c),focus=h/(2*Math.tan(c.fov*DEG/2));
      const lampDefs=defs.map(l=>({...l,tint:rgb(l.color),dir:normalise([l.aimX-l.x,l.aimY-l.y,l.aimZ-l.z]),
        outer:Math.cos(l.angle*DEG),inner:Math.cos(l.angle*DEG*(1-l.softness))}));
      lampDefs.ambient=ambient;
      const camSpace=p=>{const d=[p[0]-c.x,p[1]-c.y,p[2]-c.z];return [dot(d,basis.right),dot(d,basis.up),dot(d,basis.forward)];};
      const screen=v=>{
        const inverse=1/v[2],point=[w/2+focus*v[0]*inverse,h/2-focus*v[1]*inverse,inverse];
        if(v.length>3)point.push(v[3]*inverse,v[4]*inverse,v[5]*inverse);
        return point;
      };
      function faces(points,color,shadow=false){
        if(points.every(p=>p[2]<.05))return;
        const clipped=points.some(p=>p[2]<.05)?clipNear(points):points;
        if(clipped.length<3)return;
        const a=screen(clipped[0]);
        for(let i=1;i<clipped.length-1;i++)triangle(a,screen(clipped[i]),screen(clipped[i+1]),color,shadow);
      }
      // The tessellated floor provides a bounded studio floor and samples local light falloff.
      const centerX=Math.floor(c.aimX/2)*2,centerZ=Math.floor(c.aimZ/2)*2;
      const floorRow=(k)=>Array.from({length:65},(_,j)=>{
        const point=[centerX+j-32,ground,centerZ+k-32],v=camSpace(point);
        const fog=1-Math.exp(-(Math.max(0,v[2])**2)*.000324);
        const shade=vertexLighting(point,[0,1,0],[.89,.89,.89],lampDefs).map(n=>n*(1-fog)+204*fog);
        return [...v,...shade];
      });
      let prev=floorRow(0);
      for(let k=1;k<=64;k++){
        const row=floorRow(k);
        for(let j=0;j<64;j++)faces([prev[j],prev[j+1],row[j+1],row[j]],0);
        prev=row;
      }
      // Project silhouettes from the brightest local lamp onto the ground. Depth-correct geometry is drawn afterwards.
      const lamp=lampDefs.filter(l=>l.power>0&&(l.kind==='sun'?l.dir[1]<-.005:l.y>ground+.2)).sort((a,b)=>b.intensity-a.intensity)[0];
      const transformed=parts.map(item=>{
        const g=triDb.get(item.kind),m=item.matrix.elements,points=[],cams=[],shadow=[],base=rgb(item.color);
        const inverseScale2=[0,4,8].map(i=>1/(m[i]*m[i]+m[i+1]*m[i+1]+m[i+2]*m[i+2]));
        const center=[m[12],m[13],-m[14]],ld=lamp?normalise([center[0]-lamp.x,center[1]-lamp.y,center[2]-lamp.z]):null;
        const casts=lamp&&(lamp.kind==='point'||lamp.kind==='sun'||dot(ld,lamp.dir)>=lamp.outer-.08);
        for(let i=0;i<g.pos.length;i+=3){
          const x=g.pos[i],y=g.pos[i+1],z=g.pos[i+2];
          const p=[m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],-(m[2]*x+m[6]*y+m[10]*z+m[14])];
          const nx=g.norm[i]*inverseScale2[0],ny=g.norm[i+1]*inverseScale2[1],nz=g.norm[i+2]*inverseScale2[2];
          const normal=normalise([m[0]*nx+m[4]*ny+m[8]*nz,m[1]*nx+m[5]*ny+m[9]*nz,-(m[2]*nx+m[6]*ny+m[10]*nz)]);
          points.push(p);cams.push([...camSpace(p),...vertexLighting(p,normal,base,lampDefs)]);
          if(casts&&lamp.kind==='sun'&&p[1]>=ground){
            const distance=(ground-p[1])/lamp.dir[1];
            shadow.push(camSpace([p[0]+lamp.dir[0]*distance,ground+.002,p[2]+lamp.dir[2]*distance]));
          }else if(casts&&lamp.kind!=='sun'&&p[1]>=ground&&p[1]<lamp.y-.08){
            const f=Math.min(6,(lamp.y-ground)/(lamp.y-p[1]));
            shadow.push(camSpace([lamp.x+(p[0]-lamp.x)*f,ground+.002,lamp.z+(p[2]-lamp.z)*f]));
          }else shadow.push(null);
        }
        const index=g.index;
        if(casts)for(let i=0;i<index.length;i+=3){
          const a=shadow[index[i]],b=shadow[index[i+1]],d=shadow[index[i+2]];
          if(a&&b&&d)faces([a,b,d],0,true);
        }
        return {points,cams,index};
      });
      for(const {points,cams,index} of transformed)for(let i=0;i<index.length;i+=3){
        const ia=index[i],ib=index[i+1],ic=index[i+2];
        if(cams[ia][2]<=.05&&cams[ib][2]<=.05&&cams[ic][2]<=.05)continue;
        const a=points[ia],b=points[ib],d=points[ic],u=b.map((n,k)=>n-a[k]),v=d.map((n,k)=>n-a[k]);
        // Converting from graphics Z to stage Z changes winding.
        const n=normalise([v[1]*u[2]-v[2]*u[1],v[2]*u[0]-v[0]*u[2],v[0]*u[1]-v[1]*u[0]]);
        if(dot(n,[c.x-a[0],c.y-a[1],c.z-a[2]])<=0)continue;
        faces([cams[ia],cams[ib],cams[ic]],0);
      }
      if(c.shot.focusMode==='manual'||c.shot.focusMode==='target'){
        if(!lensBuffer||lensBuffer.length!==ink.length)lensBuffer=new Uint32Array(ink.length);
        lensBuffer.set(ink);
        const scale=lensScale(c,h),cap=bounded(h/40,5,25),focusDistance=c.focusDistance;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const i=y*w+x,z=zbuffer[i]||1/120,rad=Math.min(cap,scale*Math.abs(1-focusDistance*z));
          if(rad<.62)continue;
          const initial=lensBuffer[i];let rr=initial&255,gg=(initial>>>8)&255,bb=(initial>>>16)&255,count=1;
          for(let j=1;j<taps.length;j+=2){
            const [dx,dy]=taps[j],sx=bounded(Math.round(x+dx*rad),0,w-1),sy=bounded(Math.round(y+dy*rad),0,h-1),ix=sx+sy*w;
            const near=zbuffer[ix]||1/120;
            if(near>z*1.03 && scale*Math.abs(1-focusDistance*near)<rad*.45)continue;
            const color=lensBuffer[ix];rr+=color&255;gg+=(color>>>8)&255;bb+=(color>>>16)&255;count++;
          }
          ink[i]=packed(rr/count,gg/count,bb/count);
        }
      }
      ctx.putImageData(image,0,0);
    };
  }
  function planRenderer(canvas) {
    let mapping,picks=[],handles=[],previousScene,fit;
    function floorSize(obj,time){
      const native=obj.nativeEntity;
      const baseScale=native&&(scope.MomoNativeModels?.frame?.(native,time)?.scale3??native.scale3);
      const scale=i=>Math.max(.02,number(obj.stageScale?.[i],1)*number(baseScale?.[i],1));
      return {w:number(obj.w,.56*number(obj.physicalScale,1))*scale(0),d:number(obj.d,.38*number(obj.physicalScale,1))*scale(2)};
    }
    const size=()=>{const r=canvas.getBoundingClientRect();return [r.width||canvas.width,r.height||canvas.height];};
    function shotSpans(scene){
      const spans=Array.isArray(scene?.shots)&&scope.JJFilmTimeline?.spans?.(scene);
      if(Array.isArray(spans))return spans;
      let end=0;
      return list(scene,'shots').map((shot,index)=>{
        const start=end;end+=Math.max(.01,number(shot.duration,3));
        return {shot,index,start,end};
      });
    }
    function sampleCamera(scene,span,u){
      const local=(span.end-span.start)*u;
      const time=Math.min(span.start+local,span.end-1e-7);
      return resolveCamera(scene,{...span,local,u},time);
    }
    function layout(scene,w,h,actors,props,sequence,editor,ls) {
      const view=editor?.view;
      if(view&&[view.x,view.z,view.height].every(Number.isFinite)&&view.height>0){
        const scale=h/view.height;
        return {scale,cx:w/2-view.x*scale,cy:h/2+view.z*scale};
      }
      if(previousScene!==scene){previousScene=scene;fit=null;}
      let left=-3,right=3,bottom=-2,top=2;
      function include(x,z,r=0){x=number(x);z=number(z);left=Math.min(left,x-r);right=Math.max(right,x+r);bottom=Math.min(bottom,z-r);top=Math.max(top,z+r);}
      for(const a of actors){const r=Math.max(a.foot.w,a.foot.d)/2;include(a.x,a.z,r);include(number(a.endX,a.x),number(a.endZ,a.z),r);}
      for(const p of props){
        if(editor?.framing==='work' && (actors.length||ls.length) && Math.max(number(p.w),number(p.d))>4.5)continue;
        const a=number(p.yaw)*DEG,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
        const dx=(number(p.w,1)*c+number(p.d,1)*s)/2,dz=(number(p.w,1)*s+number(p.d,1)*c)/2;
        include(p.x-dx,p.z-dz);include(p.x+dx,p.z+dz);
      }
      for(const l of ls)include(l.x,l.z,.20);
      for(const span of sequence){
        for(let n=0;n<=6;n++){const c=sampleCamera(scene,span,n/6);include(c.x,c.z,.26);}
      }
      const next=[Math.floor((left-.24)/2)*2,Math.ceil((right+.24)/2)*2,Math.floor((bottom-.24)/2)*2,Math.ceil((top+.24)/2)*2];
      if(!fit||editor)fit=next;
      // Keeping the established bounds while dragging avoids an axis that runs away from the pointer.
      else fit=[Math.min(fit[0],next[0]),Math.max(fit[1],next[1]),Math.min(fit[2],next[2]),Math.max(fit[3],next[3])];
      const pad=w<420?16:25, scale=Math.max(.5,Math.min((w-pad*2)/(fit[1]-fit[0]),(h-pad*2)/(fit[3]-fit[2])));
      return {scale,cx:w/2-scale*(fit[0]+fit[1])/2,cy:h/2+scale*(fit[2]+fit[3])/2};
    }
    const world=(x,y)=>mapping?{x:(x-mapping.cx)/mapping.scale,z:(mapping.cy-y)/mapping.scale}:null;
    const planPoint=(x,z)=>mapping?{x:mapping.cx+x*mapping.scale,y:mapping.cy-z*mapping.scale}:null;
    function view(){
      if(!mapping)return null;
      const [w,h]=size(),center=world(w/2,h/2);
      return {x:center.x,z:center.z,height:h/mapping.scale};
    }
    function hitAll(x,y) {
      const choices=[];
      for(const p of picks){
        const dx=x-p.x,dy=y-p.y;
        if(p.rect){
          const co=Math.cos(p.angle),si=Math.sin(p.angle);
          const margin=p.tag?0:4;
          if(Math.abs(dx*co+dy*si)<=p.rx+margin&&Math.abs(-dx*si+dy*co)<=p.ry+margin)
            choices.push({id:p.id,priority:p.tag?3:1,d:Math.hypot(dx,dy)});
        }else{
          const d=Math.hypot(dx,dy);
          if(d<=p.radius)choices.push({id:p.id,priority:2,d});
        }
      }
      choices.sort((a,b)=>b.priority-a.priority || a.d-b.d);
      return [...new Set(choices.map(c=>c.id))];
    }
    function handleHit(x,y){
      return handles.map(h=>({h,d:Math.hypot(x-h.x,y-h.y)})).filter(a=>a.d<=15)
        .sort((a,b)=>a.d-b.d)[0]?.h||null;
    }
    function draw(ctx,scene,time,options) {
      const actors=list(scene,'actors').map(a=>actorAt(scene,a,time)).filter(a=>a.visible).map(a=>({...a,foot:floorSize(a,time)}));
      const props=list(scene,'props').map(p=>propAt(scene,p,time)).filter(p=>p.visible).map(p=>({...p,...floorSize(p,time)}));
      const sequence=shotSpans(scene).filter(span=>!span.shot.stageHidden);
      const allLights=lights(scene,time);
      const [w,h]=size();mapping=layout(scene,w,h,actors,props,sequence,options.editor,allLights);picks=[];handles=[];
      const m=mapping.scale,xy=(x,z)=>[mapping.cx+x*m,mapping.cy-z*m];
      ctx.save();ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      ctx.fillStyle='#232a33';ctx.fillRect(0,0,w,h);
      ctx.lineJoin='round';ctx.lineCap='round';ctx.textBaseline='middle';
      function line(points,color,width=1,dash=[]) {
        if(points.length<2)return;ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);
        ctx.setLineDash(dash);ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();ctx.setLineDash([]);
      }
      function polygon(points,fill,stroke,width=1){
        ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);
        ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke();}
      }
      function ellipse(x,y,rx,ry,fill,stroke,angle=0,width=1) {
        ctx.beginPath();ctx.ellipse(x,y,Math.max(.1,rx),Math.max(.1,ry),angle,0,2*Math.PI);
        if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
      }
      const small=w<410 || h<210;
      const unit=m>=26?.5:m>=13?1:m>=5?2:5;
      const lo=world(0,h),hi=world(w,0);
      for(let i=Math.ceil(lo.x/unit);i<=Math.floor(hi.x/unit);i++){
        const x=i*unit,[px]=xy(x,0);
        line([[px,0],[px,h]],i===0?'#687888':Number.isInteger(x)?'#3e4956':'#343e4a',i===0?1.2:.7);
      }
      for(let i=Math.ceil(lo.z/unit);i<=Math.floor(hi.z/unit);i++){
        const z=i*unit,[,py]=xy(0,z);
        line([[0,py],[w,py]],i===0?'#687888':Number.isInteger(z)?'#3e4956':'#343e4a',i===0?1.2:.7);
      }
      scope.JJProductionUI?.guide(ctx,scene,p=>{const [x,y]=xy(p.x,p.z);return {x,y};});
      const occupied=[],labels=[];
      function label(x,y,name,color,selected=false,id=''){
        const text=String(name||'').trim();if(text)labels.push({text,x,y,color,selected,id});
      }
      function ring(x,y,r){ellipse(x,y,r,r,null,'#9cc9ff',0,1.8);}
      const ratio=String(scene.aspect||'16:9').split(':').map(Number);
      const cameraAspect=bounded(number(options.cameraAspect,ratio.length===2&&ratio[0]>0&&ratio[1]>0?ratio[0]/ratio[1]:16/9),.25,4);
      const active=shotAt(scene,time);
      function travelLine(kind,id,tint){
        const path=scope.JJMotion?.planPath(active.shot,kind,id);
        if(!path?.length)return false;
        const points=path.map(p=>{
          if(p.x!=null&&p.z!=null)return xy(p.x,p.z);
          const sec=active.start+(active.frames-1)/24*p.u;
          const object=kind==='lights'?allLights.find(l=>l.id===id):subjectAt(scene,id,sec);
          return xy(p.x??object.x,p.z??object.z);
        });
        if(points.length>1&&points.some(p=>Math.hypot(p[0]-points[0][0],p[1]-points[0][1])>3)){
          line(points,tint,1.35,[4,4]);const end=points[points.length-1];ellipse(end[0],end[1],2.9,2.9,null,tint);
        }
        return true;
      }
      const selectedLight=allLights.find(l=>l.id===options.selected);
      if(selectedLight)travelLine('lights',selectedLight.id,selectedLight.color+'a8');
      const selectedProp=props.find(o=>o.id===options.selected);
      if(selectedProp)travelLine('props',selectedProp.id,'#c9cfa7');
      for(const l of allLights){
        const [x,y]=xy(l.x,l.z), [ex,ey]=xy(l.aimX,l.aimZ);
        if(l.power<=0)continue;
        const selected=options.selected===l.id;
        if(l.kind==='sun'){
          const [ux,uz]=horizontalUnit(l.aimX-l.x,l.aimZ-l.z),dx=ux,dy=-uz,end=Math.min(80,m*2.4);
          for(const side of [-1,0,1]){
            const x0=x-dy*side*8,y0=y+dx*side*8,x1=x0+dx*end,y1=y0+dy*end;
            line([[x0,y0],[x1,y1]],l.color+'85',1.5);line([[x1-dx*5-dy*2.5,y1-dy*5+dx*2.5],[x1,y1],[x1-dx*5+dy*2.5,y1-dy*5-dx*2.5]],l.color+'85',1.5);
          }
          if(selected)line([[x,y],[ex,ey]],l.color+'9c',1,[3,5]);continue;
        }
        if(l.kind==='point'){
          const r=Math.min(m*2.2,76),halo=ctx.createRadialGradient(x,y,0,x,y,r);
          halo.addColorStop(0,l.color+'4c');halo.addColorStop(1,l.color+'00');ellipse(x,y,r,r,halo,null);continue;
        }
        const axis=normalise([l.aimX-l.x,l.aimY-l.y,l.aimZ-l.z]),[fx,fz]=horizontalUnit(axis[0],axis[2]);
        const right=[fz,0,-fx],up=[-fx*axis[1],Math.hypot(axis[0],axis[2]),-fz*axis[1]];
        function footprint(halfAngle){
          const sn=Math.sin(halfAngle),co=Math.cos(halfAngle),bounds=[];
          let complete=true;
          for(let i=0;i<48;i++){
            const theta=i/48*Math.PI*2,localR=sn*Math.cos(theta),localU=sn*Math.sin(theta);
            const ray=axis.map((n,k)=>n*co+right[k]*localR+up[k]*localU);
            const t=ray[1]<-.0001?Math.max(0,(l.y-number(scene.groundY))/-ray[1]):Infinity;
            if(t>9)complete=false;
            const d=Math.min(9,t);bounds.push(xy(l.x+ray[0]*d,l.z+ray[2]*d));
          }
          return {bounds,complete};
        }
        if(axis[1]<Math.sin(l.angle*DEG)){
          const outer=footprint(l.angle*DEG),far=Math.max(2,...outer.bounds.map(p=>Math.hypot(p[0]-x,p[1]-y)));
          const spread=ctx.createRadialGradient(x,y,0,x,y,far);
          spread.addColorStop(0,l.color+(selected?'50':'32'));spread.addColorStop(1,l.color+(l.softness>.45?'04':'19'));
          polygon(outer.bounds,spread,selected&&outer.complete?l.color+'6d':null);
          if(l.softness>.02 && l.softness<.98 && axis[1]<Math.sin(l.angle*DEG*(1-l.softness))){
            const inner=footprint(l.angle*DEG*(1-l.softness));
            polygon(inner.bounds,l.color+'0c',selected&&inner.complete?l.color+'3f':null);
          }
        }
        if(selected)line([[x,y],[ex,ey]],l.color+'bb',1,[3,5]);
      }
      sequence.forEach(span=>{
        const {shot:s,index,start,end}=span,selected=options.selected===s.id,live=index===active.index;
        if(!live&&!selected)return;
        const points=[],path=scope.JJMotion?.planPath(s,'shots',s.id);
        if(path?.length){
          for(const p of path){
            if(p.x!=null&&p.z!=null)points.push(xy(p.x,p.z));
            else{
              const c=sampleCamera(scene,span,p.u*(span.frames-1)/span.frames);
              points.push(xy(p.x??c.x,p.z??c.z));
            }
          }
        }else for(let n=0;n<=32;n++){const c=sampleCamera(scene,span,n/32);points.push(xy(c.x,c.z));}
        const cam=sampleCamera(scene,span,bounded((time-start)/(end-start),0,1));
        const [x,y]=xy(cam.x,cam.z),[tx,ty]=xy(cam.aimX,cam.aimZ);
        const a=Math.atan2(ty-y,tx-x),halfFov=Math.atan(Math.tan(cam.fov*DEG/2)*cameraAspect);
        const depth=bounded(Math.hypot(tx-x,ty-y),m*1.3,m*6);
        const range=ctx.createRadialGradient(x,y,0,x,y,depth);range.addColorStop(0,'#b6eccc38');range.addColorStop(1,'#b6eccc09');
        const basis=axes(cam),v=Math.tan(cam.fov*DEG/2);
        if(basis.forward[1]<-.74){
          const corners=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([sx,sy])=>{
            const ray=basis.forward.map((n,k)=>n+basis.right[k]*v*cameraAspect*sx+basis.up[k]*v*sy);
            const distance=ray[1]<-.001?bounded(cam.y/-ray[1],0,9):9;
            return xy(cam.x+ray[0]*distance,cam.z+ray[2]*distance);
          });
          polygon(corners,range,'#a3d5bc83',1);
        }else{
          polygon([[x,y],[x+Math.cos(a-halfFov)*depth,y+Math.sin(a-halfFov)*depth],[x+Math.cos(a+halfFov)*depth,y+Math.sin(a+halfFov)*depth]],range,'#a3d5bc83',1);
        }
        if(points.some(p=>Math.hypot(p[0]-points[0][0],p[1]-points[0][1])>2))line(points,'#b9e7c4',1.5,[5,4]);
      });
      for(const o of props){
        const [x,y]=xy(number(o.x),number(o.z)), yaw=number(o.yaw)*DEG,rx=Math.max(2,number(o.w,1)*m/2),ry=Math.max(2,number(o.d,1)*m/2);
        const selected=options.selected===o.id;
        ctx.save();ctx.translate(x,y);ctx.rotate(yaw);
        const fill=ctx.createLinearGradient(-rx,-ry,rx,ry);fill.addColorStop(0,'#858c97');fill.addColorStop(1,'#5c6673');
        if(['pillar','cylinder','sphere'].includes(o.kind)){ellipse(0,0,rx,ry,fill,selected?'#9cc9ff':'#a8afa0',0,selected?2:1);ellipse(0,0,rx*.76,ry*.76,null,'#d1d2b638');}
        else{
          ctx.fillStyle=fill;ctx.fillRect(-rx,-ry,rx*2,ry*2);ctx.lineWidth=selected?2:1;ctx.strokeStyle=selected?'#9cc9ff':'#a9b1a1';ctx.strokeRect(-rx,-ry,rx*2,ry*2);
          if(['rail','train','platform'].includes(o.kind)){
            const halfWidth=Math.min(rx,ry),halfLength=Math.max(rx,ry);
            ctx.save();if(rx>ry)ctx.rotate(Math.PI/2);
            if(o.kind==='rail'){
              const sleepers=Math.min(30,Math.max(3,Math.floor(halfLength/5)));
              for(let j=0;j<sleepers;j++){const v=(j+.5)/sleepers*halfLength*2-halfLength;line([[-halfWidth*.93,v],[halfWidth*.93,v]],'#a1a698',1.5);}
              for(const k of [-1,1])line([[k*halfWidth*.69,-halfLength],[k*halfWidth*.69,halfLength]],'#d4d7ce',1.4);
            }else if(o.kind==='train'){
              ctx.fillStyle='#97a7a1';ctx.fillRect(-halfWidth*.75,-halfLength*.91,halfWidth*1.5,halfLength*1.82);
              for(const k of [-1,1]){ctx.fillStyle='#405456';ctx.fillRect(-halfWidth*.76,k*halfLength*.82-2,halfWidth*1.52,4);}
            }else for(const k of [-1,1])line([[k*halfWidth*.85,-halfLength],[k*halfWidth*.85,halfLength]],'#dfca86',1.3,[4,2]);
            ctx.restore();
          }else if(o.kind==='door'){line([[-rx*.72,-ry],[rx*.7,ry]],'#e1e5d2',1,[3,3]);}
          else if(o.kind==='bench'||o.kind==='table'){line([[-rx*.82,0],[rx*.82,0]],'#d0d3c277');}
          else{ctx.save();ctx.beginPath();ctx.rect(-rx,-ry,rx*2,ry*2);ctx.clip();for(let t=-rx-2*ry;t<rx;t+=9)line([[t,ry],[t+2*ry,-ry]],'#cad2bc33',.8);ctx.restore();}
        }
        ctx.restore();picks.push({rect:true,id:o.id,x,y,rx,ry,angle:yaw});
        label(x+4,y+Math.min(ry,22)+10,o.name,'#e4e9f0',selected,o.id);
      }
      actors.forEach((a,i)=>{
        const original=list(scene,'actors').find(o=>o.id===a.id);
        const endpoints=scope.JJFilmTimeline?.endpoints?.(scene,active.index,original);
        const start=endpoints?.start||original,end=endpoints?.end||{x:number(original.endX,original.x),z:number(original.endZ,original.z)};
        const [x,y]=xy(a.x,a.z),[sx,sy]=xy(start.x,start.z),[ex,ey]=xy(end.x,end.z);
        const selected=options.selected===a.id, angle=number(a.yaw)*DEG;
        const tint='#dce4ed', radius=bounded(m*(a.model==='child'?.17:.22),4.9,11);
        const scaleX=Math.max(.65,Math.min(9,a.foot.w/.56)),scaleZ=Math.max(.65,Math.min(9,a.foot.d/.38));
        if(!travelLine('actors',a.id,tint+'bb')&&Math.hypot(sx-ex,sy-ey)>4){
          line([[sx,sy],[ex,ey]],tint+'bb',1.5,[3,5]);ellipse(ex,ey,3.1,3.1,null,tint);
        }
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scaleX,scaleZ);
        if(scope.JJSets.isAnimal(a.model)){
          ellipse(0,0,radius*.62,radius*1.21,tint,'#24352f',0,1.1);
          ellipse(0,-radius*.87,radius*.54,radius*.52,'#edeedd','#53665d');
          for(const k of [-1,1])polygon([[radius*k*.13,-radius*1.05],[radius*k*.63,-radius*1.47],[radius*k*.49,-radius*.76]],tint);
          line([[0,radius*.94],[radius*.28,radius*1.4],[radius*.55,radius*1.39]],tint,1.5);
        }else{
          ellipse(0,1,radius*1.40,radius*.69,tint,'#24352f',0,1.1);
          ellipse(0,-radius*.17,radius*.67,radius*.78,'#efefe2','#55685e',0,1);
          polygon([[-radius*.22,-radius*.74],[0,-radius*1.08],[radius*.22,-radius*.74]],'#eeeecc');
        }
        ctx.restore();if(selected)ring(x,y,radius*1.63+2);
        picks.push({id:a.id,x,y,radius:Math.max(13,radius*1.75*Math.max(scaleX,scaleZ))});label(x+radius*1.4+4,y-7,a.name||String.fromCharCode(65+i),tint,selected,a.id);
      });
      for(const l of allLights){
        const [x,y]=xy(l.x,l.z),[ex,ey]=xy(l.aimX,l.aimZ);
        const chosen=options.selected===l.id,color=l.power>0?l.color:'#a6aca2';
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(ey-y,ex-x));
        if(l.kind==='point'){
          ellipse(0,0,4.4,4.4,color,'#333c31');for(let n=0;n<8;n++){const co=Math.cos(n*Math.PI/4),si=Math.sin(n*Math.PI/4);line([[5.8*co,5.8*si],[8.8*co,8.8*si]],color,1);}
        }else if(l.kind==='sun'){
          ellipse(-2,0,4,4,color,'#475541');for(const y0 of [-5,0,5])line([[3,y0],[10,y0]],color,1.4);
        }else if(l.kind==='area'||l.kind==='tube'){
          const half=bounded(l.emitWidth*m/2,7,27),depth=l.kind==='area'?4:2;
          polygon([[-depth,-half],[depth,-half],[depth,half],[-depth,half]],'#435046',color);
          line([[depth,-half],[depth,half]],color,2.5);line([[-depth-3,0],[-depth,0]],color,1.5);
        }else{
          polygon([[-6,-4],[1,-5],[4,-3.7],[4,3.7],[1,5],[-6,4]],'#34413d',color);
          polygon([[4,-4],[8,-6.8],[7.2,-2.2],[4,-2.2]],color);
          polygon([[4,4],[8,6.8],[7.2,2.2],[4,2.2]],color);
          line([[4,-3.2],[4,3.2]],color,2);line([[-4,5.3],[-4,7],[1,7]],color,1);
        }
        ctx.restore();if(chosen)ring(x,y,13);picks.push({id:l.id,x,y,radius:14});
        const entry=list(scene,'lights').find(v=>v.id===l.id);
        label(x+10,y+6,entry?.name,color,chosen,l.id);
      }
      sequence.forEach(span=>{
        const {shot:s,index:i}=span,activeShot=i===active.index,chosen=options.selected===s.id;
        const cam=sampleCamera(scene,span,activeShot?active.u:0);
        const [x,y]=xy(cam.x,cam.z),[tx,ty]=xy(cam.aimX,cam.aimZ);
        const color=activeShot?'#c3e9c7':'#8ca99d';
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(ty-y,tx-x));ctx.strokeStyle=color;ctx.lineWidth=1.25;
        polygon([[-5,-5.5],[2.5,-5.5],[4,-4],[4,4],[2.5,5.5],[-5,5.5],[-6,3.5],[-6,-3.5]],'#36473f',color);
        polygon([[4,-2.7],[7,-2.7],[8.2,-4.2],[9,-4.2],[9,4.2],[8.2,4.2],[7,2.7],[4,2.7]],color);
        polygon([[-3,-8],[2,-8],[2,-6],[-3,-6]],color);
        line([[-3,-4],[-1,-4]],'#f5f7e4',1.2);ctx.restore();
        if(chosen)ring(x,y,13);picks.push({id:s.id,x,y,radius:14});
        label(x+10,y-6,s.name||('机位 '+(i+1)),color,chosen,s.id);
      });
      // Place names near their own marker; keep the whole name in the object locator on narrow views.
      labels.sort((a,b)=>Number(b.selected)-Number(a.selected));
      // Reserve control handles and point symbols before positioning text. Large prop interiors remain available.
      for(const p of picks)if(!p.rect)occupied.push({x:p.x-8,y:p.y,w:16});
      for(const handle of options.editor?.handles||[]){
        const [x,y]=xy(handle.x,handle.z);
        occupied.push({x:bounded(x+(handle.dx||0),13,w-13)-12,y:bounded(y+(handle.dy||0),13,h-13),w:24});
      }
      const textHeight=18,fontSize=small?12:13;
      ctx.font='500 '+fontSize+'px system-ui, sans-serif';
      for(const k of labels){
        const anchor=picks.find(p=>p.id===k.id&&!p.tag);
        if(!anchor||anchor.x<0||anchor.x>w||anchor.y<0||anchor.y>h)continue;
        const maxWidth=Math.min(188,w*.54);
        let text=k.text;
        while(text.length>1&&ctx.measureText(text).width+12>maxWidth)text=text.slice(0,-2)+'…';
        const width=ctx.measureText(text).width+10;
        let box=null;
        // Alternate above and below, then try the opposite side before moving farther away.
        for(let row=0;row<=Math.ceil(h/textHeight)&&!box;row++){
          for(const delta of row?[row,-row]:[0]){
            const y=bounded(k.y+delta*(textHeight+2),textHeight/2+2,h-textHeight/2-2);
            for(const ox of [0,-width-20]){
              const x=bounded(k.x+ox,3,Math.max(3,w-width-3));
              if(!occupied.some(r=>x<r.x+r.w+3&&x+width+3>r.x&&Math.abs(y-r.y)<textHeight+1)){
                box={x,y,w:width};break;
              }
            }
            if(box)break;
          }
        }
        if(!box)continue;
        const {x,y}=box;occupied.push(box);
        const nearX=bounded(anchor.x,x,x+width);
        if(Math.hypot(anchor.x-nearX,anchor.y-y)>22)line([[anchor.x,anchor.y],[nearX,y]],'#c9d3e099',1);
        ctx.fillStyle=k.selected?'#bcdaff':'#1a222e';ctx.fillRect(x,y-textHeight/2,width,textHeight);
        ctx.fillStyle=k.selected?'#162b46':'#eef2f8';ctx.fillText(text,x+5,y+.2);
        picks.push({id:k.id,x:x+width/2,y,rect:true,tag:true,angle:0,rx:width/2,ry:textHeight/2});
      }
      const colors={aim:'#ffe299',focus:'#c7b7ff',turn:'#8ed9d6',start:'#f7df96',end:'#a5ecc9'};
      for(const handle of options.editor?.handles||[]){
        const [ax,ay]=xy(handle.x,handle.z),px=ax+(handle.dx||0),py=ay+(handle.dy||0),r=9;
        const x=bounded(px,r+4,w-r-4),y=bounded(py,r+4,h-r-4),outside=x!==px||y!==py;
        if(outside&&handle.key!=='aim'&&handle.key!=='focus')continue;
        const color=colors[handle.key]||'#dcf2a4';
        if(handle.from){line([xy(handle.from.x,handle.from.z),[ax,ay]],color+'ca',1.3,[5,4]);}
        if(x!==ax||y!==ay){line([[ax,ay],[x,y]],color,1.4);ellipse(ax,ay,2,2,color,null);}
        if(handle.key==='focus'||handle.key==='turn'){
          ellipse(x,y,r,r,'#223333',color,0,1.7);
          if(handle.key==='focus')ellipse(x,y,3.4,3.4,null,color,0,1.25);
          else line([[x-3,y+3],[x-4,y-1],[x-1,y-4],[x+3,y-3],[x+3,y-5]],color,1.5);
        }else if(handle.key==='aim'){
          polygon([[x,y-r-1],[x+r+1,y],[x,y+r+1],[x-r-1,y]],'#293b35',color,1.8);
          line([[x-4,y],[x+4,y]],color,1.25);line([[x,y-4],[x,y+4]],color,1.25);
        }else{
          ellipse(x,y,r,r,'#293b35',color,0,1.8);ctx.fillStyle=color;ctx.font='700 10px sans-serif';
          ctx.textAlign='center';ctx.fillText(handle.key==='start'?'A':'B',x,y+.3);ctx.textAlign='start';
        }
        if(outside){
          const d=Math.hypot(px-x,py-y)||1,nx=(px-x)/d,ny=(py-y)/d;
          polygon([[x+nx*13,y+ny*13],[x+nx*8-ny*3,y+ny*8+nx*3],[x+nx*8+ny*3,y+ny*8-nx*3]],color);
        }
        handles.push({key:handle.key,x,y,worldX:handle.x,worldZ:handle.z,dx:outside?0:handle.dx||0,dy:outside?0:handle.dy||0});
      }
      if(w>=174&&h>=105){
        const x=12,y=h-12;
        line([[x,y-3],[x,y],[x+m,y],[x+m,y-3]],'#dbe4d0',1.3);
        ctx.font='12px system-ui,sans-serif';ctx.fillStyle='#f2f4f8';ctx.fillText('1 m',x,y-10);
        ctx.textAlign='right';ctx.fillText('X →   Z ↑',w-12,14);ctx.textAlign='start';
      }
      ctx.restore();
    }
    return {draw,hit:(x,y)=>hitAll(x,y)[0]||null,hitAll,handleHit,handles:()=>handles.slice(),view,world,planPoint};
  }

  function bones(ctx,pins,c,selected,joint,w,h) {
    const basis=axes(c),projected={};
    for(const p of pins){
      if(p.id!==selected)continue;
      const mark=projectFrom(c,basis,p,w/h);if(mark.visible)projected[p.key]=[mark.x*w,mark.y*h];
    }
    const chains=[['lean','headPitch','headYaw'],['armL','headPitch','armR']];
    for(const side of ['L','R'])chains.push(['arm'+side,'elbow'+side,'hand'+side],['lean','hip'+side,'knee'+side,'ankle'+side]);
    const scale=bounded(h/470,.75,2.5);
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.lineJoin=ctx.lineCap='round';
    for(const [color,size] of [['#24392bcf',4.0],['#dcf785',1.7]]){
      ctx.strokeStyle=color;ctx.lineWidth=size*scale;
      for(const chain of chains){ctx.beginPath();let prior=false;
        for(const label of chain){const p=projected[label];if(p){if(prior)ctx.lineTo(...p);else ctx.moveTo(...p);}prior=!!p;}
        ctx.stroke();
      }
    }
    for(const [key,pos] of Object.entries(projected)){
      ctx.beginPath();ctx.arc(...pos,(key===joint?4.6:2.5)*scale,0,Math.PI*2);
      ctx.fillStyle=key===joint?'#ffb566':'#eefca6';ctx.fill();ctx.lineWidth=scale;ctx.strokeStyle='#304539';ctx.stroke();
    }
    ctx.restore();
  }
  const picturePickers=new WeakMap();
  function ray(camera,nx,ny,aspect){
    const basis=axes(camera),v=Math.tan(camera.fov*DEG/2);
    const dx=(2*nx-1)*aspect*v,dy=(1-2*ny)*v;
    const d=normalise(basis.forward.map((n,k)=>n+dx*basis.right[k]+dy*basis.up[k]));
    return {x:camera.x,y:camera.y,z:camera.z,dx:d[0],dy:d[1],dz:d[2]};
  }
  function groundHit(r,height){
    if(Math.abs(r.dy)<.00001)return null;
    const t=(height-r.y)/r.dy;
    return t>.04&&t<=120?{x:r.x+t*r.dx,y:height,z:r.z+t*r.dz,t}:null;
  }
  function pickSurface(T,geometry,items,camera,ground,nx,ny,aspect,ignored){
    const r=ray(camera,nx,ny,aspect),origin=new T.Vector3(r.x,r.y,-r.z);
    const end=new T.Vector3(r.x+r.dx,r.y+r.dy,-r.z-r.dz);
    const inv=new T.Matrix4(),src=new T.Vector3(),dir=new T.Vector3();
    const first=new T.Vector3(),ba=new T.Vector3(),ca=new T.Vector3(),p=new T.Vector3(),q=new T.Vector3(),offset=new T.Vector3();
    let winner='',best=120;
    const floor=groundHit(r,ground);
    if(floor&&Math.max(Math.abs(floor.x),Math.abs(floor.z))<=72)best=floor.t;
    for(const item of items){
      if(ignored?.has(item.id))continue;
      const geo=geometry[item.kind];if(!geo.boundingBox)geo.computeBoundingBox();
      inv.copy(item.matrix).invert();src.copy(origin).applyMatrix4(inv);dir.copy(end).applyMatrix4(inv).sub(src);
      const box=geo.boundingBox;let near=.04,far=best;
      for(const axis of ['x','y','z']){
        if(Math.abs(dir[axis])<1e-9){if(src[axis]<box.min[axis]||src[axis]>box.max[axis]){far=0;break;}continue;}
        let a=(box.min[axis]-src[axis])/dir[axis],b=(box.max[axis]-src[axis])/dir[axis];
        if(b<a)[a,b]=[b,a];near=Math.max(near,a);far=Math.min(far,b);
      }
      if(far<near-.00001)continue;
      const pos=geo.attributes.position,index=geo.index?.array,count=index?index.length:pos.count;
      for(let j=0;j<count;j+=3){
        first.fromBufferAttribute(pos,index?index[j]:j);ba.fromBufferAttribute(pos,index?index[j+1]:j+1).sub(first);
        ca.fromBufferAttribute(pos,index?index[j+2]:j+2).sub(first);p.crossVectors(dir,ca);
        const det=ba.dot(p);if(Math.abs(det)<1e-8)continue;
        offset.copy(src).sub(first);const u=offset.dot(p)/det;if(u<0||u>1)continue;
        q.crossVectors(offset,ba);const v=dir.dot(q)/det;if(v<0||v+u>1)continue;
        const t=ca.dot(q)/det;if(t<.04||t>=best)continue;best=t;winner=item.id;
      }
    }
    if(!winner&&(!floor||best!==floor.t))return null;
    return {id:winner,point:{x:r.x+best*r.dx,y:r.y+best*r.dy,z:r.z+best*r.dz}};
  }
  // One editor-only surface. The same mesh and pose as the eventual object
  // sit in a separate scene, so they cannot affect picking or camera passes.
  function placementPreview(canvas){
    const T=scope.MomoNativeModels?.three||scope.JJThree;
    const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
    renderer.setClearColor(0,0);
    const world=new T.Scene(),model=new T.Group();
    world.add(model,new T.HemisphereLight(0xffffff,0x849bb0,2));
    const light=new T.DirectionalLight(0xffffff,2.8);light.position.set(-2,5,4);world.add(light);
    const material=new T.MeshStandardMaterial({color:0xc5dffa,roughness:.85});
    world.overrideMaterial=material;
    const perspective=new T.PerspectiveCamera(53,1,.05,180);
    const orthographic=new T.OrthographicCamera(-1,1,1,-1,.01,250);
    let binding,geometry;
    function clear(){
      binding?.dispose();binding=null;model.clear();
      model.position.set(0,0,0);
    }
    function prepare(entry,scene,time){
      clear();
      const isActor=entry.kind==='actors',people=scene.actors.length,P=scope.JJPrevis;
      const item=isActor?P.actor(people,entry.type):P.prop(entry.type,0,0);
      Object.assign(item,{x:0,z:0,endX:0,endZ:0});
      if(entry.pose)item.pose=entry.pose;
      // Offset to the exact lowest posed point, using the normal placement rule.
      item.y=(item.y||0)-lowestPoint(scene,entry.kind,item,time);
      const pose=isActor?actorAt(scene,item,time):propAt(scene,item,time);
      if(scope.MomoNativeModels?.catalogReady()){
        binding=scope.MomoNativeModels.bind(model);
        binding.sync([pose],time);
      }else{
        geometry??=createGeometry(T);
        const parts=new Parts(T);
        if(!isActor)propParts(parts,pose);
        else if(!scope.JJStageModels.drawAnimal(parts,pose,time,people)){
          (pose.model==='cat'||pose.model==='dog'?quadruped:mannequin)(parts,pose,time,people);
        }
        for(const part of parts.items){
          const mesh=new T.Mesh(geometry[part.kind],material);
          mesh.matrixAutoUpdate=false;mesh.matrix.copy(part.matrix);model.add(mesh);
        }
      }
    }
    return {prepare,clear,draw(point,eye,top,width,height){
      const ratio=width/height,scale=Math.min(scope.devicePixelRatio||1,1.5,1600/width,1000/height);
      const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
      if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false);
      model.position.set(point.x,point.y,-point.z);
      let camera;
      if(top){
        camera=orthographic;
        camera.left=-top.height*ratio/2;camera.right=-camera.left;
        camera.top=top.height/2;camera.bottom=-camera.top;
        camera.position.set(top.x,point.y+100,-top.z);camera.up.set(0,0,-1);
        camera.lookAt(top.x,point.y,-top.z);
      }else{
        camera=perspective;camera.aspect=ratio;camera.fov=eye.fov;
        camera.position.set(eye.x,eye.y,-eye.z);
        const {up}=axes(eye);camera.up.set(up[0],up[1],-up[2]);
        camera.lookAt(eye.aimX,eye.aimY,-eye.aimZ);
      }
      camera.updateProjectionMatrix();renderer.render(world,camera);
    },dispose(){clear();if(geometry)Object.values(geometry).forEach(g=>g.dispose());material.dispose();renderer.dispose();renderer.forceContextLoss();}};
  }

  function create(canvas) {
    if(!canvas || typeof canvas.getContext!=='function')throw new Error('缺少白模画布。');
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw new Error('浏览器未能创建预演画布。');
    const plan=planRenderer(canvas);
    let T,geometry,gpu,fallback,parts,initialized=false,disposed=false,lastMode='plan';
    let picture;
    picturePickers.set(canvas,(nx,ny,camera,ignored)=>{
      if(!picture)return null;
      const eye=camera||picture.camera,aspect=canvas.width/canvas.height;
      const regular=pickSurface(T,geometry,parts.items,eye,picture.ground,nx,ny,aspect,ignored);
      const native=gpu?.hit(ray(eye,nx,ny,aspect),ignored);
      const distance=hit=>Math.hypot(hit.point.x-eye.x,hit.point.y-eye.y,hit.point.z-eye.z);
      return native&&(!regular||distance(native)<distance(regular))?native:regular;
    });
    function prepare() {
      if(initialized)return;
      T=scope.MomoNativeModels?.three || scope.JJThree;
      if(!T)throw new Error('本地 3D 绘图库尚未载入。');
      geometry=createGeometry(T);parts=new Parts(T);
      try{gpu=graphics(T,geometry);}catch{gpu=null;}
      initialized=true;
    }
    return {
      draw(scene,seconds=0,options={}) {
        if(disposed)return;
        scene=scene&&typeof scene==='object'?scene:{};
        const time=bounded(number(seconds),0,length(scene)),w=canvas.width,h=canvas.height;
        if(w<=0||h<=0)return;
        if(scope.JJShotLighting){
          const lightingTime=options.view==='camera'&&!options.stageEye?scope.MomoStageTimeline.cameraTime(scene,time):time;
          scene=scope.JJShotLighting.view(scene,shotAt(scene,lightingTime).shot);
        }
        if(options.view==='plan'){lastMode='plan';plan.draw(ctx,scene,time,options);return;}
        prepare();parts.items.length=0;parts.pins.length=0;
        const props=list(scene,'props').map(o=>propAt(scene,o,time)).filter(o=>o.visible);
        const actors=list(scene,'actors').map(a=>actorAt(scene,a,time)).filter(a=>a.visible);
        const catalog=scope.MomoNativeModels?.catalogReady?.();
        const nativeObjects=[...actors,...props].filter(o=>catalog||o.nativeEntity);
        for(const o of props){if(!catalog&&!o.nativeEntity){parts.owner=o.id;propParts(parts,o);}}
        actors.forEach((a,i)=>{if(catalog||a.nativeEntity)return;parts.owner=a.id;if(!scope.JJStageModels.drawAnimal(parts,a,time,i))(a.model==='cat'||a.model==='dog'?quadruped:mannequin)(parts,a,time,i);});
        const transforms=new Map();
        for(const o of [...props,...actors]){
          if(!catalog&&!o.nativeEntity){
            const matrix=stageMatrix(T,o);
            if(matrix)transforms.set(o.id,matrix);
          }
        }
        if(transforms.size){
          for(const item of parts.items){
            const transform=transforms.get(item.id);
            if(transform)item.matrix.premultiply(transform);
          }
          const point=new T.Vector3();
          for(const pin of parts.pins){
            const transform=transforms.get(pin.id);
            if(transform){
              point.set(pin.x,pin.y,-pin.z).applyMatrix4(transform);
              pin.x=point.x;pin.y=point.y;pin.z=-point.z;
            }
          }
        }
        // Object colours identify items on the plan. The beauty, monitor and export passes
        // share one neutral maquette; the ID pass still supplies its own exact colours.
        for(const part of parts.items)part.color='#e9e9e9';
        const c=options.stageEye||cameraAt(scene,scope.MomoStageTimeline.cameraTime(scene,time)),allLights=lights(scene,time);
        const defs=(options.soloLight?allLights.filter(l=>l.id===options.soloLight):allLights).flatMap(emitterSamples);
        const animated=actors.some(a=>a.pose==='gesture'||a.pose==='walk'||(!scope.JJFilmTimeline&&a.pose==='stand'&&(number(a.endX,a.x)!==a.x||number(a.endZ,a.z)!==a.z)));
        picture={camera:c,ground:number(scene.groundY)};
        const ground=picture.ground,ambient=bounded(number(scene.ambient,.35),0,1);
        // Catalogue instances report changed poses, transforms, additions and removals during sync.
        // Sun shadow cameras follow the look-at point even when the light itself stays still.
        const sunTarget=defs.some(l=>l.kind==='sun')?[c.aimX,c.aimY,c.aimZ]:null;
        const key=JSON.stringify(catalog?[defs,ground,sunTarget]:[actors,props,defs,ground,sunTarget,animated?time:0]);
        if(gpu&&gpu.draw(ctx,scene,parts.items,c,defs,w,h,key,nativeObjects,time,options.pass,options.stageEye))lastMode='webgl';
        else{
          if(nativeObjects.length||options.pass)throw Error('三维模型及深度、分区参考图需要可用的 WebGL 图形加速');
          if(!fallback)fallback=software(T,geometry);
          fallback(ctx,parts.items,c,defs,w,h,ambient,ground);lastMode='software';
        }
        if(!options.stageEye&&!options.pass)scope.JJStageFX?.paint(ctx,scene,time);
        if(options.bones&&options.selected)bones(ctx,[...parts.pins,...(gpu?.pins(options.selected)??[])],c,options.selected,options.joint,w,h);
      },
      hit:plan.hit,hitAll:plan.hitAll,handleHit:plan.handleHit,handles:plan.handles,view:plan.view,
      world:plan.world,planPoint:plan.planPoint,
      get mode(){return lastMode;},
      dispose(){if(disposed)return;disposed=true;picturePickers.delete(canvas);gpu?.dispose();if(geometry)Object.values(geometry).forEach(g=>g.dispose());}
    };
  }
  scope.JJPrevisRender=Object.freeze({create,placementPreview,lowestPoint,actorAt,propAt,shotAt,cameraAt,project,projectCamera:(camera,p,aspect)=>projectFrom(camera,axes(camera),p,aspect),aimPoint,focusAt,subjectPoint,lights,ray,groundHit,pickPicture:(canvas,nx,ny,camera,ignored)=>picturePickers.get(canvas)?.(nx,ny,camera,ignored)||null});
})(globalThis);
