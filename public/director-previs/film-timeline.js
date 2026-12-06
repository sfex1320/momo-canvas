/* 白模场记。每个镜头占用半开的一段 24 fps 时间线，位置统一按世界米数保存。 */
(function (scope) {
  'use strict';
  const FPS = 24;
  const maxShots = 64;
  const maxShotSeconds = 60, maxSeconds = 600;
  const rigKeys = ['headYaw','headPitch','armL','armR','elbowL','elbowR','kneeL','kneeR','lean','hipBend'];
  const modelHeights=scope.JJSets.heights;
  const has = (o,k) => o != null && Object.hasOwn(o,k);
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  const copy = o => JSON.parse(JSON.stringify(o));
  const nextId = () => 'shot-'+(globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const near = (a,b) => Math.abs(a-b) < 1e-9;
  const mix = (a,b,u) => a+(b-a)*u;

  function spans(scene) {
    let elapsed=0, previous=0;
    return scene.shots.map((shot,index) => {
      elapsed+=finite(shot.duration) ? Math.max(0,shot.duration) : 0;
      const endFrame=Math.max(previous+1,Math.round(elapsed*FPS));
      const span={shot,index,start:previous/FPS,end:endFrame/FPS,startFrame:previous,endFrame,frames:endFrame-previous};
      scope.JJMotion?.noteFrames(shot,span.frames);
      previous=endFrame;
      return span;
    });
  }
  function indexOf(scene, selector) {
    if(Number.isInteger(selector))return selector>=0&&selector<scene.shots.length?selector:-1;
    const id=typeof selector==='string'?selector:selector?.id;
    return scene.shots.findIndex(s=>s.id===id);
  }
  const bounds = (scene,selector) => spans(scene)[indexOf(scene,selector)] || null;
  function duration(scene) {
    const sequence=spans(scene);
    return sequence.length ? sequence[sequence.length-1].end : 0;
  }
  function at(sequence,seconds) {
    if(!sequence.length)return null;
    const last=sequence[sequence.length-1], time=clamp(finite(seconds)?seconds:0,0,last.end);
    const frame=Math.min(last.endFrame-1,Math.floor(time*FPS+1e-9));
    const s=sequence.find(span=>frame<span.endFrame);
    const local=clamp(time-s.start,0,s.end-s.start);
    return {...s,frame,local,u:local/(s.end-s.start)};
  }
  const shotAt = (scene,seconds) => at(spans(scene),seconds);

  function entity(scene,obj) {
    const id=typeof obj==='string'?obj:obj?.id;
    const actor=scene.actors.find(a=>a.id===id);
    if(actor)return {obj:actor,group:'cast'};
    const prop=scene.props.find(p=>p.id===id);
    return prop ? {obj:prop,group:'props'} : null;
  }
  function resolveEnds(sequence,index,obj,group) {
    const total=sequence[sequence.length-1].end;
    const fixed={...obj, yaw:finite(obj.yaw)?obj.yaw:0, visible:obj.visible !== false};
    if(group==='cast'){
      fixed.model=obj.model||'adult';
      fixed.rig={};
      for(const k of rigKeys)fixed.rig[k]=finite(obj.rig?.[k])?obj.rig[k]:0;
    }
    const held={};
    for(let i=0;i<=index;i++){
      const span=sequence[i], override=span.shot.block?.[group]?.[obj.id];
      const first={}, last={};
      for(const axis of ['x','z']){
        const end=axis==='x'?'endX':'endZ';
        const base=finite(obj[axis])?obj[axis]:0, delta=finite(obj[end])?obj[end]-base:0;
        const explicitStart=finite(override?.[axis]), explicitEnd=finite(override?.[end]);
        first[axis]=explicitStart?override[axis]:held[axis] ?? base+delta*span.start/total;
        if(explicitStart||explicitEnd)held[axis]=explicitEnd?override[end]:first[axis];
        last[axis]=held[axis] ?? base+delta*span.end/total;
      }
      if(finite(override?.y))fixed.y=override.y;
      if(typeof override?.visible==='boolean')fixed.visible=override.visible;
      first.yaw=finite(override?.yaw)?override.yaw:fixed.yaw;
      last.yaw=finite(override?.endYaw)?override.endYaw:first.yaw;
      if(group==='cast'){
        if(override?.pose)fixed.pose=override.pose;
        first.rig={...fixed.rig};last.rig={...fixed.rig};
        for(const k of rigKeys){
          if(finite(override?.rig?.[k]))first.rig[k]=override.rig[k];
          last.rig[k]=finite(override?.endRig?.[k])?override.endRig[k]:first.rig[k];
        }
        fixed.rig=last.rig;
      }
      fixed.yaw=last.yaw;
      if(i===index){
        const coordinates={endX:last.x,endZ:last.z};
        // Per-shot shape corrections belong to this shot only.
        for(const key of ['stageTiltX','stageTiltZ','stageScale']){
          if(override?.[key]!==undefined)fixed[key]=override[key];
        }
        return {start:{...fixed,...first,...coordinates},end:{...fixed,...last,...coordinates}};
      }
    }
  }
  function applyMotion(state,patch){
    const {scaleX,scaleY,scaleZ,...rest}=patch;
    if(state.rig&&scope.JJMotion?.jointChannels?.some(k=>k in rest)){
      state.pose='stand';state.crouch=0;
      if(state.nativeEntity?.pose)state.nativeEntity={...state.nativeEntity,pose:{}};
    }
    for(const [field,value] of Object.entries(rest)){
      if(state.rig&&scope.JJMotion?.jointChannels?.includes(field))state.rig[field]=value;
      else state[field]=value;
    }
    if([scaleX,scaleY,scaleZ].some(finite)){
      const base=state.stageScale||[1,1,1];
      state.stageScale=[scaleX??base[0],scaleY??base[1],scaleZ??base[2]];
    }
  }
  function endpoints(scene,selector,obj) {
    const index=indexOf(scene,selector), e=entity(scene,obj);
    if(index<0||!e)return null;
    const limits=resolveEnds(spans(scene),index,e.obj,e.group);
    const start=copy(limits.start),end=copy(limits.end),shot=scene.shots[index];
    const M=scope.JJMotion,kind=e.group==='cast'?'actors':'props';
    if(M?.track(shot,kind,e.obj.id).length){
      const a=M.sample(shot,kind,e.obj.id,0),b=M.sample(shot,kind,e.obj.id,1);
      applyMotion(start,a);applyMotion(end,b);
      if(finite(b.x))start.endX=end.endX=b.x;
      if(finite(b.z))start.endZ=end.endZ=b.z;
    }
    return {start,end};
  }
  function sample(scene,obj,seconds,group) {
    const seq=spans(scene), s=at(seq,seconds);
    if(!s)return {...obj,visible:obj.visible!==false};
    const {start,end}=resolveEnds(seq,s.index,obj,group);
    const state={...start,x:mix(start.x,end.x,s.u),z:mix(start.z,end.z,s.u),yaw:mix(start.yaw,end.yaw,s.u)};
    if(group==='cast')for(const k of rigKeys)state.rig[k]=mix(start.rig[k],end.rig[k],s.u);
    const M=scope.JJMotion,kind=group==='cast'?'actors':'props';
    if(M?.has(s.shot,kind,obj.id))applyMotion(state,M.sample(s.shot,kind,obj.id,M.atSpan(s,seconds)));
    return state;
  }
  function performed(scene,obj,seconds,group){
    const state=sample(scene,obj,seconds,group);
    if(!scene.shots.some(s=>s.interactions?.length))return state;
    return scope.JJStagePairs.applyPose(scene,shotAt(scene,seconds),state,other=>sample(scene,other,seconds,other.kind?'props':'cast'));
  }
  const actorState=(scene,obj,seconds)=>performed(scene,obj,seconds,'cast');
  const propState=(scene,obj,seconds)=>performed(scene,obj,seconds,'props');

  function setFrames(scene,counts) {
    scene.shots.forEach((s,i)=>{s.duration=counts[i]/FPS;});
    scene.duration=counts.reduce((a,b)=>a+b,0)/FPS;
  }
  function resize(scene,seconds) {
    if(!finite(seconds)||seconds<=0||!scene.shots.length)return false;
    const seq=spans(scene),target=Math.round(seconds*FPS),cap=maxShotSeconds*FPS;
    if(!Number.isSafeInteger(target)||target<seq.length||target>Math.min(seq.length*cap,maxSeconds*FPS))return false;
    // Redistribute a saturated shot's unused share across the remaining shots.
    let lo=0,hi=target;
    for(let i=0;i<48;i++){
      const scale=(lo+hi)/2;
      const estimate=seq.reduce((n,s)=>n+clamp(scale*s.frames,1,cap),0);
      if(estimate<target)lo=scale;else hi=scale;
    }
    const shares=seq.map(s=>clamp((lo+hi)/2*s.frames,1,cap));
    const counts=shares.map(v=>Math.floor(v+1e-8));
    const priority=shares.map((v,i)=>({i,remainder:v-counts[i]})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
    const missing=target-counts.reduce((a,b)=>a+b,0);
    for(let i=0;i<missing;i++)counts[priority[i].i]++;
    setFrames(scene,counts);return true;
  }
  function moveCut(scene,selector,seconds) {
    if(!finite(seconds))return false;
    const i=indexOf(scene,selector), seq=spans(scene), b=seq[i+1];
    if(i<0||!b)return false;
    const a=seq[i],cut=Math.round(seconds*FPS), left=cut-a.startFrame,right=b.endFrame-cut;
    if(left<1||right<1||Math.max(left,right)>maxShotSeconds*FPS)return false;
    const counts=seq.map(s=>s.frames);
    counts[i]=cut-a.startFrame;counts[i+1]=b.endFrame-cut;
    setFrames(scene,counts);return true;
  }
  function patchFor(shot,group,id) {
    shot.block ||= {};
    shot.block[group] ||= {};
    if(!has(shot.block[group],id))Object.defineProperty(shot.block[group],id,
      {value:{},enumerable:true,writable:true,configurable:true});
    return shot.block[group][id];
  }
  function shotBindings(scene,shot) {
    return (scene.bindings?.rows||[]).filter(row=>row.owner===shot.id||row.shotId===shot.id);
  }
  function extendBindings(scene,rows,oldId,newId,split) {
    for(const row of rows){
      if(split&&row.role==='frameFirst')continue;
      const item=split&&row.role==='frameLast'?row:{...row,id:scope.JJPrevis.uid('binding')};
      if(item.owner===oldId)item.owner=newId;
      if(item.shotId===oldId)item.shotId=newId;
      if(item!==row)scene.bindings.rows.push(item);
    }
  }
  function effectSection(f,start,end) {
    const a=Math.max(start,f.from),b=Math.min(end,f.to);
    if(b<=a)return null;
    const phase=n=>mix(f.phaseFrom??0,f.phaseTo??1,(n-f.from)/(f.to-f.from));
    return {...f,from:(a-start)/(end-start),to:(b-start)/(end-start),
      phaseFrom:clamp(phase(a),0,1),phaseTo:clamp(phase(b),0,1)};
  }
  function split(scene,seconds) {
    if(!finite(seconds)||scene.shots.length>=maxShots)return null;
    const seq=spans(scene), frame=Math.round(seconds*FPS), t=frame/FPS, b=at(seq,t);
    if(!b||frame<=b.startFrame||frame>=b.endFrame)return null;
    const left=b.shot, right=copy(left), ratio=(frame-b.startFrame)/b.frames;
    const rows=shotBindings(scene,left);
    const extras=rows.filter(r=>r.role!=='frameFirst'&&r.role!=='frameLast');
    if((scene.bindings?.rows.length||0)+extras.length>256)return null;
    const M=scope.JJMotion,portions=left.motion&&M?.split(left,b.frames,frame-b.startFrame);
    if(left.motion&&!portions)return null;
    const camera=scope.JJPrevisRender?.cameraAt?.(scene,t);
    const baseCamera=M?.has(left,'shots',left.id)?scope.JJPrevisRender?.cameraAt?.(scene,t,true):camera;
    const anchor=entity(scene,left.target);
    const tracking=anchor?sample(scene,anchor.obj,t,anchor.group):null;
    // Tracking pans and dollies use the subject for two things: their initial travel
    // basis and a separate live aim translation. Keep those spaces distinct at a cut.
    let carry=null;
    if(left.motion&&tracking&&left.aimTrack&&!['follow','orbitL','orbitR'].includes(left.move)){
      const opening=sample(scene,anchor.obj,b.start,anchor.group),prior=left.trackingCarry;
      const match=prior?.id===left.target&&prior.move===left.move;
      carry={id:left.target,move:left.move,x:tracking.x-opening.x+(match?prior.x:0),z:tracking.z-opening.z+(match?prior.z:0)};
    }
    right.id=nextId();right.name=left.name+' · 后段';
    delete right.block;
    if(left.interactions){
      const source=left.interactions;
      for(const [shot,lo,hi] of [[left,0,ratio],[right,ratio,1]]){
        const rows=scope.JJStagePairs.section(source,lo,hi);
        if(rows.length)shot.interactions=rows;else delete shot.interactions;
      }
    }
    for(const key of ['place','expression','effect'])if(left.block?.[key]){
      right.block??={};right.block[key]=left.block[key];
    }
    if(left.block?.vfx){
      const f=left.block.vfx,head=effectSection(f,0,ratio),tail=effectSection(f,ratio,1);
      if(head)left.block.vfx=head;else delete left.block.vfx;
      if(tail){right.block??={};right.block.vfx=tail;}
    }
    extendBindings(scene,rows,left.id,right.id,true);
    for(const [group,objects] of [['cast',scene.actors],['props',scene.props]]){
      for(const obj of objects){
        const src=left.block?.[group]?.[obj.id];
        if(!src)continue;
        if(group==='cast'&&src.performance)patchFor(right,group,obj.id).performance=src.performance;
        const ends=resolveEnds(seq,b.index,obj,group);
        for(const [axis,end] of [['x','endX'],['z','endZ'],['yaw','endYaw']]){
          if(axis==='yaw'&&!finite(src.endYaw))continue;
          if(!finite(src[axis])&&!finite(src[end]))continue;
          const final=ends.end[axis], middle=mix(ends.start[axis],final,ratio);
          src[end]=middle;
          patchFor(right,group,obj.id)[end]=final;
        }
        if(group==='cast'&&src.endRig)for(const k of rigKeys){
          if(!finite(src.endRig[k]))continue;
          const p=patchFor(right,group,obj.id);p.endRig||={};
          p.endRig[k]=ends.end.rig[k];src.endRig[k]=mix(ends.start.rig[k],ends.end.rig[k],ratio);
        }
      }
    }
    if(camera){
      for(const key of ['x','y','z','aimX','aimY','aimZ','fov'])if(finite(baseCamera[key]))right[key]=baseCamera[key];
      if(tracking){
        right.aimOffsetX=baseCamera.aimX-tracking.x-(carry?.x||0);
        right.aimOffsetZ=baseCamera.aimZ-tracking.z-(carry?.z||0);
        if(carry)right.trackingCarry=carry;
      }
      if((left.focusEndTarget||finite(left.focusEndDistance))&&['target','manual'].includes(left.focusMode)&&finite(camera.focusDistance)){
        delete left.focusEndTarget;
        left.focusEndDistance=camera.focusDistance;
        right.focusMode='manual';right.focusDistance=camera.focusDistance;delete right.focusPoint;
      }
    }
    if(portions){left.motion=portions.left;right.motion=portions.right;}
    const travel=left.travel;left.travel=travel*ratio;right.travel=travel*(1-ratio);
    const counts=seq.map(s=>s.frames);
    counts.splice(b.index,1,frame-b.startFrame,b.endFrame-frame);
    scene.shots.splice(b.index+1,0,right);setFrames(scene,counts);
    return right;
  }

  // Adding time must not stretch an already directed legacy full-length walking path.
  function pinGlobalPaths(scene,seq) {
    for(const [group,objects] of [['cast',scene.actors],['props',scene.props]])for(const obj of objects){
      const fields=['x','z'].filter(axis=>{
        const end=axis==='x'?'endX':'endZ';
        return finite(obj[end])&&!near(obj[axis],obj[end]);
      });
      if(!fields.length)continue;
      const snapshots=seq.map(s=>resolveEnds(seq,s.index,obj,group));
      for(const axis of fields){
        const end=axis==='x'?'endX':'endZ';
        for(const s of seq){
          const block=s.shot.block?.[group]?.[obj.id];
          if(finite(block?.[axis])||finite(block?.[end]))break;
          const p=patchFor(s.shot,group,obj.id), ends=snapshots[s.index];
          p[axis]=ends.start[axis];p[end]=ends.end[axis];
        }
      }
    }
  }
  function insert(scene,selector,duplicate) {
    if(scene.shots.length>=maxShots)return null;
    const i=indexOf(scene,selector??scene.shots.length-1);
    if(i<0)return null;
    const seq=spans(scene), old=seq[i].shot;
    const rows=duplicate?shotBindings(scene,old):[];
    if((scene.bindings?.rows.length||0)+rows.length>256)return null;
    const addedFrames=duplicate?seq[i].frames:3*FPS;
    if(addedFrames>maxShotSeconds*FPS||seq[seq.length-1].endFrame+addedFrames>maxSeconds*FPS)return null;
    const lastTime=old.motion?(seq[i].endFrame-1)/FPS:seq[i].end-1e-6;
    const camera=scope.JJPrevisRender?.cameraAt?.(scene,lastTime);
    pinGlobalPaths(scene,seq);
    const added=copy(old);added.id=nextId();
    if(duplicate){
      added.name=old.name+' · 副本';
      extendBindings(scene,rows,old.id,added.id,false);
      for(const [group,objects] of [['cast',scene.actors],['props',scene.props]])for(const obj of objects){
        const e=resolveEnds(seq,i,obj,group);
        for(const [axis,end] of [['x','endX'],['z','endZ'],['yaw','endYaw']])if(!near(e.start[axis],e.end[axis])){
          const p=patchFor(added,group,obj.id);p[axis]=e.start[axis];p[end]=e.end[axis];
        }
        if(group==='cast')for(const k of rigKeys)if(!near(e.start.rig[k],e.end.rig[k])){
          const p=patchFor(added,group,obj.id);p.rig||={};p.endRig||={};p.rig[k]=e.start.rig[k];p.endRig[k]=e.end.rig[k];
        }
      }
    }else{
      added.name='镜头 '+(i+2);delete added.block;delete added.interactions;delete added.motion;delete added.trackingCarry;
      // A new shot starts where the keyed objects finished; a duplicate replays the path.
      const M=scope.JJMotion;
      if(old.motion&&M)for(const kind of ['actors','props','lights'])for(const obj of scene[kind]){
        if(M.track(old,kind,obj.id).length)M.set(added,kind,obj.id,0,M.sample(old,kind,obj.id,1));
      }
      if(old.block?.place)added.block={place:old.block.place};
      if(camera){
        const fields=['x','y','z','aimX','aimY','aimZ','fov','roll'];
        const extreme=old.motion&&fields.some(k=>Math.abs(camera[k])>360);
        if(!extreme)for(const k of fields)added[k]=camera[k];
        if(old.motion&&M){
          const hold=extreme?M.pose(scene,'shots',old.id,lastTime):{};
          if(camera.fov<9||camera.fov>135)hold.fov=camera.fov;
          if(Math.abs(camera.roll)>180)hold.roll=camera.roll;
          if(finite(camera.heading)&&Math.hypot(camera.aimX-camera.x,camera.aimZ-camera.z)<1e-7)hold.yaw=camera.heading;
          if(Object.keys(hold).length)M.set(added,'shots',added.id,0,hold);
        }
        if((old.focusEndTarget||finite(old.focusEndDistance))&&['target','manual'].includes(old.focusMode)){
          added.focusMode='manual';added.focusDistance=camera.focusDistance;delete added.focusPoint;delete added.focusEndTarget;delete added.focusEndDistance;
        }
      }
      Object.assign(added,{move:'locked',travel:0,target:'',aimOffsetX:0,aimOffsetZ:0});
    }
    const counts=seq.map(s=>s.frames);counts.splice(i+1,0,addedFrames);
    scene.shots.splice(i+1,0,added);setFrames(scene,counts);
    return added;
  }

  function station() {
    const P=scope.JJPrevis, child={...P.actor(0,'child'),name:'孩子',x:-1.1,z:.75,endX:-1.1,endZ:.75,yaw:68,pose:'stand'};
    const dog={...P.actor(1,'dog'),name:'小狗',x:-2.08,z:.27,endX:-2.08,endZ:.27,yaw:70,pose:'stand'};
    child.rig.headYaw=-36;dog.rig.headPitch=12;dog.rig.headYaw=-16;
    const piece=(kind,name,x,z,w,h,d,role)=>({...P.prop(kind,x,z),name,w,h,d,role});
    const platform=piece('platform','候车站台',-1.65,.4,3.7,.42,12,'候车区域，靠轨道一侧是站台边缘');
    const rail=piece('rail','双轨',2.15,2.3,1.44,.14,22,'两条钢轨沿场地纵深延伸');
    const train=piece('train','进站列车',2.15,11.3,2.03,2.53,6.0,'车头沿轨道从远处驶向站台');
    platform.y=0;rail.y=-.38;train.y=-.28;
    const bench=piece('bench','站台长椅',-2.90,4.45,.8,.48,1.65,'站台内侧的等候坐席');
    const a={...P.shot(0),name:'站台等候',duration:4,x:-3.55,y:2.1,z:-4.05,aimX:0,aimY:.8,aimZ:2.0,fov:40,
      move:'locked',travel:0,focusMode:'deep',block:{place:'站台候车区',action:'孩子和小狗站在站台内侧，目光朝向远处的双轨。',sound:'远处传来轮轨低鸣。',
        props:{[train.id]:{visible:false}}}};
    const b={...P.shot(1),name:'列车进站',duration:6,x:-2.15,y:1.45,z:-3.8,aimX:2.15,aimY:1.15,aimZ:3.85,fov:42,
      move:'locked',travel:0,focusMode:'target',focusTarget:train.id,aperture:4,block:{place:'同一站台，沿双轨望向来车',
        action:'列车沿钢轨从纵深驶近，在候车区旁停稳。孩子和小狗留在站台内侧。',sound:'轮轨声由远及近，制动声渐弱。',
        props:{[train.id]:{x:2.15,z:11.3,endX:2.15,endZ:2.25,yaw:0,visible:true}}}};
    const c={...P.shot(2),name:'孩子和小狗的反应',duration:5,x:-.34,y:.87,z:-1.68,aimX:-1.60,aimY:.72,aimZ:.40,fov:39,
      move:'locked',travel:0,focusMode:'target',focusTarget:child.id,aperture:4,block:{place:'站台内侧，列车已停稳',
        action:'孩子转头看向列车近侧的车头，小狗抬头，视线跟到同一处。',line:'孩子：“到了。”',sound:'身后传来开门提示音。',
        cast:{[child.id]:{pose:'listen',rig:{headYaw:-36},endRig:{headYaw:48}},
          [dog.id]:{pose:'listen',rig:{headPitch:12,headYaw:-16},endRig:{headPitch:-23,headYaw:32}}}}};
    return {v:1,title:'站台 · 列车进站',intent:'从等车人的视线看列车驶近，再切回孩子和小狗的反应。',aspect:'16:9',duration:15,groundY:-.38,
      actors:[child,dog],props:[platform,rail,train,bench],lights:[{...P.light('key'),x:-3.4,y:4.8,z:-2.5,aimX:0,aimY:1.05,aimZ:1,power:2.1,color:'#ffe6be',angle:80,softness:.55},
        {...P.light('fill'),x:2.4,y:3,z:1.65,power:.7,color:'#d5e8ff',angle:105,softness:.8}],ambient:.32,
      shots:[a,b,c],dialogue:'',sound:'无配乐',effect:'',continuity:''};
  }
  scope.JJFilmTimeline=Object.freeze({FPS,maxShots,maxShotSeconds,maxSeconds,rigKeys,modelHeights,spans,bounds,duration,shotAt,endpoints,actorState,propState,
    resize,moveCut,split,duplicateShot:(scene,s)=>insert(scene,s,true),addShot:(scene,s)=>insert(scene,s,false),station});
})(globalThis);
