/* Editor presets author ordinary shot-local, frame-addressable joint tracks. */
(function(scope){
  'use strict';
  const choices=[
    {
      id:'wuxia-salute',name:'山门揖礼',theme:'武侠',shotLabel:'侧前三分之二身',
      cn:'抬臂收手于胸前，俯身揖礼，起身垂手',en:'gathers both hands at the chest, bows, then rises and lowers both arms',
      framing:{angle:28,elevation:.55,bottom:.24,top:1.08,halfWidth:.35,fov:31},
      beats:[
        [.22,{armL:45,armR:48,elbowL:36,elbowR:43,foreSweepL:-28,foreSweepR:-32}],
        [.48,{armL:49,armR:52,elbowL:53,elbowR:50,foreSweepL:-54,foreSweepR:-52,lean:24,headPitch:14,hipBend:12,kneeL:14,kneeR:12}],
        [.66,{armL:47,armR:50,elbowL:52,elbowR:50,foreSweepL:-54,foreSweepR:-52,lean:26,headPitch:17,hipBend:13,kneeL:15,kneeR:13}],
        [.82,{armL:44,armR:46,elbowL:51,elbowR:49,foreSweepL:-45,foreSweepR:-42,lean:5,headPitch:4}]]
    },{
      id:'wuxia-lookout',name:'凭风远眺',theme:'武侠',shotLabel:'侧前平视中景',
      cn:'侧首寻望，抬手遮眉远眺，视线转向远处后放下手臂',en:'turns to look, raises a hand over the brow, scans the horizon and lowers the arm',
      framing:{angle:-32,elevation:.78,bottom:.30,top:1.13,halfWidth:.32,fov:26},
      beats:[
        [.20,{headYaw:-22,headPitch:-6,armR:24,elbowR:31}],
        [.43,{headYaw:-14,headPitch:-10,armR:136,elbowR:-28,armSweepR:28,foreSweepR:-82,armL:10}],
        [.67,{headYaw:18,headPitch:-7,armR:137,elbowR:-28,armSweepR:25,foreSweepR:-82,armL:8}],
        [.85,{headYaw:16,armR:43,elbowR:32,armSweepR:16,foreSweepR:-19}]]
    },{
      id:'wuxia-listen',name:'俯身听泉',theme:'武侠',shotLabel:'低位侧面全身',
      cn:'循声转头，屈膝俯身伸手探向水面，抬头起身',en:'turns toward a sound, bends the knees to reach down toward water, then looks up and stands',
      framing:{angle:61,elevation:.28,bottom:-.05,top:1.06,halfWidth:.35,fov:37},
      beats:[
        [.19,{headYaw:23,headPitch:12,lean:8,hipBend:12,kneeL:16,kneeR:18}],
        [.49,{headYaw:18,headPitch:26,lean:33,hipBend:56,kneeL:91,kneeR:99,armR:45,elbowR:12,armSweepR:25,armL:23,elbowL:37}],
        [.65,{headYaw:5,headPitch:16,lean:31,hipBend:58,kneeL:95,kneeR:101,armR:56,elbowR:12,armSweepR:24,armL:24,elbowL:35}],
        [.84,{headYaw:2,headPitch:-5,lean:10,hipBend:22,kneeL:36,kneeR:41,armR:29,elbowL:18}]]
    },{
      id:'fantasy-star',name:'仰首引星',theme:'玄幻',shotLabel:'低机位仰拍',
      cn:'仰首寻星，单手向斜上方探出，目光随手收回',en:'looks up, reaches one hand diagonally toward a star, and follows the hand back down',
      framing:{angle:-27,elevation:.27,bottom:.20,top:1.23,halfWidth:.39,fov:33},
      beats:[
        [.18,{headPitch:-18,headYaw:14,armL:18,elbowL:29}],
        [.42,{headPitch:-27,headYaw:16,armL:85,elbowL:39,armSweepL:37,foreSweepL:26,armR:21,elbowR:18}],
        [.66,{headPitch:-30,headYaw:12,armL:145,elbowL:11,armSweepL:37,foreSweepL:41,armR:26,elbowR:24,foreSweepR:-22,lean:-8}],
        [.84,{headPitch:-12,armL:78,elbowL:54,armSweepL:13,foreSweepL:-14,armR:18,elbowR:14}]]
    },{
      id:'fantasy-wind',name:'迎风展袖',theme:'玄幻',shotLabel:'微仰正面全身',
      cn:'双臂从身前向两侧舒展，袖势停驻，双手缓缓落下',en:'opens both arms wide from the chest, holds the silhouette, and lets the arms gently settle',
      framing:{angle:6,elevation:.40,bottom:-.05,top:1.12,halfWidth:.58,fov:39},
      beats:[
        [.20,{headPitch:7,armL:39,armR:46,elbowL:55,elbowR:47,foreSweepL:-46,foreSweepR:-45}],
        [.45,{headPitch:-8,headYaw:-12,armL:76,armR:82,elbowL:24,elbowR:25,armSweepL:54,armSweepR:52,foreSweepL:60,foreSweepR:58}],
        [.65,{headPitch:-14,headYaw:4,armL:91,armR:104,elbowL:13,elbowR:13,armSweepL:73,armSweepR:70,foreSweepL:73,foreSweepR:70,lean:-5}],
        [.85,{armL:45,armR:55,elbowL:8,elbowR:10,armSweepL:75,armSweepR:72,foreSweepL:70,foreSweepR:68}]]
    },{
      id:'fantasy-orb',name:'掌间凝光',theme:'玄幻',shotLabel:'斜侧手部中景',
      cn:'两手依次抬起，上下相对如托光团，低头凝视，随后收掌',en:'raises the hands one after the other, cradles an imagined light between them, looks down and releases',
      framing:{angle:36,elevation:.76,bottom:.27,top:1.07,halfWidth:.36,fov:27},
      beats:[
        [.20,{headPitch:8,armR:42,elbowR:56,foreSweepR:-34,armL:14}],
        [.46,{headPitch:19,armR:38,elbowR:59,foreSweepR:-48,armL:87,elbowL:45,armSweepL:14,foreSweepL:-56}],
        [.65,{headPitch:17,headYaw:6,armR:48,elbowR:54,foreSweepR:-48,armL:92,elbowL:42,armSweepL:16,foreSweepL:-57}],
        [.85,{headPitch:12,armR:33,elbowR:33,foreSweepR:-23,armL:48,elbowL:39,foreSweepL:-30}]]
    },
    ...(scope.MomoWorldPerformances||[]), ...(scope.MomoDramaPerformances||[])
  ];
  const library=new Map(choices.map(p=>[p.id,p]));
  const list=()=>choices.map(({id,name,theme,shotLabel})=>({id,name,theme,shotLabel}));
  const failure=message=>({ok:false,message});
  function describe(scene,shot,en){
    return scene.actors.flatMap(a=>{
      const p=library.get(shot.block?.cast?.[a.id]?.performance);
      if(!p||!scope.JJMotion.track(shot,'actors',a.id).some(key=>scope.JJMotion.jointChannels.some(k=>k in key)))return [];
      return [en?scope.JJPrevis.word(a.name)+' '+p.en+'.':a.name+'：'+p.cn+'。'];
    }).join(en?' ':'');
  }
  function subjectFrames(scene,actor,span,preset){
    const R=scope.JJPrevisRender;
    // Read each obstacle once per distinct beat, including moving blockers and actor height changes.
    return [0,...preset.beats.map(([u])=>u),1].map(u=>{
      const time=(span.startFrame+Math.round(u*(span.frames-1)))/scope.JJFilmTimeline.FPS;
      const a=R.actorAt(scene,actor,time),scale=a.stageScale||[1,1,1],nativeScale=actor.nativeEntity?.scale3||[1,1,1];
      const full=a.height/(1-a.crouch*.30)*scale[1]*nativeScale[1];
      const width=Math.max(scale[0]*nativeScale[0],scale[2]*nativeScale[2])*a.height/(1-a.crouch*.30);
      const obstacles=scene.props.map(p=>{
        const o=R.propAt(scene,p,time),s=o.stageScale||[1,1,1];
        return {...o,w:o.w*s[0],h:o.h*s[1],d:o.d*s[2],y:o.kind==='platform'?o.y-o.h*s[1]:o.y};
      });
      for(const other of scene.actors)if(other!==actor){
        const o=R.actorAt(scene,other,time);
        const scale=o.stageScale||[1,1,1],native=other.nativeEntity?.scale3||[1,1,1];
        obstacles.push({...o,performer:true,w:o.height*.32*scale[0]*native[0],h:o.height*scale[1]*native[1],d:o.height*.23*scale[2]*native[2]});
      }
      return {a,h:full,w:width,obstacles};
    });
  }
  function foregroundArea(camera,other,subject,aspect){
    const project=scope.JJPrevisRender.projectCamera;
    const middle=project(camera,{x:other.x,y:other.y+other.h*.55,z:other.z},aspect);
    const lead=project(camera,{x:subject.x,y:subject.y,z:subject.z},aspect);
    if(middle.depth<=0||middle.depth>lead.depth*1.04)return 0;
    // Clip the projected performer against all four frame edges. An oversized partial
    // silhouette in a corner can steal the shot even when it does not cover the lead.
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    const radius=Math.max(other.w,other.d)*.58;
    const dx=camera.aimX-camera.x,dz=camera.aimZ-camera.z,scale=Math.hypot(dx,dz)||1;
    for(const side of [-radius,radius])for(const height of [0,other.h]){
      const p=project(camera,{x:other.x+side*dz/scale,y:other.y+height,z:other.z-side*dx/scale},aspect);
      left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
    }
    return Math.max(0,Math.min(1,right)-Math.max(0,left))*Math.max(0,Math.min(1,bottom)-Math.max(0,top));
  }
  function recommend(scene,actor,shot,span,preset){
    const frames=subjectFrames(scene,actor,span,preset),origin=frames[0].a;
    const visible=frames.filter(f=>f.a.visible);
    if(!visible.length)return failure('演员在这个镜头里不可见，请检查图层和入出点。');
    const f=preset.framing,aspect=scope.JJOptics.dimensions(scene.aspect).ratio,rad=Math.PI/180;
    const bottom=Math.min(...visible.map(({a,h})=>a.y+h*f.bottom));
    const top=Math.max(...visible.map(({a,h})=>a.y+h*f.top));
    const aimY=(bottom+top)/2,height=frames[0].h;
    const yaw=origin.yaw+(actor.nativeEntity?180:0);
    const halfWidth=Math.max(...visible.map(s=>s.w))*f.halfWidth;
    let best;
    for(const offset of new Set([f.angle,-f.angle,0,20,-20,37,-37,52,-52,68,-68,85,-85,110,-110,142,-142,180])){
      const azimuth=(yaw+offset)*rad,sx=Math.sin(azimuth),sz=Math.cos(azimuth);
      for(const fov of [f.fov,f.fov+10,f.fov+22]){
      let dist=Math.max((top-bottom)/2,halfWidth/aspect)/(Math.tan(fov*rad/2)*.83);
      for(let attempt=0;attempt<4;attempt++,dist*=1.18){
        const c={x:origin.x+sx*dist,y:origin.y+height*f.elevation,z:origin.z+sz*dist,
          aimX:origin.x,aimY,aimZ:origin.z,roll:0,fov,target:actor.id,aimOffsetX:0,aimOffsetZ:0,move:'follow',travel:0};
        let blocked=0,cropped=0,foreground=0;
        for(const {a,h,w,obstacles} of visible){
          const camera={...c,x:a.x+sx*dist,z:a.z+sz*dist,aimX:a.x,aimZ:a.z};
          for(const direction of [-1,1]){
            const side=direction*w*f.halfWidth;
            for(const fraction of [f.bottom,f.top]){
              const point={x:a.x+sz*side,y:a.y+h*fraction,z:a.z-sx*side};
              const p=scope.JJPrevisRender.projectCamera(camera,point,aspect);
              if(!p.visible||p.x<.045||p.x>.955||p.y<.045||p.y>.955)cropped++;
            }
          }
          for(const other of obstacles)if(other.performer&&other.visible)
            foreground+=foregroundArea(camera,other,a,aspect);
          for(const fraction of [.65,.9])if(obstacles.some(ob=>scope.JJPrevis.screenBlock(ob,camera,a,h*fraction)))blocked++;
        }
        const deviation=Math.abs(Math.abs(offset)-Math.abs(f.angle));
        const angleCost=deviation/85+Math.max(0,deviation-38)/20+(offset*f.angle<0?.06:0);
        const score=cropped*1000+blocked*100+Math.max(0,foreground/visible.length-.012)*40+angleCost+(fov-f.fov)/120+attempt*.15;
        if(!best||score<best.score)best={camera:c,score,blocked,cropped};
        if(!cropped)break;
      }
      if(best.score===0)break;
      }
      if(best.score===0)break;
    }
    return {ok:true,...best};
  }
  function apply(scene,shot,actorId,id,options={}){
    const p=library.get(id),actor=scene?.actors?.find(a=>a.id===actorId);
    if(!p||!actor||!scene.shots?.includes(shot))return failure('请选择当前镜头中的演员和动作。');
    if(scope.JJSets.isAnimal(actor.model)||actor.nativeEntity?.modelAssetPath||actor.nativeEntity?.preset?.startsWith('crowd'))
      return failure('请先选择一位带标准人体骨骼的白模演员。');
    const set=scene.stageSequence?.scenes.find(row=>row.id===scene.stageSequence.active);
    if(actor.locked||shot.locked||actor.stageHidden||scene.locked||set?.locked||set?.hidden)return failure('请先显示演员，并解锁演员、场景和当前镜头。');
    if(shot.interactions?.some(pair=>[pair.actor,pair.target,pair.third].includes(actorId)))return failure('该演员在本镜头已有互动，请先移除互动或换一个镜头。');
    const camera=options.camera!==false;
    if(camera&&scene.nativeCameras?.some(c=>c.id===shot.nativeCameraId&&c.motion?.length))
      return failure('当前机位有项目相机动画，可保留原机位套用动作。');
    const T=scope.JJFilmTimeline,M=scope.JJMotion,span=T.bounds(scene,shot);
    if(!span||span.frames<6)return failure('镜头至少需要 6 帧才能完整放入这个动作。');
    if(!T.endpoints(scene,shot,actor)?.start.visible)return failure('请先显示当前镜头中的演员。');
    const keys=M.jointChannels,points=[[0,{}],...p.beats,[1,{}]].map(([u,pose],i)=>{
      const frame=Math.min(span.frames-6+i,Math.max(i,Math.round(u*(span.frames-1))));
      return {u:frame/(span.frames-1),...Object.fromEntries(keys.map(k=>[k,pose[k]||0]))};
    });
    const original=shot.block;
    const cast={...original?.cast,[actorId]:{...original?.cast?.[actorId],performance:id}};
    const trial={...shot,block:{...original,cast},motion:{...shot.motion}};
    if(!M.replaceRange(trial,'actors',actorId,0,1,keys,points))return failure('这个镜头的关键帧数量已满。');
    const staged={...scene,shots:scene.shots.map(s=>s===shot?trial:s)};
    const recommendation=camera?recommend(staged,actor,trial,span,p):null;
    if(recommendation&&!recommendation.ok)return recommendation;
    if(recommendation){
      M.clear(trial,'shots',trial.id);
      Object.assign(trial,recommendation.camera,{focusMode:'target',focusTarget:actorId});
      for(const key of ['focusEndTarget','focusEndDistance','focusPoint','trackingCarry'])delete trial[key];
    }
    // Write the finished take only after every validation and camera sample succeeds.
    shot.block=trial.block;shot.motion=trial.motion;
    if(recommendation){
      Object.assign(shot,recommendation.camera,{focusMode:'target',focusTarget:actorId});
      for(const key of ['focusEndTarget','focusEndDistance','focusPoint','trackingCarry'])delete shot[key];
    }
    const warning=recommendation?.blocked?'；候选机位均有遮挡，请复核取景':recommendation?.cropped?'；动作超出安全边距，请复核取景':'';
    return {ok:true,message:p.name+' · '+(camera?p.shotLabel:'保留原机位')+warning};
  }
  scope.MomoStagePerformance=Object.freeze({list,apply,describe});
})(globalThis);
