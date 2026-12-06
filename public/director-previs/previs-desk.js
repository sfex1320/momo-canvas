(() => {
  'use strict';
  const P=window.JJPrevis,C=window.JJPrevisControls,T=window.JJFilmTimeline,S=window.JJStageTools;
  let live=null, kind='shots',selected='',clock=0, undoStack=[], lastAccount='', requestedShot='', addKinds={props:'box',lights:'key',actors:'adult'};
  function own(U){const id=U?.account?.user?.id||'local';if(id!==lastAccount){undoStack=[];clock=0;selected='';lastAccount=id;}}
  function remember(scene,U){if(U)own(U);if(!scene)return;const snapshot=JSON.stringify(scene);if(undoStack.at(-1)!==snapshot)undoStack.push(snapshot);if(undoStack.length>24)undoStack.shift();}
  function restorePrevious(scene,U){own(U);const now=JSON.stringify(scene);while(undoStack.length&&undoStack.at(-1)===now)undoStack.pop();return undoStack.length?JSON.parse(undoStack.pop()):null;}
  function unmount(){if(live)live.close();live=null;}
  function mount(U){
    unmount();
    const root=document.getElementById('pv-desk');if(!root)return;
    own(U);
    let scene=P.at(U),alive=true,frame=0,playFrom=0,startTime=0,playing=false,drag=null,resource=null,encoder=null,changed=false;

    const folds=new Set(),storyFolds=new Set();
    let floorAdd,room=null,placement=null,library=null,canvasEdit=null,motionEdit=null,monitor=null,scriptFrame=0,local=false,solo='',bones=false,rigEnd=false,picking=false,saveTimer=0;
    const $=s=>root.querySelector(s), abort=new AbortController();
    const on=(el,ev,fn)=>el.addEventListener(ev,fn,{signal:abort.signal});
    let camera,plan,desktop,stageTimeline;
    const sequence=window.MomoStageTimeline;
    let revision=0;
    const sceneLocked=()=>!!sequence.current(scene)?.locked;
    const guides=$('[data-frame-guides]'),size=$('[data-frame-size]'),captions=$('[data-frame-captions]');
    const prefs=scene.frameOptions||{};
    function showSize(edge){
      const value=Number.isFinite(edge)&&edge>=16&&edge<=8192?String(edge):'720';
      if(!Array.from(size.options).some(o=>o.value===value))size.add(new Option(value+' px',value));
      size.value=value;
    }
    showSize(prefs.shortEdge);
    captions.value=['off','burn'].includes(prefs.captions)?prefs.captions:'preview';
    let showGuides=false;
    function updateFormat(){
      before();
      // All sets in a film share its delivery frame and subtitle mode.
      for(const {draft} of sequence.library(scene)){
        draft.aspect=$('#pv-aspect').value;
        draft.frameOptions={shortEdge:Number(size.value),captions:captions.value};
      }
      commit(true);
    }
    function clockTo(seconds){
      const point=sequence.locate(scene,seconds),next=point.span?sequence.switchScene(scene,point.span.id,true):scene;
      sequence.rememberPoint(next,point);
      clock=point.time;
      if(next!==scene){
        floorAdd?.cancel();
        scene=next;U.s.previs=scene;solo='';picking=false;folds.clear();storyFolds.clear();
        choose(kind,selected,false);format();panel();cuts();segment(true);scheduleScript();
      }
    }
    try{camera=window.JJPrevisRender.create($('#pv-camera'));plan=window.JJPrevisRender.create($('#pv-plan'));}catch(e){
      const n=$('#pv-render-error');n.hidden=false;n.textContent='画布未能启动。请重新打开页面或在支持图形加速的浏览器中使用。';}
    const L=window.JJShotLighting;
    const shotScene=()=>L.view(scene,T.shotAt(scene,clock).shot);
    const selectedObject=()=>P.selectObject(shotScene(),selected)?.obj;
    const limit={actors:6,props:window.JJSets.maxProps,lights:6,shots:T.maxShots};
    const before=()=>remember(scene,U);
    function releaseVideo(){const a=$('#pv-save');resource=null;if(a){a.hidden=true;a.onclick=null;}if(!encoder)$('#pv-export-status').textContent='';}
    function updateSaved(){clearTimeout(saveTimer);if(changed){U.s.previs=scene;U.s.previsLinked=true;U.persist();changed=false;}}
    function dirty(){revision++;changed=true;scene.duration=P.durationOf(scene);sequence.clean(scene);releaseVideo();$('#pv-undo').disabled=!undoStack.length;
      clearTimeout(saveTimer);saveTimer=setTimeout(updateSaved,220);}
    function choose(k,id,seek=true){
      const choices=shotScene(),previous=selected,wasLayers=folds.has('layers');let obj=choices[k]?.find(o=>o.id===id);
      if(k==='shots'){obj??=T.shotAt(scene,clock).shot;if(seek&&obj)clock=T.bounds(scene,obj).start;}
      if(!obj&&!id)obj=choices[k]?.find(o=>!o.locked);
      if(!obj||obj.locked){const match=['actors','props','lights'].map(key=>({key,obj:choices[key].find(o=>!o.locked)})).find(x=>x.obj);k=match?.key||'shots';obj=match?.obj||(!T.shotAt(scene,clock).shot.locked?T.shotAt(scene,clock).shot:null);}
      kind=k;selected=obj?.id||'';
      if(previous!==selected){folds.clear();if(wasLayers)folds.add('layers');picking=false;$('#pv-camera').classList.remove('pv-picking');$('[data-pv="aim-pick"]').setAttribute('aria-pressed','false');}
    }
    const monitorTake=()=>T.shotAt(scene,sequence.cameraTime(scene,clock));
    const currentTake=()=>monitorTake().shot;
    const editedTake=()=>scene.shots.find(s=>s.id===$('#pv-inspector').dataset.take)||currentTake();
    function info(){return {kind,selected,time:clock,addKinds,local,solo,bones,rigEnd,folds};}
    function segment(force=false){
      const area=$('#pv-segment'),shot=currentTake();
      if(area.dataset.take===shot.id&&!force)return;
      if(!force&&area.contains(document.activeElement)&&document.activeElement.matches('input,textarea,select'))return;
      if(area.dataset.take!==shot.id)storyFolds.clear();
      area.dataset.take=shot.id;area.innerHTML=C.segmentPanel(U,scene,shot);
      writePrompt();
      area.querySelectorAll('[data-story-fold]').forEach(d=>{d.open=storyFolds.has(d.dataset.storyFold);});
    }
    function timebar(){
      const shot=monitorTake();
      $('#pv-time').max=sequence.total(scene);$('#pv-time').value=sequence.globalTime(scene,clock);
      $('#pv-clock').textContent=sequence.globalTime(scene,clock).toFixed(2)+' / '+P.num(sequence.total(scene))+' s';
      $('#pv-format').textContent=scene.aspect+'  ·  '+(root.dataset.filmGap==='true'?'空场':shot.shot.name);
      const jump=$('#pv-jump-shot');if(jump.value!==shot.shot.id)jump.value=shot.shot.id;
      root.querySelectorAll('[data-cut]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.cut===shot?.shot.id)));
      segment();
      if(kind==='shots'&&selected!==shot.shot.id&&(selected||!shot.shot.locked)){choose('shots',shot.shot.id,false);panel();}
      else if($('#pv-inspector').dataset.take!==shot.shot.id&&(kind==='lights'||!$('#pv-inspector').contains(document.activeElement))){
        if(kind==='lights'&&!selectedObject())choose('lights',undefined,false);
        panel();
      }
    }
    function draw(){if(!alive)return;
      const locked=sceneLocked();
      if(root.dataset.sceneLocked!==String(locked)){
        root.dataset.sceneLocked=String(locked);
        for(const el of root.querySelectorAll('#pv-objects,[data-desk-page="sets"],[data-desk-page="motion"],#pv-segment,[data-library-add]'))el.inert=locked;
      }
      const point=sequence.activePoint(scene,clock);
      const gap=point?!point.span:!!sequence.current(scene)?.hidden;
      root.dataset.filmGap=String(gap);
      if(camera&&plan){
        const soloLight=solo&&L.list(scene,currentTake()).some(l=>l.id===solo)?solo:'';
        if(root.dataset.view==='camera'||root.dataset.planMonitor==='on'){
          sequence.draw(camera,$('#pv-camera'),scene,clock,{view:'camera',selected,bones,showRig:bones,rig:bones,soloLight});
          if(!gap)window.MomoFraming.overlay($('#pv-camera'),scene,clock,U.subtitleTrack,showGuides,captions.value!=='off');
        }
        const stageOptions=canvasEdit?.options();
        if(motionEdit?.active()&&stageOptions?.editor)stageOptions.editor.handles=[];
        if(root.dataset.view==='plan')plan.draw(scene,clock,{view:'plan',selected,...stageOptions});
      }
      timebar();if(kind==='shots')window.JJOptics.sync(root,scene,currentTake(),clock);canvasEdit?.sync();motionEdit?.sync();monitor?.frame();placement?.sync();room?.frame();floorAdd?.sync();stageTimeline?.sync();desktop?.sync?.();
    }
    function writePrompt(){
      const target=$('#shot-prompt');if(!target)return;
      const shot=currentTake(), span=T.bounds(scene,shot), block=shot.block||{};
      target.textContent=[block.place,block.action,block.line,block.sound,P.shotLine(scene,shot,span.index,span.start,span.end,false),
        window.JJStagePairs.describe(scene,shot),window.MomoStageAssignments.materialText(scene,shot)].filter(Boolean).join('\n');
    }
    function script(){
      writePrompt();

      const measured=[];let start=0;
      for(const s of scene.shots){
        const sides=[.001,.5,.999].map(t=>P.takeInfo(scene,s,start+t*s.duration));
        if(sides[0])measured.push(s.name+' · '+sides[0].actor+'的身体中心在起、中、末三个采样点分别为'+sides.map(v=>({left:'画左',center:'居中',right:'画右',out:'画外'})[v.side]).join('、')+'。');
        start+=s.duration;
      }
      if(L.list(scene,currentTake()).every(l=>l.power===0))measured.push('当前所有布置灯已关闭，可调高主光观察光向。');
      $('#pv-checks').innerHTML='<p class="pv-hint">按实际投影抽查人物身体中心。遮挡、视线与表演仍需回放判断。</p><ul>'+measured.map(v=>'<li>'+U.esc(v)+'</li>').join('')+'</ul>';
      $('#pv-title').textContent=sequence.current(scene)?.name||scene.title;
      $('#pv-undo').disabled=!undoStack.length;
    }
    function scheduleScript(){if(!scriptFrame)scriptFrame=requestAnimationFrame(()=>{scriptFrame=0;if(alive){script();}});}
    function watchEdited(key,base){
      if(playing)return;
      if(kind==='shots'&&base&&currentTake().id!==base.id)clock=T.bounds(scene,base).start;
      if(!['actors','props'].includes(kind)||!['x','z','endX','endZ','endYaw','yaw','pose','rig','endRig'].includes(key))return;
      const b=local?T.bounds(scene,editedTake()):{start:0,end:scene.duration};
      clock=key.startsWith('end')?Math.max(b.start,b.end-1/24):b.start;
    }
    function cuts(){
      const spans=T.spans(scene),many=spans.length>6;
      $('#pv-cuts').dataset.many=String(many);$('#pv-jump-wrap').hidden=!many;
      $('#pv-jump-shot').innerHTML=spans.map(b=>'<option value="'+U.esc(b.shot.id)+'">'+(b.index+1)+' · '+U.esc(b.shot.name)+'</option>').join('');
      $('#pv-cuts').innerHTML=spans.map(b=>{const s=b.shot,i=b.index;return '<button type="button" data-cut="'+U.esc(s.id)+'" style="flex-grow:'+Number(s.duration)+'" title="'+S.stamp(b.start)+' — '+S.stamp(b.end)+'"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+U.esc(s.name)+'</span><small>'+P.num(s.duration)+' s</small></button>';}).join('');
      if($('#pv-total')&&document.activeElement!==$('#pv-total'))$('#pv-total').value=scene.duration;
      $('#pv-runtime').textContent=scene.shots.length+' 镜 · 本场 '+P.num(scene.duration)+' 秒';
    }
    function panel(){const area=$('#pv-inspector');area.dataset.take=currentTake().id;area.innerHTML=C.inspector(U,shotScene(),info());
      $('[data-stage-scope]').value=local?'local':'base';
      window.MomoNativeStage.inspector($('#native-fields'),scene,selectedObject(),U.esc);}
    function captionNote(){
      const note=$('[data-caption-note]');note.textContent=U.subtitleTrack?.note||'';note.hidden=!note.textContent;
    }
    function format(){
      captionNote();
      showSize(scene.frameOptions?.shortEdge);
      captions.value=['off','burn'].includes(scene.frameOptions?.captions)?scene.frameOptions.captions:'preview';
      window.JJOptics.formatPreview($('#pv-camera'),$('.pv-screen'),$('#pv-aspect'),scene.aspect,size.value);
    }
    on(guides,'click',()=>{showGuides=!showGuides;guides.setAttribute('aria-pressed',String(showGuides));
      if(showGuides&&root.dataset.view!=='camera'&&root.dataset.planMonitor!=='on')$('button[data-plan-monitor]').click();
      else draw();});
    function refresh(){scene.duration=P.durationOf(scene);clock=P.clamp(clock,0,scene.duration);
      if(!selectedObject()||selectedObject().locked)choose(kind,undefined,false);
      format();panel();cuts();segment(true);root.querySelectorAll('[data-pv-scene]').forEach(t=>{t.value=scene[t.dataset.pvScene]||'';});script();draw();}
    function stop(){playing=false;if(frame)cancelAnimationFrame(frame);frame=0;const b=$('[data-pv="play"]');b.textContent='▶';b.setAttribute('aria-label','播放预演');}
    function play(until){
      if(playing){stop();return;}
      if(!sequence.total(scene)){U.toast('请先把场景拖到时间轴。');return;}
      if(sequence.globalTime(scene,clock)>=sequence.total(scene)-1/48)clockTo(0);
      playFrom=sequence.globalTime(scene,clock);startTime=performance.now();playing=true;
      $('[data-pv="play"]').textContent='Ⅱ';$('[data-pv="play"]').setAttribute('aria-label','暂停预演');
      const end=Number.isFinite(until)?Math.min(until,sequence.total(scene)):sequence.total(scene);
      const advance=now=>{if(!alive||!playing)return;const at=Math.min(end,playFrom+(now-startTime)/1000);clockTo(at);draw();if(at>=end)stop();else frame=requestAnimationFrame(advance);};
      frame=requestAnimationFrame(advance);
    }
    function commit(full=false){dirty();if(full)refresh();else{draw();scheduleScript();}updateSaved();}
    function titleFor(k){return (C.groupNames[k]||'对象');}
    function visibleSubject(shot){
      const at=T.bounds(scene,shot).start;
      return [shot.target,...scene.actors.map(o=>o.id),...scene.props.map(o=>o.id)].find(id=>id&&S.pointFor(scene,id,at)?.visible);
    }
    function applyStation(mode){
      const shot=selectedObject();if(kind!=='shots'||!shot||shot.locked)return;
      // Calculate in isolation so a missing partner or full key track leaves the shot intact.
      const draft=P.copy(shot);
      if(!S.placeCamera(scene,draft,mode)){U.toast(['two','reverse'].includes(mode)?'需要两位分开站立的出镜角色。':'当前镜头没有可取景的主体。');return;}
      const M=window.JJMotion,keys=M.track(shot,'shots',shot.id)||[],time=T.bounds(scene,shot).start;
      if(keys.length){
        const copy={...scene,shots:scene.shots.map(s=>s.id===shot.id?draft:s)},cam=window.JJPrevisRender.cameraAt(copy,time,true);
        const dx=cam.aimX-cam.x,dy=cam.aimY-cam.y,dz=cam.aimZ-cam.z;
        const fields={x:cam.x,y:cam.y,z:cam.z,yaw:Math.atan2(dx,dz)*180/Math.PI,pitch:Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI,roll:cam.roll,fov:cam.fov};
        const patch=Object.fromEntries(Object.entries(fields).filter(([k])=>keys.some(row=>Number.isFinite(row[k]))));
        if(Object.keys(patch).length&&!M.set(draft,'shots',draft.id,0,patch)){U.toast('镜头轨迹已满，无法更新起始关键帧。');return;}
      }
      stop();before();delete shot.trackingCarry;Object.assign(shot,draft);clock=time;commit(true);
    }
    function handleField(el,finish=false){
      const key=el.dataset.pvField,base=selectedObject();if(!key||!base||base.locked)return;
      const perTake=local&&['actors','props'].includes(kind)&&['x','z','endX','endZ','yaw','endYaw','pose'].includes(key);
      const shot=editedTake();
      const keyedField=({endX:'x',endZ:'z',endYaw:'yaw'})[key]||key;
      const auto=window.JJMotion.autoMode(shot,kind,base.id);
      if(auto===true&&['x','y','z','yaw','roll','fov'].includes(keyedField)&&el.type==='number'){
        if(finish&&el.value.trim()&&el.validity.valid&&Number.isFinite(el.valueAsNumber)){
          const M=window.JJMotion,u=M.uAt(scene,shot,clock),pose=M.pose(scene,kind,base.id,clock);
          if(Number.isFinite(pose?.[keyedField])&&Math.abs(pose[keyedField]-el.valueAsNumber)>.000001){
            if(M.setAuto(shot,kind,base.id,u,{[keyedField]:el.valueAsNumber},pose))commit(true);
            else U.toast('本镜关键帧已满。');
          }
        }
        return;
      }
      const object=perTake?S.stageRecord(shot,kind,base.id):base;
      let next=el.value;
      if(el.type==='number'||el.type==='range'){if(next===''||!Number.isFinite(Number(next)))return;next=P.value(next,Number(el.min),Number(el.max),object[key]);if(finish)el.value=next;}
      if(kind==='shots'&&['fov','focusMode','focusTarget','focusDistance','focusEndDistance','aperture'].includes(key))object.gateHeight=window.JJOptics.gate(object);
      const M=window.JJMotion,motion=(!perTake&&['actors','props'].includes(kind))?[]:M?.track(shot,kind,base.id)||[];
      if(motion.length&&el.type==='number'){
        const field=({endX:'x',endZ:'z',endYaw:'yaw'})[key]||key;
        if(['x','y','z','yaw','roll','fov'].includes(field)&&motion.some(k=>Number.isFinite(k[field]))){
          const u=perTake?(key.startsWith('end')?1:0):M.uAt(scene,shot,clock);
          if(!M.set(shot,kind,base.id,u,{[field]:next})){if(finish)U.toast('这一镜的关键帧已满，请先移除闲置帧。');return;}
          if(!playing)clock=M.timeAt(scene,shot,u);dirty();draw();scheduleScript();if(finish)updateSaved();return;
        }
      }
      if(el.type==='range')el.closest('label').querySelector('output').textContent=next;
      if(key==='name'&&finish){next=next.trim()||titleFor(kind);el.value=next;}
      if(key==='name'&&!next.trim()&&!finish)return;
      if(key==='model'&&kind==='actors'){const error=window.JJSets.modelChangeIssue(scene,base,next);if(error){U.toast(error);el.value=base.model;return;}}
      if(object[key]!==next){
        watchEdited(key,base);
        if(kind==='lights'&&['aimX','aimY','aimZ'].includes(key))delete object.aimTarget;
        if(kind==='shots'&&['focusDistance','focusMode','focusTarget'].includes(key))delete object.focusPoint;
        if(kind==='shots'&&['aimX','aimY','aimZ','target','travel','aimOffsetX','aimOffsetZ'].includes(key))delete object.trackingCarry;
        if(kind==='shots'&&['aimX','aimZ'].includes(key)){object.target='';delete object.aimTrack;}
        if(kind==='shots'&&key==='target'){
          if(object.focusMode==='target'&&object.focusTarget===object.target&&next)object.focusTarget=next;
          object.aimTrack=!!next;
        }
        if(kind==='actors'&&!perTake&&['x','z'].includes(key)){
          const end=key==='x'?'endX':'endZ';
          if(object[end]===object[key]){object[end]=next;const pair=root.querySelector('[data-pv-field="'+end+'"]');if(pair)pair.value=next;}
        }
        if(key==='kind'&&kind==='lights')window.JJOptics.changeLamp(object,next,P.labels.lights);
        else if(key==='move'){
          if(next==='follow'){
            const id=visibleSubject(object);
            if(!id){el.value=object.move;U.toast('跟拍需要一个出镜主体。');return;}
            object.target=id;object.aimTrack=true;
          }
          P.useMove(object,next);
        }
        else if(key==='kind'&&kind==='props'){if(object.name===P.labels.props[object.kind])object.name=P.labels.props[next];object.kind=next;[object.w,object.h,object.d]=P.shape[next];}
        else if(key==='duration'){const available=T.maxSeconds-(T.duration(scene)-object.duration);
          object.duration=Math.max(1,Math.round(Math.min(next,available)*24))/24;if(finish)el.value=P.num(object.duration);}
        else if(key==='focusMode'){object.focusMode=next;if(next==='target'&&!object.focusTarget)object.focusTarget=object.target||scene.actors[0]?.id||scene.props[0]?.id||'';}
        else object[key]=next;
        dirty();clock=P.clamp(clock,0,scene.duration);if(['name','duration'].includes(key))cuts();draw();scheduleScript();
      }
      if(finish){updateSaved();if(['move','target','kind','name','model','focusMode'].includes(key))panel();
        if(['duration','name'].includes(key))segment(true);}
    }
    async function exportMovie(){
      if(encoder)return;
      motionEdit?.finish?.();updateSaved();stop();releaseVideo();
      const snapshot=P.copy(scene),shot=currentTake(),scope=$('#export-range').value,occurrence=sequence.activePoint(scene,clock)?.span?.clipId;
      const controller=new AbortController();encoder=controller;
      const status=$('#pv-export-status');
      $('#pv-export').disabled=true;$('#export-range').disabled=true;$('#pv-cancel').hidden=false;
      root.classList.add('pv-encoding');
      try{
        const activeSegment=shot.momoSegment;
        const subtitles=U.subtitleTrack;
        const film=sequence.exportFrames(snapshot,scope,shot,captions.value==='burn'?(surface,set,t)=>window.MomoFraming.overlay(surface,set,t,subtitles,false,true):undefined,occurrence);
        if(!film.duration)throw Error(scope==='film'?'请先把场景拖到时间轴。':'所选范围内没有已排入且可见的镜头。');
        const duration=film.duration;
        const dimensions=window.JJOptics.dimensions(snapshot.aspect,size.value);let renderer;
        try{
          resource=await window.JJPrevisExport.encode({...dimensions,fps:24,duration,signal:controller.signal,
            onProgress:(p,format)=>{if(alive)status.textContent=(format==='avc'?'H.264':'VP9')+' · '+Math.round(p*100)+'%';},
            renderFrame(t,canvas){
              renderer??=window.JJPrevisRender.create(canvas);film.draw(renderer,canvas,t);
            }});
        }finally{renderer?.dispose();}
        if(!alive||controller.signal.aborted)return;
        const blob=resource,save=$('#pv-save');
        save.hidden=false;save.onclick=()=>U.saveMovie(blob).catch(e=>U.toast(e.message));
        status.textContent='已编码 '+P.num(duration)+' 秒 · 24 fps';
        const id=scope==='film'?undefined:activeSegment;
        try{await U.collectMovie(blob,id);if(alive)status.textContent+=' · 已入资产库'+(id?'并绑定片段':'');}
        catch(e){if(alive)status.textContent+=' · 入库失败：'+e.message+'，仍可另存';}
      }catch(e){if(alive)status.textContent=controller.signal.aborted?'已取消':e.message;}
      finally{encoder=null;if(alive){$('#pv-export').disabled=false;$('#export-range').disabled=false;$('#pv-cancel').hidden=true;root.classList.remove('pv-encoding');}}
    }
    let dropEntry,dropScene,dropTime,resolveDrop;
    floorAdd=window.MomoCatalogPlacement.mount(root,{
      get:()=>({...state(),eye:room?.eye(),top:plan?.view()}),
      signal:abort.signal,
      point(view,x,y,w,h,entry){
        if(entry!==dropEntry||scene!==dropScene||clock!==dropTime){
          resolveDrop=window.MomoStageSupport.placement(scene,clock,entry);
          dropEntry=entry;dropScene=scene;dropTime=clock;
        }
        if(view==='plan')return resolveDrop(plan.world(x,y));
        const eye=room?.eye();return eye&&resolveDrop(null,window.JJPrevisRender.ray(eye,x/w,y/h,w/h));
      },
      commit(entry,p){
        if(encoder)return;
        const priorKind=kind;kind=entry.kind;addKinds[kind]=entry.type;
        if(changeObject('add',{...p,pose:entry.pose,placeOnFloor:true})===false)kind=priorKind;
      },
      notice:message=>U.toast(message)
    });
    function changeObject(a,where){
      if(sceneLocked())return false;
      if(a!=='add'){const warning=window.JJProductionUI.protect(scene,a,selected);if(warning){U.toast(warning);return false;}}
      before();stop();
      if(a==='add'){
        const seq=scene[kind];if(P.templateCount(seq,kind)>=limit[kind]&&!(kind==='lights'&&currentTake().lighting&&P.templateCount(L.list(scene,currentTake()),kind)<6)){U.toast(titleFor(kind)+'最多 '+limit[kind]+' 个');return false;}
        if(kind==='shots'){const shot=T.addShot(scene,currentTake());if(!shot){U.toast('已达到时长上限。');return false;}delete shot.locked;if(where){shot.x=+P.clamp(where.x,-40,40).toFixed(2);shot.z=+P.clamp(where.z,-40,40).toFixed(2);}choose('shots',shot.id);commit(true);return;}
        const selectKind=addKinds[kind];
        const obj=kind==='actors'?P.actor(seq.length,selectKind):kind==='props'?P.prop(selectKind,.5+seq.length%3,1.35):kind==='lights'?P.light(selectKind):P.shot(seq.length);
        if(kind==='props'||kind==='lights'){const base=obj.name;let i=2;while(seq.some(o=>o.name===obj.name))obj.name=base+' '+i++;}
        if(kind==='actors'){obj.model=selectKind||'adult';const type=S.models[obj.model];const free=P.names.map(n=>(obj.model==='adult'?'演员':type)+n).find(n=>!seq.some(o=>o.name===n));if(free)obj.name=free;}
        if(where){const coordinate=v=>where.contactY!=null?P.clamp(v,-40,40):Math.round(P.clamp(v,-40,40)*20)/20;
          obj.x=coordinate(where.x);obj.z=coordinate(where.z);if(kind==='actors'){obj.endX=obj.x;obj.endZ=obj.z;}}
        const localAppearance=local&&['actors','props'].includes(kind);
        if(localAppearance)obj.visible=false;
        if(kind==='lights'){
          if(!L.add(scene,currentTake(),obj)){U.toast('全片六个灯位均已占用。可调整当前镜头的一盏灯。');return false;}
        }else seq.push(obj);
        if(where?.pose&&kind==='actors')obj.pose=where.pose;
        if(where?.placeOnFloor&&['actors','props'].includes(kind)){
          const ground=where.contactY??(scene.groundY||0);
          const bottom=window.JJPrevisRender.lowestPoint?.(scene,kind,obj,clock)??((obj.y||0)-(obj.kind==='platform'?(obj.h||0):0));
          obj.y=(obj.y||0)+ground-bottom;
        }
        if(localAppearance)S.shotVisibility(scene,currentTake(),kind,obj,true);
        choose(kind,obj.id);
      }else if(a==='remove'){
        if(kind==='shots'&&scene.shots.length===1)return;
        const o=selectedObject();if(!o)return;
        if(kind==='lights'&&L.remove(scene,currentTake(),o.id)){
          if(solo===o.id){solo='';$('#pv-viewport-note').textContent='';}
          choose('lights',undefined,false);commit(true);return true;
        }
        if(['actors','props'].includes(kind))scene.shots.forEach(s=>{
          if(s.target===o.id){delete s.trackingCarry;s.target='';s.aimX=o.x;s.aimZ=o.z;}
          if(s.focusTarget===o.id){s.focusTarget='';s.focusMode='deep';}
          if(s.focusEndTarget===o.id)s.focusEndTarget='';
          const group=s.block?.[kind==='actors'?'cast':'props'];if(group)delete group[o.id];
        });
        if(kind==='actors'||kind==='props')window.JJSets.dropActor(scene,o.id);
        if(kind!=='shots')window.JJMotion?.dropObject(scene,kind,o.id);
        if(scene.bindings?.rows)scene.bindings.rows=scene.bindings.rows.filter(r=>r.owner!==o.id&&r.shotId!==o.id);
        scene.lights.forEach(l=>{if(l.aimTarget===o.id)delete l.aimTarget;});L.dropTarget(scene,o.id);
        if(kind==='lights')for(const s of scene.shots)if(s.lighting)delete s.lighting.lamps[o.id];
        if(solo===o.id){solo='';$('#pv-viewport-note').textContent='';}
        scene[kind]=scene[kind].filter(x=>x.id!==o.id);clock=P.clamp(clock,0,T.duration(scene));choose(scene[kind].length?kind:'shots');
      }else{
        const list=scene.shots,i=list.findIndex(s=>s.id===selected),j=i+(a==='earlier'?-1:1);
        if(i<0||j<0||j>=list.length||list[j].locked)return false;
        [list[i],list[j]]=[list[j],list[i]];choose('shots',selected);
      }
      commit(true);
    }
    on(root,'click',e=>{
      const control=e.target.closest('button');
      if(sceneLocked()&&control){
        const action=control.dataset.pv;
        if(control.matches('[data-library-add],[data-lock-id],[data-pair],[data-native-bone-key],[data-restore-script]')||
           action&&!['undo','export','cancel','play','frame-back','frame-next','prev-shot','next-shot','copy-shot','solo','shot-package','studio'].includes(action))return;
      }
      if(control&&encoder&&control.dataset.pv!=='cancel')return;
      if(control?.hasAttribute('data-performance-open')){
        if(sceneLocked()||motionEdit?.busy()||canvasEdit?.busy()||room?.busy()){U.toast('请先结束当前编辑并解锁场景。');return;}
        const shot=currentTake(),actors=scene.actors.filter(a=>!a.locked&&!a.stageHidden&&!window.JJSets.isAnimal(a.model)&&shot.block?.cast?.[a.id]?.visible!==false);
        if(!actors.length||shot.locked){U.toast(shot.locked?'请先解锁当前机位。':'请先添加一名可见且未锁定的演员。');return;}
        stop();
        const takeId=shot.id,original=scene;
        window.MomoPerformancePicker.open(root,{actors,selected,shot,presets:window.MomoStagePerformance.list(),
          customCamera:window.JJMotion.track(shot,'shots',takeId).length>0||!!(shot.move&&shot.move!=='locked')||
            scene.nativeCameras?.some(c=>c.id===shot.nativeCameraId&&c.motion?.length),
          apply(actorId,presetId,useCamera){
            if(original!==scene||currentTake().id!==takeId||sceneLocked())return {ok:false,message:'当前镜头已改变，请重新选择。'};
            const take=P.copy(shot),next={...scene,shots:scene.shots.map(s=>s===shot?take:s)};
            const result=window.MomoStagePerformance.apply(next,take,actorId,presetId,{camera:useCamera});
            if(!result.ok)return result;
            const at=sequence.globalTime(scene,clock);
            const point=sequence.locate(scene,at),row=point.span;
            const run=row&&row.id===(sequence.current(scene)?.id??row.id)&&sequence.cameraRuns(row).find(r=>r.ref===takeId&&point.local>=r.from&&point.local<r.to);
            before();scene=sequence.retain(scene,next);U.s.previs=scene;local=true;
            if(run)clockTo(row.startSeconds+run.from/sequence.FPS);
            choose('actors',actorId,false);commit(true);
            $('[data-stage-view="camera"]').click();
            if(run){
              play(row.startSeconds+(run.to-1)/sequence.FPS);
              if(result.message.includes('请复核'))U.toast(result.message);
            }
            else U.toast('动作已应用。将本镜排入时间轴即可播放。');
            return result;
          }});
        return;
      }
      if(control?.hasAttribute('data-restore-script')){try{U.rebuild();}catch(e){U.toast(e.message);}return;}
      if(control?.hasAttribute('data-native-bone-key')){
        const o=selectedObject(),e=o?.nativeEntity;if(!e||o.locked)return;
        before();e.skeletal??={};const time=Math.round(clock*24)/24;
        e.skeletal.keys=[...(e.skeletal.keys||[]).filter(k=>Math.abs(k.time-time)>1/48),{time,bones:structuredClone(e.skeletal.bones||{})}].sort((a,b)=>a.time-b.time);
        dirty();updateSaved();draw();U.toast('骨骼帧已记录');return;
      }
      if(control?.matches('[data-still-export],[data-still-generate]')){
        const generate=control.hasAttribute('data-still-generate'),type=$('[data-still-pass]');
        const mode=generate?'image':type.value,label=generate?'站位图':type.selectedOptions[0].textContent;
        const canvas=document.createElement('canvas'),{width,height}=window.JJOptics.dimensions(scene.aspect,size.value);
        canvas.width=width;canvas.height=height;
        const palette=new Map([...scene.actors,...scene.props].map((o,i)=>[o.id,'#'+((0x5186ad+i*0x5139a7)&0xffffff).toString(16).padStart(6,'0')]));
        const renderer=window.JJPrevisRender.create(canvas);control.disabled=true;
        try{
          sequence.draw(renderer,canvas,scene,clock,{view:'camera',pass:mode==='labels'?palette:mode==='depth'?'depth':null});
          const shot=currentTake(),format=generate?'png':$('[data-still-format]').value;
          const prompt=generate?['按参考图中的人物姿势、朝向、站位和遮挡关系生成完整场景，保留机位、景别与构图。',
            shot.block?.place,shot.block?.action,window.JJStagePairs.describe(scene,shot),window.MomoStageAssignments.materialText(scene,shot)].filter(Boolean).join('\n'):undefined;
          U.collectStill(canvas.toDataURL('image/'+format,.95),label,generate?'generate':$('[data-still-destination]').value,shot.momoSegment,prompt,scene.aspect)
            .then(message=>U.toast(message||label+'已保存')).catch(e=>U.toast(e.message)).finally(()=>{control.disabled=false;});
        }catch(e){U.toast(e.message);control.disabled=false;}finally{renderer.dispose();}
        return;
      }
      
      if(control?.hasAttribute('data-library-add')){
        floorAdd.cancel();library=window.JJProductionUI.openLibrary(U,{add:(k,type,pose)=>{
          stop();motionEdit?.close?.();
          if(root.dataset.view==='camera')$('[data-stage-view="room"]').click();
          const label=pose?P.labels.pose[pose]:({props:P.labels.props,actors:P.labels.models,lights:P.labels.lights,shots:{camera:'摄影机'}})[k][type];
          floorAdd.arm({kind:k,type,pose,label});
        }});return;
      }
      if(control?.dataset.hideId){
        const obj=P.selectObject(scene,control.dataset.hideId)?.obj;if(!obj||obj.locked||sceneLocked())return;
        stop();motionEdit?.finish?.();before();
        if(obj.stageHidden)delete obj.stageHidden;else obj.stageHidden=true;
        commit(true);return;
      }
      if(control?.dataset.lockId){
        const obj=P.selectObject(scene,control.dataset.lockId)?.obj;if(!obj)return;
        stop();motionEdit?.finish?.();before();if(obj.locked)delete obj.locked;else obj.locked=true;
        if(selected===obj.id&&obj.locked)choose(kind,undefined,false);
        folds.add('layers');commit(true);return;
      }
      if(control?.dataset.layerSelect){const f=P.selectObject(scene,control.dataset.layerSelect);if(f&&!f.obj.locked)pick(f.key,f.obj.id);return;}
      if(control?.dataset.pair){
        const shot=currentTake();if(!selectedObject()||selectedObject().locked||shot.locked){U.toast('请先解锁当前对象与机位。');return;}
        stop();before();const out=window.JJSets.applyEditor(root,scene,shot,selected,control.dataset.pair,control.dataset.pairId);
        if(out.ok){if(Number.isFinite(out.time))clock=out.time;folds.add('pairs');commit(true);}U.toast(out.message);return;
      }
      if(control?.hasAttribute('data-motion-open'))room?.active(false);
      const jump=e.target.closest('[data-pv-jump]');if(jump){e.preventDefault();document.getElementById(jump.dataset.pvJump)?.scrollIntoView({block:'start'});return;}
      const cut=e.target.closest('[data-cut]');if(cut&&!encoder){stop();choose('shots',cut.dataset.cut);panel();segment(true);draw();return;}
      const b=e.target.closest('[data-pv]');if(!b)return;
      const a=b.dataset.pv;if(encoder&&a!=='cancel')return;
      if(['studio','export','shot-package','play','split','duplicate','new-take','prev-shot','next-shot','station','undo'].includes(a))motionEdit?.finish?.();
      if(a==='play')play();
      else if(a==='place'){kind=b.dataset.key;addKinds.props='box';addKinds.lights='key';panel();changeObject('add');}
      else if(a==='add-selected'){
        const [key,type]=$('#pv-add-choice').value.split('/');if(!C.groupNames[key])return;
        kind=key;if(key!=='shots')addKinds[key]=type;changeObject('add');
      }else if(a==='prev-shot'||a==='next-shot'){
        const current=T.shotAt(scene,clock).index,next=scene.shots[current+(a==='prev-shot'?-1:1)];
        if(next){
          stop();clock=T.bounds(scene,next).start;
          if(kind==='shots')choose('shots',next.id,false);
          panel();segment(true);draw();
          const nextButton=root.querySelector('[data-pv="'+a+'"]');
          if(nextButton&&!nextButton.disabled)nextButton.focus({preventScroll:true});
        }
      }

      else if(['add','remove','earlier','later'].includes(a))changeObject(a);
      else if(a==='undo'&&undoStack.length){stop();while(undoStack.at(-1)===JSON.stringify(scene))undoStack.pop();if(undoStack.length){scene=JSON.parse(undoStack.pop());U.s.previs=scene;commit(true);}else script();}
      else if(a==='copy-shot'){navigator.clipboard.writeText($('#shot-prompt').textContent).then(()=>U.toast('已复制本镜提示词'),()=>U.toast('请选中提示词复制'));}
      else if(a==='export')exportMovie();
      else if(a==='cancel')encoder?.abort();
      else if(a==='library-set'){const key=$('#pd-set').value,shot=currentTake();if(!key){$('#pd-set').focus();return;}if(shot.locked){U.toast('请先解锁这个机位。');return;}stop();before();if(!S.arrangeSet(scene,shot,key)){U.toast('检查剩余道具位，以及当前和下一镜的锁定状态。');return;}const initial=P.shot();
        if(!shot.target&&['x','y','z','aimX','aimY','aimZ','fov','roll'].every(k=>shot[k]===initial[k]))window.JJSets.establish(shot,key);
        commit(true);const out=$('#pv-built');out.hidden=false;out.textContent='已为「'+shot.name+'」布置'+S.setNames[key]+'，可继续拖动或绑定素材。';}
      else if(a==='arrange-set'){
        stop();before();const s=scene.shots.find(s=>s.id===$('#pv-segment').dataset.take)||currentTake();
        if(!S.arrangeSet(scene,s,$('#pv-set-preset').value)){U.toast('道具位已满，可以先移出闲置布景。');return;}
        local=true;clock=T.bounds(scene,s).start;commit(true);U.toast('已更换本段实景布置。');
      }else if(a==='apply-score'){
        const status=$('#pv-score-status');try{const next=S.scoreScene(scene,$('#pv-score-input').value,$('#pv-score-sets').checked);
          stop();before();scene=sequence.retain(scene,next);U.s.previs=scene;clock=0;local=true;choose('shots');commit(true);status.textContent='已排好 '+scene.shots.length+' 段，共 '+P.num(scene.duration)+' 秒。';}
        catch(err){status.textContent=err.message;}
      }
      else if(a==='frame-back'||a==='frame-next'){stop();clock=P.clamp((S.toFrame(clock)+(a==='frame-back'?-1:1))/24,0,scene.duration);draw();}
      else if(['split','duplicate','new-take'].includes(a)){
        stop();before();const s=currentTake();
        const added=a==='split'?T.split(scene,clock):a==='duplicate'?T.duplicateShot(scene,s):T.addShot(scene,s);
        if(!added){U.toast(a==='split'?'在镜头内部选一帧再拆段，并预留一个镜头位。':'已达到镜头或时长上限。');return;}
        choose('shots',added.id);commit(true);
      }else if(a==='aim-pick'){
        stop();const s=kind==='shots'&&selectedObject()?selectedObject():currentTake();if(s.locked){U.toast('这个机位已锁定。');return;}choose('shots',s.id);picking=!picking;
        b.setAttribute('aria-pressed',String(picking));$('#pv-camera').classList.toggle('pv-picking',picking);
        $('#pv-viewport-note').textContent=picking?'点取景画面中要作为中心的位置。':'';panel();draw();
      }else if(['eyes','reverse','two'].includes(a)){applyStation(a);
      }else if(a==='subject-focus'){
        const shot=selectedObject();if(kind!=='shots'||!shot||shot.locked)return;
        const id=visibleSubject(shot),enabled=b.getAttribute('aria-pressed')==='true';
        if(!enabled&&!id){U.toast('当前镜头没有可跟焦的主体。');return;}
        stop();before();shot.gateHeight=window.JJOptics.gate(shot);
        delete shot.focusPoint;delete shot.focusEndTarget;delete shot.focusEndDistance;
        shot.focusMode=enabled?'deep':'target';
        if(!enabled){shot.target=id;shot.aimTrack=true;shot.focusTarget=id;}
        commit(true);
      }else if(a==='solo'){solo=solo===selected?'':selected;$('#pv-viewport-note').textContent=solo?'监看单灯；导出使用全场灯光。':'';panel();draw();}
      else if(a==='lightset'){before();if(!S.lightSet(scene,currentTake(),b.dataset.preset)){U.toast('布光方案需要主光、补光与轮廓光各一个灯位。');return;}solo='';$('#pv-viewport-note').textContent='';commit(true);}
      else if(a==='rig-reset'){before();const base=selectedObject();const obj=local?S.stageRecord(editedTake(),kind,base.id):base;
        obj[local&&rigEnd?'endRig':'rig']=Object.fromEntries(Object.keys(S.joints).map(k=>[k,0]));commit(true);}
      else if(a==='reset-block'){before();const group=editedTake().block?.[kind==='actors'?'cast':'props'];if(group){delete group[selected];commit(true);}}
    });
    on($('#pv-camera'),'pointerup',e=>{
      if(!picking||encoder||sceneLocked()||currentTake().locked)return;
      const canvas=e.currentTarget,rect=canvas.getBoundingClientRect(),s=currentTake();
      const point=window.JJPrevisRender.aimPoint(scene,clock,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,canvas.width/canvas.height);
      before();delete s.trackingCarry;Object.assign(s,{target:'',aimTrack:false,aimOffsetX:0,aimOffsetZ:0,aimX:+point.x.toFixed(3),aimY:+point.y.toFixed(3),aimZ:+point.z.toFixed(3)});
      picking=false;canvas.classList.remove('pv-picking');$('[data-pv="aim-pick"]').setAttribute('aria-pressed','false');
      $('#pv-viewport-note').textContent='已将所选位置设为起幅构图中心。';commit(true);
    });
    on($('#pv-jump-shot'),'change',e=>{if(encoder)return;stop();choose('shots',e.target.value);panel();segment(true);draw();});
    on(root,'click',e=>{if(e.target.closest('[data-pv="open-script"]')){stop();updateSaved();U.openScript?.(currentTake().momoSegment);}});
    function addBuiltScene(draft,label){
      stop();before();
      const schedule=sequence.describeFilm(scene).length===0;
      const names=new Set(sequence.library(scene).map(row=>row.name));
      const title=(label||draft.title||'新场景').split(/[，。；\n]/)[0].trim().slice(0,28)||'新场景';
      let name=title;
      for(let n=2;names.has(name);n++)name=title+' '+n;
      const aspect=scene.aspect,format=scene.frameOptions,source=scene.momoSource;
      const next=sequence.addScene(scene,{schedule:false}),row=sequence.current(next);
      row.name=name;
      scene={...draft,aspect,frameOptions:format,momoSource:source,title:name,stageSequence:next.stageSequence};
      if(schedule)sequence.setSceneClip(scene,row.id,0,Math.max(1,Math.round(T.duration(scene)*T.FPS)));
      sequence.forget(scene);U.s.previs=scene;clock=0;local=true;solo='';picking=false;
      choose('shots',undefined,false);commit(true);
    }
    on($('#pv-build'),'submit',e=>{
      if(sceneLocked()){e.preventDefault();return;}
      e.preventDefault();if(encoder)return;
      const words=$('#pv-keywords').value.trim();if(!words){$('#pv-keywords').focus();return;}

      motionEdit?.finish?.();const built=window.JJSets.build(words);window.MomoNativeStage.keepProjectObjects(scene,built.scene);
      addBuiltScene(built.scene,built.scene.title&&built.scene.title!=='自由布景'?built.scene.title:words);
      const m=$('#pv-built');m.hidden=false;m.textContent='已搭建「'+scene.title+'」，'+scene.actors.length+' 位角色、'+scene.props.length+' 件布景、'+scene.lights.length+' 盏灯。'+[...built.matched,...built.notes].join(' · ');
    });
    on(root,'focusin',e=>{if(e.target.matches('[data-optics],[data-pv-field],[data-pv-scene],[data-shot-field],[data-block],[data-rig],[data-light-global],#pv-in,#pv-out,#pv-total,#pv-aspect,#pv-framing,#pv-light-actor,#pv-visible')){before();if(playing&&!$('#pv-onair').checked)stop();}});
    root.addEventListener('toggle',e=>{
      const el=e.target;if(!el.isConnected)return;
      const key=el.dataset.objectFold||el.dataset.storyFold;if(!key)return;
      const group=el.dataset.objectFold?folds:storyFolds;
      if(el.open)group.add(key);else group.delete(key);
    },{capture:true,signal:abort.signal});
    on(root,'input',e=>{
      const el=e.target;
      if(encoder)return;
      if(el.id==='pv-time'){stop();clockTo(Math.round(+el.value*24)/24);draw();return;}
      if(sceneLocked())return;
      if(el.dataset.pvField&&!el.matches('select'))handleField(el);
      if(el.dataset.shotField==='name'&&el.value.trim()){editedSegment().name=el.value.trim();dirty();cuts();scheduleScript();}
      if(el.dataset.pvScene){scene[el.dataset.pvScene]=el.value;dirty();scheduleScript();}
      if(el.dataset.block){const s=scene.shots.find(s=>s.id===$('#pv-segment').dataset.take)||currentTake();s.block??={};s.block[el.dataset.block]=el.value;dirty();scheduleScript();}
      if(el.dataset.rig){const base=selectedObject(),obj=local?S.stageRecord(editedTake(),kind,base.id):base;
        const key=local&&rigEnd?'endRig':'rig';watchEdited(key,base);obj[key]??={};obj[key][el.dataset.rig]=Number(el.value);el.closest('label').querySelector('output').textContent=el.value;dirty();draw();scheduleScript();}
      if(el.dataset.pvFx){
        const sh=editedSegment(),f=sh.block?.vfx;if(!f||el.value==='')return;
        const key=el.dataset.pvFx,step=1/(Math.round(sh.duration*24)||1),n=Number(el.value);
        if(!Number.isFinite(n))return;
        if(key==='strength'){f.strength=P.clamp(n,0,1);el.parentElement.querySelector('output').textContent=f.strength;}
        else if(key==='from')f.from=P.clamp(Math.round(n*24)/24/sh.duration,0,Math.max(0,f.to-step));else f.to=P.clamp(Math.round(n*24)/24/sh.duration,Math.min(1,f.from+step),1);
        if(key!=='strength'){delete f.phaseFrom;delete f.phaseTo;}
        previewFX(sh);dirty();draw();scheduleScript();
      }
      if(el.dataset.lightGlobal){const group=editedTake().lighting||scene;group.ambient=Number(el.value);el.closest('label').querySelector('output').textContent=el.value;dirty();draw();scheduleScript();}
    });
    function editedSegment(){return scene.shots.find(s=>s.id===$('#pv-segment').dataset.take)||currentTake();}
    function previewFX(sh){if(playing)return;const b=T.bounds(scene,sh),f=sh.block?.vfx;if(f)clock=P.clamp(b.start+sh.duration*(f.kind==='flash'?f.from:(f.from+f.to)/2),b.start,b.end-1/24);}
    on(root,'change',e=>{
      const el=e.target;if(encoder)return;
      if(sceneLocked()&&!el.matches('#pv-aspect'))return;
      if(el.matches('[data-native-file]')&&el.files?.[0]){
        const file=el.files[0];el.value='';const previous=scene;
        window.MomoNativeModels.importFile(file).then(entity=>{if(!alive||encoder||sceneLocked()||scene!==previous)return;
          before();const added=window.MomoNativeStage.addObject(scene,entity);scene.nativeImported=true;
          choose(added.kind,added.id);commit(true);
        }).catch(err=>U.toast(err.message));return;
      }
      if(el.matches('[data-native-camera]')){
        const cam=scene.nativeCameras?.find(e=>e.id===el.value);
        if(cam&&!currentTake().locked){before();Object.assign(currentTake(),window.MomoNativeStage.camera(cam),{nativeCameraId:cam.id});commit(true);}return;
      }
      if(el.matches('[data-native-bone],[data-native-angle],[data-native-clip]')){
        const o=selectedObject(),e=o?.nativeEntity;if(!e||o.locked)return;
        const bone=$('[data-native-bone]')?.value,angles=(e.skeletal?.bones?.[bone]||[0,0,0]).slice();
        if(el.matches('[data-native-bone]')){root.querySelectorAll('[data-native-angle]').forEach(i=>i.value=angles[+i.dataset.nativeAngle]);return;}
        if(el.matches('[data-native-angle]')&&!Number.isFinite(el.valueAsNumber))return;
        before();e.skeletal??={};
        if(el.hasAttribute('data-native-clip'))e.skeletal.clip=el.value;
        else{angles[+el.dataset.nativeAngle]=el.valueAsNumber;e.skeletal.bones={...e.skeletal.bones,[bone]:angles};}
        dirty();updateSaved();draw();return;
      }
      if(el.matches('[data-native-field],[data-native-pose]')){
        const o=selectedObject(),e=o?.nativeEntity;if(!e||o.locked)return;
        if(el.hasAttribute('data-native-pose')){const preset=window.MomoNativeModels.poses.find(p=>p.key===el.value);if(!preset)return;before();e.pose=structuredClone(preset.pose);}
        else{const axis=Number(el.dataset.axis),value=el.valueAsNumber,key=el.dataset.nativeField;if(!Number.isFinite(value)||key==='scale3'&&value<=0)return;
          before();const v=e[key]??(key==='scale3'?[1,1,1]:[0,-o.yaw,0]);e[key]=v.map((n,i)=>i===axis?value:n);if(key==='rotDeg'&&axis===1)o.yaw=-value;}
        commit(true);return;
      }
      if(el.dataset.optics){
        if(kind!=='shots'||!selected||currentTake().locked||encoder)return;
        const result=window.JJOptics.apply(scene,currentTake(),clock,el);
        if(result?.custom){const control=$('[data-optics="mm"]');const detail=control?.closest('details');if(detail)detail.open=true;control?.focus();control?.select();return;}
        if(result?.changed){stop();if(Number.isFinite(result.seek))clock=result.seek;commit(true);}
        else{if(result?.full)U.toast('此镜头的关键帧已满。');panel();draw();}
        return;
      }
      if(el.dataset.pvField){handleField(el,true);return;}
      if(el.id==='pv-fx-kind'){before();const sh=editedSegment();sh.block??={};
        if(el.value){sh.block.vfx={kind:el.value,from:0,to:1,strength:.65};previewFX(sh);}else delete sh.block.vfx;
        const details=el.closest('details');commit(true);const replacement=$('#pv-fx-kind')?.closest('details');if(replacement)replacement.open=true;return;}
      if(el.dataset.pvFx){const sh=editedSegment(),key=el.dataset.pvFx;if(key!=='strength'&&sh.block?.vfx)el.value=P.num(sh.block.vfx[key]*sh.duration);updateSaved();return;}
      if(el.dataset.pvScene){updateSaved();return;}
      if(el.dataset.block||el.dataset.rig||el.dataset.lightGlobal){updateSaved();return;}
      if(el.dataset.shotField){
        const shot=editedSegment(),b=T.bounds(scene,shot);
        if(el.dataset.shotField==='name'){shot.name=el.value.trim()||('镜头 '+(b.index+1));el.value=shot.name;commit(true);}
        else{
          const seconds=Number(el.value),frames=Math.round(seconds*T.FPS),max=Math.min(T.maxShotSeconds,T.maxSeconds-(T.duration(scene)-shot.duration));
          if(!el.value.trim()||!Number.isFinite(frames)||frames<1||frames>Math.round(max*T.FPS)){el.value=P.num(shot.duration);U.toast('本镜至少一帧，最多 '+P.num(max)+' 秒。');return;}
          stop();shot.duration=frames/T.FPS;clock=P.clamp(clock,b.start,b.start+(frames-1)/T.FPS);commit(true);
        }return;
      }
      if(el.id==='pv-object'){const next=P.selectObject(scene,el.value);if(next){stop();motionEdit?.finish?.();choose(next.key,next.obj.id);panel();draw();}}
      else if(el.id==='pv-scope'||el.matches('[data-stage-scope]')){local=el.value==='local';panel();}
      else if(el.id==='pv-bones'){bones=el.checked;draw();}
      else if(el.id==='pv-rig-end'){rigEnd=el.value==='end';folds.add('detail');stop();const b=T.bounds(scene,editedTake());clock=rigEnd?Math.max(b.start,b.end-1/24):b.start;panel();draw();}
      else if(el.id==='pv-visible'){const obj=selectedObject();if(obj){S.shotVisibility(scene,editedTake(),kind,obj,el.checked);commit(true);}}
      else if(['pv-total','pv-in','pv-out'].includes(el.id)){
        stop();const n=Number(el.value),take=scene.shots.find(s=>s.id===$('#pv-segment').dataset.take)||currentTake();
        const idx=scene.shots.indexOf(take),edge=el.id==='pv-in'?idx-1:idx;
        const lo=edge>=0?T.bounds(scene,edge).start:0,hi=edge+1<scene.shots.length?T.bounds(scene,edge+1).end:scene.duration;
        const f=Math.round(n*24),ok=el.value.trim()!==''&&Number.isFinite(n)&&(el.id==='pv-total'?
          f>=scene.shots.length&&n<=Number(el.max)&&T.resize(scene,n):
          f>S.toFrame(lo)&&f<S.toFrame(hi)&&T.moveCut(scene,edge,n));
        if(!ok){U.toast('时间需落在相邻切点之间，每段至少留一帧。');}
        clock=T.bounds(scene,take).start;el.blur();if(ok)commit(true);else refresh();
      }
      else if(el.id==='pv-aspect'||el===size||el===captions){updateFormat();}
      else if(el.matches('[data-camera-station]')&&el.value){const mode=el.value;el.value='';applyStation(mode);}
      else if(el.id==='pv-framing'&&el.value){P.frameScene(scene,selectedObject(),el.value);commit(true);}
      else if(el.id==='pv-light-actor'){const o=selectedObject(),p=S.pointFor(scene,el.value,clock);if(p)Object.assign(o,{aimX:p.x,aimY:p.y,aimZ:p.z,aimTarget:el.value});else delete o.aimTarget;commit(true);}
    });
    const seek=time=>{stop();clock=P.clamp(time,0,scene.duration);panel();draw();};
    const pick=(key,id,seekShot=true)=>{stop();choose(key,id,seekShot);panel();draw();};
    const state=()=>({scene,kind,selected,clock,filmTime:sequence.globalTime(scene,clock),clipId:sequence.activePoint(scene,clock)?.span?.clipId,local,rigEnd,playing,revision,encoding:!!encoder,sceneLocked:sceneLocked(),locked:!!encoder||sceneLocked()});
    const scopedState=()=>({...state(),scene:shotScene()});
    placement=window.JJStagePlacement.mount({root,get:state,before,draw:()=>{draw();scheduleScript();},commit,signal:abort.signal});
    canvasEdit=window.JJStageCanvas.mount({root,pad:$('#pv-plan'),cameraPad:$('#pv-camera'),plan,signal:abort.signal,
      get:scopedState,beginMove:placement.begin,constrain:placement.constrain,select:pick,before,stop,seek,
      setLocal:()=>{local=true;panel();draw();},draw:()=>{draw();scheduleScript();},commit,inspect:panel,notice:msg=>{$('#pv-viewport-note').textContent=msg;},
      add:(key,where)=>{kind=key;panel();changeObject('add',where);}});
    motionEdit=window.JJMotionEditor?.mount({root,pad:$('#pv-plan'),plan,signal:abort.signal,
      get:()=>({...state(),locked:!!encoder||sceneLocked()||!selected||!!selectedObject()?.locked,transportLocked:!!encoder}),constrain:placement.constrain,surfaceMove:placement.surfaceMove,select:pick,before,stop,seek,
      preview:t=>{clock=P.clamp(t,0,scene.duration);draw();},draw,commit:()=>{commit(false);panel();},
      notice:msg=>{$('#pv-viewport-note').textContent=msg;}});
    function beginTransform(mode,axis){
      if(encoder||sceneLocked()||!['actors','props'].includes(kind))return;
      const obj=selectedObject(),shot=currentTake();
      if(!obj||obj.locked)return;
      const M=window.JJMotion,group=kind==='actors'?'cast':'props';
      const sourceKind=kind,shotOnly=local,id=obj.id;
      const field=axis==='x'?'stageTiltX':axis==='z'?'stageTiltZ':'yaw';
      const index=['x','y','z'].indexOf(axis);
      const shotRec=shot.block?.[group]?.[id];
      const chosen=shotOnly?shotRec:obj;
      const auto=M.autoMode(shot,kind,id)===true&&M.track(shot,kind,id).length>0;
      const gestureClock=clock,initial=auto?M.pose(scene,kind,id,clock):null;
      let pending=null;
      const firstScale=initial?[initial.scaleX,initial.scaleY,initial.scaleZ]:chosen?.stageScale??obj.stageScale??[1,1,1];
      const firstTilt=initial?.[field]??chosen?.[field]??obj[field]??0;
      const ends=T.endpoints(scene,shot,obj),u=M.uAt(scene,shot,clock);
      const sampled=sourceKind==='props'?T.propState(scene,obj,clock):T.actorState(scene,obj,clock);
      const records=[obj,...scene.shots.map(s=>s.block?.[group]?.[id]).filter(Boolean)]
        .map(ref=>({ref,yaw:ref.yaw,endYaw:ref.endYaw,scale:ref.stageScale,tilt:ref[field]}));
      const tracks=mode==='rotate'&&field==='yaw'&&!shotOnly?
        scene.shots.map(s=>({s,keys:M.track(s,sourceKind,id).filter(k=>Number.isFinite(k.yaw))})): [];
      const transformTracks=(shotOnly?[shot]:scene.shots).map(s=>({shot:s,keys:M.track(s,sourceKind,id)}))
        .filter(row=>row.keys.length);
      const next=scene.shots[scene.shots.indexOf(shot)+1];
      let heldYaw=obj.yaw;
      for(const s of scene.shots){
        const patch=s.block?.[group]?.[id];heldYaw=patch?.endYaw??patch?.yaw??heldYaw;
        if(s===shot)break;
      }
      const wrap=n=>((n+180)%360+360)%360-180;
      const scaled=(base,factor)=>base.map((n,i)=>index<0||index===i?P.clamp(n*factor,.02,36):n);
      let touched=false;
      function apply(value,fine=false){
        if(!Number.isFinite(value)||encoder||sceneLocked()||obj.locked||selected!==id||sourceKind!==kind||currentTake()!==shot)return;
        if(!touched){before();touched=true;}
        if(auto){
          if(mode==='scale'){
            const [scaleX,scaleY,scaleZ]=scaled(firstScale,fine?Math.pow(value,.1):value);
            pending={scaleX,scaleY,scaleZ};
          }else pending={[field]:wrap(firstTilt+value*(fine?.1:1))};
          M.preview(shot,sourceKind,id,u,pending);draw();return;
        }
        if(mode==='scale'){
          const factor=fine?Math.pow(value,.1):value;
          if(shotOnly)S.stageRecord(shot,sourceKind,id).stageScale=scaled(firstScale,factor);
          else for(const r of records)if(r.ref===obj||r.scale)r.ref.stageScale=scaled(r.scale??[1,1,1],factor);
        }else{
          const delta=value*(fine?.1:1);
          if(field!=='yaw'){
            if(shotOnly)S.stageRecord(shot,sourceKind,id)[field]=wrap(firstTilt+delta);
            else for(const r of records)if(r.ref===obj||Number.isFinite(r.tilt))r.ref[field]=wrap((r.tilt??0)+delta);
          }else if(shotOnly){
            if(M.has(shot,sourceKind,id)&&M.autoMode(shot,sourceKind,id)!==false){
              if(!M.set(shot,sourceKind,id,u,{yaw:wrap(sampled.yaw+delta)}))U.toast('本镜关键帧已满。');
            }else{
              // Local yaw normally carries forward through empty shot blocks; hold the next shot at its previous heading.
              if(next&&!Number.isFinite(next.block?.[group]?.[id]?.yaw))S.stageRecord(next,sourceKind,id).yaw=heldYaw;
              const rec=S.stageRecord(shot,sourceKind,id);
              rec.yaw=wrap(ends.start.yaw+delta);rec.endYaw=wrap(ends.end.yaw+delta);
            }
          }else{
            for(const r of records){
              if(Number.isFinite(r.yaw))r.ref.yaw=wrap(r.yaw+delta);
              if(Number.isFinite(r.endYaw))r.ref.endYaw=wrap(r.endYaw+delta);
            }
            for(const {s,keys} of tracks)for(const k of keys)M.set(s,sourceKind,id,k.u,{yaw:wrap(k.yaw+delta)});
          }
        }
        // Existing shape channels take precedence over the base pose. Apply an unarmed
        // change to those same keys without adding a time sample.
        if(mode==='scale'||field!=='yaw'||shotOnly&&M.autoMode(shot,sourceKind,id)===false){
          for(const row of transformTracks){
            const changed=row.keys.map(key=>{
              const patch={};
              if(mode==='scale'){
                const factor=fine?Math.pow(value,.1):value;
                for(const [i,k] of ['scaleX','scaleY','scaleZ'].entries()){
                  if((index<0||index===i)&&Number.isFinite(key[k]))patch[k]=P.clamp(key[k]*factor,.02,36);
                }
              }else if(Number.isFinite(key[field]))patch[field]=wrap(key[field]+value*(fine?.1:1));
              return Object.keys(patch).length?{...key,...patch}:key;
            });
            if(changed.some((key,i)=>key!==row.keys[i]))M.restoreTrack(row.shot,sourceKind,id,changed);
          }
        }
        dirty();draw();
      }
      return {apply:axis?apply:(dx,dy)=>apply(mode==='rotate'?dx*.6:Math.exp(P.clamp((dx-dy)*.009,-3,3))),
        finish(){
          if(auto){
            M.preview(shot,sourceKind,id,u,null);
            if(encoder||sceneLocked()||obj.locked||selected!==id||sourceKind!==kind||currentTake()!==shot||gestureClock!==clock||
                !pending||!Object.keys(pending).some(k=>Math.abs(pending[k]-initial[k])>.000001)){draw();return;}
            if(!M.setAuto(shot,sourceKind,id,u,pending,initial)){U.toast('本镜关键帧已满。');draw();return;}
          }
          if(touched)commit(true);}};
    }
    room=window.JJRehearsalSpace.mount({root,get:scopedState,draw,stop,select:pick,beginMove:placement.begin,beginTransform,beginTarget:role=>canvasEdit.beginTarget(role),closeMotion:()=>motionEdit?.close?.(),signal:abort.signal});
    const description=window.MomoSceneDescription.mount(root,U,{scene:()=>scene,shotId:()=>currentTake().id,create:addBuiltScene,signal:abort.signal,
      busy:()=>!!(sceneLocked()||playing||encoder||room?.busy()||motionEdit?.busy()||canvasEdit?.busy()),
      commit:next=>{stop();before();scene=sequence.retain(scene,next);U.s.previs=scene;clock=P.clamp(clock,0,scene.duration);choose(kind,selected,false);commit(true);}});
    window.MomoStageAssignments.mount(root,{get:state,before,commit,seek,signal:abort.signal,notice:U.toast});
    stageTimeline=window.MomoStageTimelineUI.mount(root,{get:()=>({...state(),locked:!!encoder}),before,stop,commit,segments:U.segments,signal:abort.signal,notice:U.toast,
      pickKey:(k,id)=>pick(k,id,false),keyBusy:()=>motionEdit?.busy()||playing,
      seekGlobal(seconds){stop();clockTo(seconds);draw();},
      replace(next,time){sequence.forget(next);scene=next;U.s.previs=scene;clock=time;solo='';picking=false;folds.clear();storyFolds.clear();choose(kind,selected,false);commit(true);}});
    function sceneAction(action,id,value){
      if(encoder)return;
      stop();motionEdit?.finish?.();floorAdd?.cancel();description.cancel();
      if(action==='add'){
        before();const next=sequence.addScene(scene,{schedule:false});
        const shot=P.shot();shot.name='主机位';
        scene={v:1,title:sequence.current(next).name,aspect:next.aspect,duration:shot.duration,
          intent:'',sound:'',effect:'',dialogue:'',continuity:'',actors:[],props:[],shots:[shot],lights:[P.light()],
          frameOptions:next.frameOptions,stageSequence:next.stageSequence,momoSource:next.momoSource};
      }else{
        const row=sequence.ensure(scene).scenes.find(r=>r.id===id);if(!row)return;
        if(action==='edit'){scene=sequence.switchScene(scene,id);}
        else if(action==='rename'){
          if(row.locked||!value?.trim())return;before();row.name=value.trim().slice(0,80);commit(true);return;
        }else if(action==='locked'||action==='hidden'){
          const at=sequence.globalTime(scene,clock),inSequence=sequence.activePoint(scene,clock);
          before();row[action]=!row[action];if(action==='hidden'&&inSequence)clockTo(at);
          commit(true);return;
        }else return;
      }
      sequence.forget(scene);U.s.previs=scene;clock=0;solo='';picking=false;folds.clear();storyFolds.clear();choose('shots',undefined,false);commit(true);
    }
    desktop=window.MomoStageDesktop.mount(root,{room,motion:motionEdit,draw,description,signal:abort.signal,
      sceneRoot:()=>scene,sceneAction,get:scopedState,select:pick,beginMove:placement.begin,remove:()=>{stop();changeObject('remove');},resizeGate:format,stop});
    on(document,'visibilitychange',()=>{if(document.hidden){motionEdit?.finish?.();stop();updateSaved();}});
    live={recaption(){captionNote();releaseVideo();draw();},seekShot:(id,sceneId,at)=>{if(encoder)return;
      if(Number.isFinite(at)){stop();clockTo(at);choose('shots',id,false);refresh();return;}
      if(sceneId&&scene.stageSequence?.active!==sceneId){
        stop();updateSaved();scene=sequence.switchScene(scene,sceneId);U.s.previs=scene;clock=0;
        solo='';picking=false;folds.clear();storyFolds.clear();
      }
      const shot=scene.shots.find(s=>s.id===id);if(shot){stop();choose('shots',id);refresh();}},busy:()=>!!(playing||room?.busy()||library?.open||canvasEdit?.busy()||motionEdit?.busy()||encoder),close(){
      if(library?.open)library.close();motionEdit?.finish?.();stop();updateSaved();alive=false;motionEdit?.destroy();encoder?.abort();cancelAnimationFrame(scriptFrame);canvasEdit?.destroy();abort.abort();camera?.dispose();plan?.dispose();
    }};
    if(requestedShot){const match=scene.shots.find(o=>o.id===requestedShot);if(match)choose('shots',match.id);requestedShot='';}
    refresh();
    on(window,'pagehide',updateSaved);
  }
  window.JJPrevisDesk={page:U=>window.MomoStageDesktop.page(U),mount,unmount,recaption:()=>live?.recaption(),openShot:(id,sceneId,at)=>{if(live)live.seekShot(id,sceneId,at);else requestedShot=id;},remember,restorePrevious,busy:()=>live?.busy()||false};
})();
