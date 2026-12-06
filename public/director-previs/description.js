/* The descriptor and model operations share the current scene's lifetime. */
(() => {
  const groups={actors:'character',props:'prop',lights:'light',shots:'camera'};
  function entities(scene){
    return Object.entries(groups).flatMap(([group,kind])=>scene[group].map(o=>({id:o.id,kind,name:o.name,preset:o.nativeEntity?.preset||o.model||o.kind,color:o.color||'#99a8b6',x:50,y:50,angle:0,pos:[o.x,o.y??0,-o.z],rotDeg:[0,-(o.yaw||0),0]})));
  }
  function move(scene,kind,o,e){
    const dx=e.pos[0]-o.x,dz=-e.pos[2]-o.z,da=-(e.rotDeg?.[1]||0)-(o.yaw||0);
    const isModel=kind==='actors'||kind==='props';
    const shift=(target,k,d)=>{if(Number.isFinite(target?.[k]))target[k]+=d;};
    function position(target){
      for(const k of ['x','endX','aimX'])shift(target,k,dx);
      for(const k of ['z','endZ','aimZ'])shift(target,k,dz);
      if(isModel)for(const k of ['yaw','endYaw'])shift(target,k,da);
    }
    position(o);if(kind==='shots'&&da){
      const a=da*Math.PI/180,x=o.aimX-o.x,z=o.aimZ-o.z;
      o.aimX=o.x+x*Math.cos(a)+z*Math.sin(a);o.aimZ=o.z-x*Math.sin(a)+z*Math.cos(a);
      o.target='';o.aimTrack=false;
    }
    for(const s of scene.shots){
      if(isModel)position(s.block?.[kind==='actors'?'cast':'props']?.[o.id]);
      if(kind==='lights')position(s.lighting?.lamps?.[o.id]);
      if(kind==='shots'&&s!==o)continue;
      for(const key of JJMotion.track(s,kind,o.id)){
        const patch={};
        for(const [k,d] of [['x',dx],['z',dz],['yaw',da]])if(d&&Number.isFinite(key[k]))patch[k]=key[k]+d;
        if(Object.keys(patch).length&&!JJMotion.set(s,kind,o.id,key.u,patch))throw Error('此镜头的关键帧无法调整');
      }
    }
  }
  function apply(scene,changes){
    const next=structuredClone(scene);
    for(const id of changes.removed){
      const found=JJPrevis.selectObject(next,id);if(!found)throw Error('原对象已变动');
      const {key,obj}=found,issue=JJProductionUI.protect(next,'remove',id);if(issue)throw Error(issue);
      for(const s of next.shots){
        if(s.target===id){delete s.trackingCarry;s.target='';s.aimX=obj.x;s.aimZ=obj.z;}
        if(s.focusTarget===id){s.focusTarget='';s.focusMode='deep';}
        if(s.focusEndTarget===id)s.focusEndTarget='';
        const block=s.block?.[key==='actors'?'cast':'props'];if(block)delete block[id];
        if(key==='lights'&&s.lighting)delete s.lighting.lamps[id];
      }
      if(key==='actors'||key==='props')JJSets.dropActor(next,id);
      if(key!=='shots')JJMotion.dropObject(next,key,id);
      JJShotLighting.dropTarget(next,id);
      for(const l of next.lights)if(l.aimTarget===id)delete l.aimTarget;
      if(next.bindings?.rows)next.bindings.rows=next.bindings.rows.filter(r=>r.owner!==id&&r.shotId!==id);
      next[key]=next[key].filter(o=>o.id!==id);
    }
    for(const e of changes.moved){
      const found=JJPrevis.selectObject(next,e.id);if(!found||found.obj.locked)throw Error('要移动的对象已锁定或移除');
      move(next,found.key,found.obj,e);
    }
    for(const e of changes.added)MomoNativeStage.addObject(next,e);
    next.nativeImported ||= changes.added.length>0;
    next.duration=JJFilmTimeline.duration(next);
    if(!JJPrevis.valid(next))throw Error('此调整会使镜头或布景参数无效，已保留原场景');
    return next;
  }
  async function photoData(file){
    if(!file)return undefined;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>24*1024*1024)throw Error('请选择 24 MB 以内的 JPG、PNG 或 WebP 照片');
    const image=await createImageBitmap(file);
    try{
      const ratio=Math.min(1,1440/Math.max(image.width,image.height)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',.87);
    }finally{image.close();}
  }
  function applyAdvice(scene,id,plan){
    const next=structuredClone(scene),shot=next.shots.find(s=>s.id===id);
    if(!shot||shot.locked||JJMotion.has(shot,'shots',id)||shot.nativeCamera)throw Error('请选择可调整的无关键帧机位，再应用拍摄方案');
    for(const p of plan.props){
      const o=JJPrevis.prop(p.kind,p.pos[0],p.pos[2]);Object.assign(o,{name:p.name,y:p.pos[1],yaw:p.yaw});next.props.push(o);
    }
    function orient(obj,spec){
      [obj.x,obj.y,obj.z]=spec.pos;[obj.aimX,obj.aimY,obj.aimZ]=spec.aim;
    }
    orient(shot,plan.camera);Object.assign(shot,{fov:plan.camera.fov,target:'',aimTrack:false,move:'locked',travel:0,roll:0,focusMode:'deep'});
    delete shot.trackingCarry;
    if(!shot.lighting){
      shot.lighting={setKey:'custom',ambient:Math.min(1,next.ambient??.4),lamps:Object.fromEntries(JJShotLighting.list(next,shot).map(l=>[l.id,JJShotLighting.snapshot(l)]))};
    }
    let light=Object.values(shot.lighting.lamps).find(l=>l.kind==='key'&&next.lights.some(base=>base.id===l.id&&!base.locked&&!base.stageHidden&&!base.nativeLight)&&!JJMotion.has(shot,'lights',l.id));
    if(!light){
      light=JJPrevis.light('key');light.name='建议主光';orient(light,plan.light);
      if(!JJShotLighting.add(next,shot,light))throw Error('当前场景灯具已满，请腾出一个主光位置');
    }else{delete light.aimTarget;orient(light,plan.light);}
    if(!JJPrevis.valid(next))throw Error('方案超出场景容量或参数范围，原布景已保留');
    return next;
  }
  function controls(form){
    const label=form.querySelector('label');label.textContent='场景描述';
    const local=form.querySelector('button[type=submit]');local.className='pv-button';local.textContent='本地搭景';local.title='用本地白模创建独立场景';
    const actions=document.createElement('div');actions.className='desk-description-actions';
    const ai=document.createElement('button');ai.type='button';ai.className='btn primary';ai.dataset.aiDescribe='';ai.textContent='AI 布景';
    const cancel=document.createElement('button');cancel.type='button';cancel.dataset.describeCancel='';cancel.textContent='取消';cancel.hidden=true;
    const status=document.createElement('output');status.dataset.describeStatus='';status.setAttribute('role','status');
    const advise=document.createElement('button');advise.type='button';advise.className='pv-button';advise.dataset.stageAdvise='';advise.textContent='拍摄建议';
    const photo=document.createElement('input');photo.type='file';photo.accept='image/jpeg,image/png,image/webp';photo.dataset.stagePhoto='';photo.setAttribute('aria-label','拍摄参考照片');
    const photoRow=document.createElement('label');photoRow.className='desk-photo-input';const remove=document.createElement('button');remove.type='button';remove.dataset.removePhoto='';remove.hidden=true;
    remove.textContent='移除';remove.setAttribute('aria-label','移除参考照片');photoRow.append('参考照片',photo,remove);
    const preview=document.createElement('section');preview.dataset.stageAdvice='';preview.hidden=true;
    actions.append(local,ai,advise,cancel);form.append(photoRow,actions,status,preview);
  }
  function mount(root,host,{scene,shotId,commit,create,signal,busy}){
    const query=s=>root.querySelector(s),field=query('#pv-keywords'),ai=query('[data-ai-describe]'),cancel=query('[data-describe-cancel]'),status=query('[data-describe-status]');
    const advise=query('[data-stage-advise]'),photo=query('[data-stage-photo]'),preview=query('[data-stage-advice]');
    let current=null,pending=null;
    function clearPreview(){pending=null;preview.hidden=true;preview.replaceChildren();}
    function showPlan(plan){
      preview.replaceChildren();
      for(const [title,value] of [['场景',plan.observation],['机位',plan.composition],['灯光',plan.lighting],['新增白模',plan.props.map(o=>o.name).join('、')||'沿用现有物件']]){
        const p=document.createElement('p'),b=document.createElement('b');b.textContent=title+'　';p.append(b,value);preview.append(p);
      }
      const apply=document.createElement('button');apply.type='button';apply.className='pv-button';apply.dataset.applyAdvice='';apply.textContent='应用到当前镜头';preview.append(apply);preview.hidden=false;
    }
    field.addEventListener('input',clearPreview,{signal});
    photo.addEventListener('change',()=>{query('[data-remove-photo]').hidden=!photo.files.length;clearPreview();if(photo.files.length)status.textContent='AI 布景和拍摄建议将使用这张照片';},{signal});
    function update(next,message){
      status.textContent=message;cancel.hidden=!next;ai.disabled=!!next;advise.disabled=!!next;photo.disabled=!!next;
    }
    function stop(){clearPreview();current?.abort();current=null;update('','已取消');}
    signal.addEventListener('abort',stop,{once:true});
    const valid=c=>!signal.aborted&&current===c&&!c.signal.aborted;
    root.addEventListener('click',async e=>{
      let button=e.target.closest('button');

      if(button?.hasAttribute('data-remove-photo')){
        if(current)return;photo.value='';button.hidden=true;clearPreview();status.textContent='';return;
      }
      if(button===cancel){stop();return;}
      if(button?.hasAttribute('data-apply-advice')&&pending){
        try{
          if(busy()||pending.id!==shotId()||JSON.stringify(scene())!==pending.snapshot)throw Error('场景或镜头已变动，请重新获取建议');
          commit(applyAdvice(scene(),pending.id,pending.plan));clearPreview();update('','机位、主光和白模已应用，可撤销');
        }catch(error){status.textContent=error.message;}
        return;
      }
      if((button!==ai&&button!==advise)||current||busy())return;
      const text=field.value.trim();if(!text&&!photo.files.length){status.textContent='请填写场景描述';field.focus();return;}
      const c=current=new AbortController();
      try{
        if(button===advise||photo.files.length){
          clearPreview();const snapshot=JSON.stringify(scene()),id=shotId(),requested=field.value;
          const context={objects:entities(scene()).map(e=>({name:e.name,kind:e.kind,x:e.pos[0],y:e.pos[1],z:-e.pos[2]})),catalog:JJPrevis.labels.props,
            availableProps:Math.max(0,JJSets.maxProps-JJPrevis.templateCount(scene().props,'props'))};
          update('planning','正在分析场景与拍法…');
          const image=await photoData(photo.files[0]);if(!valid(c))return;
          const plan=await host.advise(text||'根据照片建议机位和灯位',context,image,c.signal);if(!valid(c))return;
          if(JSON.stringify(scene())!==snapshot||shotId()!==id||field.value!==requested||busy())throw Error('场景、描述或机位已变动，请重新获取建议');
          if(button===ai){
            create(applyAdvice(scene(),id,plan),text||plan.observation);update('','新场景已加入图层 · '+plan.model);
          }else{pending={snapshot,id,plan};showPlan(plan);update('',plan.model+' · '+plan.seconds+' 秒');}
        }else if(button===ai){
          const old=JSON.stringify(scene());update('planning','正在用对话模型布景…');
          const changes=await host.plan(text,entities(scene()),c.signal);
          if(!valid(c))return;
          if(JSON.stringify(scene())!==old||field.value.trim()!==text||busy())throw Error('场景已变动，请按当前布景重新生成');
          create(apply(scene(),changes),text);update('',changes.message+' · '+changes.model);
        }
      }catch(error){if(valid(c))update('',error.message||String(error));}
      finally{if(current===c)current=null;}
    },{signal});
    return {cancel:()=>{if(current)stop();else clearPreview();}};
  }
  window.MomoSceneDescription={controls,mount};
})();
