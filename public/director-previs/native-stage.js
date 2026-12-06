/* Keep original project entities, including imported mesh/skin metadata, in the film draft. */
(() => {
  const P=()=>window.JJPrevis;
  const position=e=>e.pos||[(e.x-50)*.24,e.kind==='camera'?1.6:e.kind==='light'?2.6:0,(e.y-50)*.24];
  const yaw=e=>e.rotDeg?.[1]??180-e.angle;
  function camera(e,time) {
    if(time!==undefined)e={...e,...window.MomoNativeModels.frame(e,time)};
    const T=window.MomoNativeModels.three, angles=e.rotDeg||[0,yaw(e),0], [x,y,z]=position(e);
    const q=new T.Quaternion().setFromEuler(new T.Euler(...angles.map(a=>a*Math.PI/180)));
    const look=new T.Vector3(0,0,1).applyQuaternion(q);
    const roll=angles[2];
    return {x,y:y+.05,z:-z,aimX:x+look.x*5,aimY:y+.05+look.y*5,aimZ:-(z+look.z*5),roll,target:'',aimTrack:false,move:'locked',travel:0,fov:45};
  }
  function addObject(scene,source,fromProject=false){
    const e=structuredClone(source),[x,y,z]=position(e),parts=e.kind==='character'?'actors':e.kind==='light'?'lights':'props';
    const group=scene[parts],limit={actors:6,lights:6,props:JJSets.maxProps}[parts];
    if(!fromProject&&P().templateCount(group,parts)>=limit)throw Error('此预演最多可添加 '+limit+' 个'+({actors:'角色',lights:'光源',props:'道具'})[parts]+'；原工程带入的对象另计。');
    const name=e.name || '三维对象';
    const object=parts==='lights'?P().light('point'):parts==='actors'?P().actor(group.length,e.preset==='child'?'child':'adult'):P().prop('box');
    Object.assign(object,{name,x,y,z:-z,yaw:-yaw(e),endX:x,endZ:-z});
    if(parts==='lights')Object.assign(object,{power:Math.min(8,(e.intensity??26)/32),color:e.color||'#ffffff',nativeLight:e});
    else object.nativeEntity=e;
    if(fromProject){
      object.projectEntityId=e.id;
      if(parts==='lights')for(const shot of scene.shots)if(shot.lighting)shot.lighting.lamps[object.id]=JJShotLighting.snapshot(object);
    }
    group.push(object);return {kind:parts,id:object.id};
  }
  function merge(scene,project,saved=false){
    if(!project.legacy?.length)return false;
    if(scene.nativeImported){
      // Saved drafts from the first integrated stage had native records but no provenance tag.
      const ids=new Set(project.legacy.map(e=>e.kind+':'+e.id));let changed=false;
      for(const group of ['actors','props','lights'])for(const item of scene[group]){
        const e=item.nativeEntity||item.nativeLight;
        if(e&&!item.projectEntityId&&ids.has(e.kind+':'+e.id)){item.projectEntityId=e.id;changed=true;}
      }
      return changed;
    }
    const legacy=project.legacy,emptyFilm=!saved&&!project.rows.length;
    if(emptyFilm){scene.actors=[];scene.props=[];scene.lights=[];scene.nativeStudioLighting=true;}
    const cameras=legacy.filter(e=>e.kind==='camera');
    scene.nativeCameras=structuredClone(cameras);
    if(emptyFilm&&cameras.length){
      let maxTime=1;
      for(const e of legacy)for(const key of e.motion||[])if(Number.isFinite(key.time))maxTime=Math.max(maxTime,key.time);
      const T=JJFilmTimeline,duration=Math.min(T.maxShotSeconds,maxTime);
      const autoShots=Math.min(T.maxShots,Math.floor(T.maxSeconds*T.FPS/Math.round(duration*T.FPS)));
      scene.shots=cameras.slice(0,autoShots).map((e,i)=>Object.assign(P().shot(i),camera(e),{name:e.name,duration,nativeCameraId:e.id}));
      if(scene.shots.length<cameras.length)scene.nativeCameraNote='已保留 '+cameras.length+' 个原机位；时间轴先排入 '+scene.shots.length+' 镜，其余可在对象面板的「本镜机位」中套用。';
    }
    for(const e of legacy)if(e.kind!=='camera')addObject(scene,e,true);
    scene.nativeImported=true;scene.duration=JJFilmTimeline.duration(scene);
    if(!P().valid(scene))throw Error('原工程中的对象或镜头超过当前预演容量；原三维数据已保留。');
    return true;
  }
  function keepProjectObjects(previous,next){
    if(!previous.nativeImported)return;
    for(const group of ['actors','props','lights']){
      for(const item of previous[group])if(P().projectObject(item,group)){
        next[group].push(structuredClone(item));
        if(group==='lights')for(const shot of next.shots)if(shot.lighting)shot.lighting.lamps[item.id]=JJShotLighting.snapshot(item);
      }
    }
    next.nativeImported=true;
    if(previous.nativeCameras)next.nativeCameras=structuredClone(previous.nativeCameras);
  }
  function inspector(el,scene,object,esc){
    const e=object?.nativeEntity,cameras=scene.nativeCameras||[];
    if(!e&&!cameras.length){el.replaceChildren();return;}
    const parts=['<details class="kd-disclosure" data-native-detail><summary>原生模型与机位</summary>'];
    if(e){
      const s=e.scale3??[1,1,1],r=e.rotDeg??[0,yaw(e),0];
      for(const [key,label,val] of [['scale3','缩放',s],['rotDeg','旋转',r]]){
        parts.push('<fieldset><legend>'+label+'</legend>');
        for(let i=0;i<3;i++)parts.push('<label>'+('XYZ'[i])+' <input type="number" data-native-field="'+key+'" data-axis="'+i+'" step="'+(key==='scale3'?'.1':'1')+'" value="'+esc(val[i])+'"></label>');
        parts.push('</fieldset>');
      }
      if(e.kind==='character'&&!e.modelAssetPath)parts.push('<label>原生姿态 <select data-native-pose><option value="">选择姿态</option>'+window.MomoNativeModels.poses.map(p=>'<option value="'+esc(p.key)+'">'+esc(p.label)+'</option>').join('')+'</select></label>');
      if(e.modelAssetPath){
        parts.push('<small>'+esc(e.name)+' · GLB / glTF</small>');
        const rig=window.MomoNativeModels.rigInfo(e);
        if(rig?.clips.length)parts.push('<label>动画片段<select data-native-clip><option value="">静止</option>'+rig.clips.map(c=>'<option value="'+esc(c)+'" '+(e.skeletal?.clip===c?'selected':'')+'>'+esc(c)+'</option>').join('')+'</select></label>');
        if(rig?.bones.length){
          parts.push('<label>骨骼<select data-native-bone>'+rig.bones.map(b=>'<option value="'+esc(b.key)+'">'+esc(b.name)+'</option>').join('')+'</select></label>');
          const angles=e.skeletal?.bones?.['0']||[0,0,0];
          for(let i=0;i<3;i++)parts.push('<label>骨骼 '+('XYZ'[i])+' ° <input type="number" data-native-angle="'+i+'" value="'+esc(angles[i])+'" step="1"></label>');
          parts.push('<button type="button" data-native-bone-key>记录当前骨骼帧</button>');
        }
      }
    }
    if(cameras.length)parts.push('<label>本镜机位 <select data-native-camera><option value="">套用原工程的 '+cameras.length+' 个机位</option>'+cameras.map(e=>'<option value="'+esc(e.id)+'">'+esc(e.name)+'</option>').join('')+'</select></label>');
    el.innerHTML=parts.join('')+'</details>';
  }
  window.MomoNativeStage={merge,addObject,keepProjectObjects,inspector,camera};
})();
