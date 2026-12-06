(() => {
  'use strict';
  const T=window.JJFilmTimeline, P=window.JJPrevis;
  const models=window.JJSets.actorsNames;
  const joints={headYaw:['头部转向',-75,75],headPitch:['抬头 / 低头',-45,45],lean:['躯干前倾',-40,40],hipBend:['屈髋下蹲',0,90],
    armL:['左肩 / 左前腿',-85,95],armR:['右肩 / 右前腿',-85,95],elbowL:['左肘',-75,95],elbowR:['右肘',-75,95],kneeL:['左膝 / 左后腿',-75,95],kneeR:['右膝 / 右后腿',-75,95]};
  const targets=scene=>Object.fromEntries([...scene.actors,...scene.props].map(o=>[o.id,o.name]));
  const toFrame=t=>Math.round(t*24);
  function stamp(t){
    const f=toFrame(t),s=Math.floor(f/24),frames=f%24;
    return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+':'+String(frames).padStart(2,'0');
  }
  function viewObject(scene,kind,obj,time,local){
    if(!local||!['actors','props'].includes(kind))return obj;
    const shot=T.shotAt(scene,time).shot;
    const {start,end}=T.endpoints(scene,shot,obj);
    return {...obj,...start,endX:end.x,endZ:end.z,endYaw:end.yaw,endRig:end.rig,visible:start.visible!==false};
  }
  function stageRecord(shot,kind,id){
    const group=kind==='actors'?'cast':'props';
    shot.block??={};const entries=shot.block[group]??={};
    if(!Object.hasOwn(entries,id))Object.defineProperty(entries,id,{value:{},writable:true,configurable:true,enumerable:true});
    return entries[id];
  }
  function shotVisibility(scene,shot,kind,obj,value){
    const next=scene.shots[scene.shots.indexOf(shot)+1];
    const after=next?T.endpoints(scene,next,obj).start.visible:null;
    stageRecord(shot,kind,obj.id).visible=value;
    if(next&&T.endpoints(scene,next,obj).start.visible!==after)stageRecord(next,kind,obj.id).visible=after;
  }
  const setNames=window.JJSets.setNames;
  const knownSet=window.JJSets.knownSet;
  function arrangeSet(scene,shot,key){
    if(!Object.hasOwn(window.JJSets.scenes,key)||!shot||shot.locked)return false;
    const items=window.JJSets.layoutProps(key);
    const matches=items.map(item=>scene.props.find(p=>p.fromSet===item.fromSet&&p.kind===item.kind));
    if(P.templateCount(scene.props,'props')+matches.filter(p=>!p).length>window.JJSets.maxProps)return false;
    const next=scene.shots[scene.shots.indexOf(shot)+1];
    if(next?.locked)return false;
    const restore=new Map(next?scene.props.filter(p=>!p.locked).map(p=>[p.id,T.endpoints(scene,next,p)]):[]);
    // A hand-placed prop may already be bound to a character or a shot. Keep it in the set.
    for(const p of scene.props)if(!p.locked&&p.fromSet)stageRecord(shot,'props',p.id).visible=false;
    items.forEach((item,i)=>{
      let obj=matches[i];if(obj?.locked)return;
      if(!obj){obj=item;obj.visible=false;scene.props.push(obj);}
      Object.assign(stageRecord(shot,'props',obj.id),{x:item.x,y:item.y,z:item.z,endX:item.x,endZ:item.z,yaw:item.yaw,endYaw:item.yaw,visible:true});
    });
    if(next)for(const p of scene.props){
      if(p.locked||!p.fromSet)continue;
      const before=restore.get(p.id),patch=stageRecord(next,'props',p.id);
      if(before){Object.assign(patch,{visible:before.start.visible,x:before.start.x,y:before.start.y||0,z:before.start.z,endX:before.end.x,endZ:before.end.z,yaw:before.start.yaw,endYaw:before.end.yaw});}
      else patch.visible=false;
    }
    shot.block??={};shot.block.place=setNames[key];return true;
  }
  function readScore(text){
    const lines=text.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(!lines.length||lines.length>T.maxShots)throw Error('请填入 1–'+T.maxShots+' 行，每行一个连续的时间段。');
    const parsed=lines.map((line,i)=>{
      const m=line.match(/^(?:第\s*)?(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*(?:到|至|[-~—–～])\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[:：|｜,，]?\s*(.+)$/i);
      if(!m)throw Error('第 '+(i+1)+' 行读不到起止秒数和场地。');
      const terms=m[3].split(/\s*[|｜]\s*/);if(terms.length===1){const j=terms[0].search(/[，,：:]/);if(j>0)terms.push(terms[0].slice(j+1)),terms[0]=terms[0].slice(0,j);}
      if(!terms[0])throw Error('第 '+(i+1)+' 行缺少场地。');if(terms.length>4)throw Error('每行最多填写场地、动作、对白、声音四栏。');
      return {start:+m[1],end:+m[2],place:terms[0].trim(),action:terms[1]||'',line:terms[2]||'',sound:terms[3]||''};
    });
    const ordinal=parsed[0].start===1;let end=0;
    parsed.forEach((r,i)=>{
      if(ordinal&&(!Number.isInteger(r.start)||!Number.isInteger(r.end)))throw Error('小数秒请从 0 秒写起，使用相接的切点。');
      const a=toFrame(r.start-(ordinal?1:0)),b=toFrame(r.end);
      if(a!==end||b<=a||b-a>T.FPS*T.maxShotSeconds||b>T.FPS*T.maxSeconds)throw Error('第 '+(i+1)+' 段的切点不连续，或超出 1 帧到 60 秒的单镜范围。空镜也请单列一行。');
      r.frames=b-a;end=b;
    });return parsed;
  }
  function scoreScene(scene,text,buildSets){
    const rows=readScore(text),copyScene=P.copy(scene);
    copyScene.shots=rows.map((r,i)=>{
      const s=copyScene.shots[i]||P.shot(i);s.name=r.place;s.duration=r.frames/24;
      s.block={...s.block,place:r.place,action:r.action,line:r.line,sound:r.sound};return s;
    });copyScene.duration=T.duration(copyScene);
    if(buildSets)rows.forEach((r,i)=>{
      const key=knownSet(r.place),s=copyScene.shots[i];
      if(key){if(!arrangeSet(copyScene,s,key))throw Error('这个工程的道具位已满。可以沿用现有布景，或先移走闲置道具。');s.block.place=r.place;}
    });
    if(copyScene.bindings){
      const owners=new Set(['scene',...['actors','props','shots'].flatMap(k=>copyScene[k].map(o=>o.id))]);
      const shots=new Set(copyScene.shots.map(s=>s.id));
      copyScene.bindings.rows=copyScene.bindings.rows.filter(r=>owners.has(r.owner)&&(!r.shotId||shots.has(r.shotId)));
    }
    return copyScene;
  }
  function pointFor(scene,id,time){
    const object=P.selectObject(scene,id);if(!object)return null;
    if(object.key==='actors'){
      const a=window.JJPrevisRender.actorAt(scene,object.obj,time);
      return {x:a.x,y:a.y+a.height*.83,z:a.z,visible:a.visible!==false};
    }
    if(object.key==='props'){const o=window.JJPrevisRender.propAt(scene,object.obj,time);return {x:o.x,y:o.y+o.h*.55,z:o.z,visible:o.visible!==false};}
    return null;
  }
  // 保留人物连线的同一侧，向前景肩位移动，把对方作为镜头的目标。
  function placeCamera(scene,shot,mode){
    const time=T.bounds(scene,shot).start;
    const cast=scene.actors.filter(o=>pointFor(scene,o.id,time)?.visible);
    const duo=mode==='reverse'||mode==='two';
    const subjects=duo?cast:[...cast,...scene.props.filter(o=>pointFor(scene,o.id,time)?.visible)];
    const subject=subjects.find(o=>o.id===shot.target)||subjects[0];if(!subject)return false;
    const a=pointFor(scene,subject.id,time),other=cast.find(o=>o!==subject),b=other?pointFor(scene,other.id,time):null;
    const r=window.JJPrevisRender.cameraAt(scene,time);
    if(!duo){
      const dx=r.x-a.x,dz=r.z-a.z,len=Math.hypot(dx,dz),ux=len>1e-5?dx/len:0,uz=len>1e-5?dz/len:-1;
      const h=Math.max(.35,Number(subject.height||subject.h)||1.7),size=Math.max(h,subject.w||0,subject.d||0);
      const side=mode==='side',high=mode==='high',low=mode==='low',distance=size*(high?2.3:1.7);
      Object.assign(shot,{x:a.x+(side?-uz:ux)*distance,z:a.z+(side?ux:uz)*distance,y:high?a.y+size*1.55:low?Math.max((scene.groundY||0)+.1,a.y-size*.65):a.y,
        target:subject.id,aimTrack:true,aimY:a.y,aimOffsetX:0,aimOffsetZ:0,roll:0});
      P.useMove(shot,'locked');return true;
    }
    if(!b)return false;
    const dx=b.x-a.x,dz=b.z-a.z,dist=Math.hypot(dx,dz);
    if(dist<.12)return false;
    const side=((r.x-a.x)*(-dz)+(r.z-a.z)*dx)>=0?1:-1;
    const nx=-dz/dist*side,nz=dx/dist*side;
    if(mode==='reverse'){
      Object.assign(shot,{x:a.x-dx/dist*.75+nx*.5,z:a.z-dz/dist*.75+nz*.5,y:a.y+.06,target:other.id,aimY:b.y,fov:34});
    }else{
      const distance=Math.max(3.15,dist*1.65);
      const mx=(a.x+b.x)/2,mz=(a.z+b.z)/2;
      Object.assign(shot,{x:mx+nx*distance,z:mz+nz*distance,y:(a.y+b.y)/2+.15,target:'',aimX:mx,aimY:(a.y+b.y)*.39,aimZ:mz,fov:40});
    }
    P.useMove(shot,'locked');shot.roll=0;shot.aimOffsetX=0;shot.aimOffsetZ=0;
    return true;
  }
  const setups={
    portrait:{ambient:.23,key:[-2.3,3.2,2.9,1.75,58,.55,'#fff1d7'],fill:[1.6,2.1,2.1,.58,75,.8,'#e3eeff'],rim:[1.5,2.8,-1.8,.9,52,.5,'#ffe4b4']},
    dusk:{ambient:.15,key:[2.7,2.8,-2.1,2.1,48,.35,'#ffc99b'],fill:[-1.8,1.9,2.5,.55,78,.82,'#c0d7ff'],rim:[-1.5,2.7,-2.6,.82,42,.5,'#ffe8bd']},
    window:{ambient:.12,key:[-2.7,2.7,.6,1.65,64,.64,'#d7e7ff'],fill:[1.8,1.7,1.7,.26,80,.8,'#ffeeda'],rim:[1.7,2.6,-2,.56,50,.45,'#e7f2ff']}
  };
  function lightSet(scene,shot,key,id){
    const plan=setups[key];if(!plan)return false;
    const t=T.bounds(scene,shot).start,c=window.JJPrevisRender.cameraAt(scene,t);
    const center=pointFor(scene,id||shot.target,t)||{x:c.aimX,y:c.aimY,z:c.aimZ};
    const dx=c.x-center.x,dz=c.z-center.z,n=Math.hypot(dx,dz)||1,fx=dx/n,fz=dz/n;
    const roles=['key','fill','rim'],slots=shot.lighting?window.JJShotLighting.prepareSlots(scene,shot):null;
    if(!slots&&P.templateCount(scene.lights,'lights')+roles.filter(k=>!scene.lights.some(l=>l.kind===k)).length>6)return false;
    for(const [i,kind] of roles.entries()){
      let light=slots?slots[i]:scene.lights.find(l=>l.kind===kind);
      if(!light){light=P.light(kind);scene.lights.push(light);}
      if(light.locked)continue;
      const [side,high,depth,power,angle,softness,color]=plan[kind];
      Object.assign(light,{x:center.x+side*(-fz)+depth*fx,z:center.z+side*fx+depth*fz,y:center.y+(high-1.3),
        aimX:center.x,aimY:center.y,aimZ:center.z,power,angle,softness,color});
    }
    (shot.lighting||scene).ambient=plan.ambient;return true;
  }
  // 白模、提示词和粗剪使用相同镜头切点。缓存只属于当前标签页。
  let movieCache=null;
  async function movie(scene,signal,onProgress){
    const key=JSON.stringify(scene);
    if(movieCache?.key===key){onProgress?.(1);return movieCache.blob;}
    const copy=JSON.parse(key),{width,height}=window.JJOptics.dimensions(copy.aspect);let renderer;
    try{
      const blob=await window.JJPrevisExport.encode({width,height,fps:24,
        duration:copy.duration,signal,onProgress,renderFrame(t,canvas){
          renderer??=window.JJPrevisRender.create(canvas);renderer.draw(copy,t,{view:'camera'});
        }});
      movieCache={key,blob};return blob;
    }finally{renderer?.dispose();}
  }
  window.JJStageTools={models,joints,targets,toFrame,stamp,viewObject,stageRecord,shotVisibility,setNames,arrangeSet,scoreScene,pointFor,placeCamera,lightSet,movie};
})();
