/* Two matched views of the stage. Editing handles live only on the floor plan. */
(function(scope){
  'use strict';
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const round=(n,step=.01)=>Math.round(n/step)*step;
  const pos=n=>Number(clamp(round(n),-40,40).toFixed(2));
  const angle=n=>Math.round(((n+180)%360+360)%360-180);
  const buttons={move:'移动',turn:'转向',path:'起点／落点',aim:'瞄准',focus:'焦点',pan:'平移视图'};
  const tips={move:'拖机身、人物或道具可移动；点取景可选中可见表面。',turn:'拖青色旋柄改变朝向。',path:'拖 A 排起步，拖 B 排落位。此路径作用于本镜。',aim:'拖黄色菱形，或点俯视图、取景画面指定目标。',focus:'拖紫色焦点，或点画面中需要清晰的表面。',pan:'拖动画布移动视图，滚轮或双指缩放。'};
  const labels={actors:'人物',props:'道具',lights:'灯',shots:'机位'};
  function toolbar(){
    const tools=Object.entries(buttons).map(([id,label])=>'<button type="button" data-sc-tool="'+id+'" aria-pressed="'+(id==='move')+'">'+label+'</button>').join('');
    return '<div class="sc-tools"><div role="group" aria-label="画布工具" class="sc-row">'+tools+'</div>'+
      '<div class="sc-view" role="group" aria-label="俯视图比例"><button type="button" data-sc-view="out" aria-label="缩小俯视图">−</button><button type="button" data-sc-view="in" aria-label="放大俯视图">＋</button><button type="button" data-sc-view="fit">看全场</button><button type="button" data-sc-view="frame">看选中</button><button type="button" data-sc-view="expand" aria-pressed="false">展开画布</button></div>'+
      '<div class="sc-options"><label data-sc-magnet><input type="checkbox" data-sc-snap checked>吸附到主体</label>'+
      '<label data-sc-overlap hidden>此处叠放 <select data-sc-pick aria-label="选择叠放的对象"></select></label><span data-sc-tip></span></div></div>';
  }
  function mount(api){
    const {root,pad,cameraPad,plan,get,select,before,stop,draw,commit,inspect,notice,add}=api;
    if(!pad||!cameraPad||!plan)return {options:()=>({}),sync(){},busy:()=>false,destroy(){}};
    const R=scope.JJPrevisRender,T=scope.JJFilmTimeline,P=scope.JJPrevis,S=scope.JJStageTools;
    const abort=new AbortController(),signal=abort.signal;
    const on=(node,type,fn,options={})=>node.addEventListener(type,fn,{...options,signal});
    const $=s=>root.querySelector(s), all=s=>Array.from(root.querySelectorAll(s));
    let tool='move',view=null,frameMode='all',sceneKey='',session=null,gesture=null,queued=0,mouseSpace=false;
    let overlaps=[],overlapAt=null,pinned=null,lastToolbar='',hover='',sizeKey='',objectSignature='';
    const touches=new Map();
    const current=()=>{const g=get();return {...g,obj:P.selectObject(g.scene,g.selected)?.obj};};
    const moving=k=>k==='actors'||k==='props';
    const modeAllowed=(mode,g)=>['move','pan'].includes(mode)||(['turn','path'].includes(mode)&&moving(g.kind)&&g.obj)||
      (mode==='aim'&&(g.kind==='shots'||(g.kind==='lights'&&g.obj?.kind!=='point'))&&g.obj)||(mode==='focus'&&g.kind==='shots'&&g.obj);
    const screen=(e,el=pad)=>{const b=el.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};};
    function normalized(e){const b=cameraPad.getBoundingClientRect(),aspect=cameraPad.width/cameraPad.height;
      const width=Math.min(b.width,b.height*aspect),height=width/aspect;
      return {x:(e.clientX-b.left-(b.width-width)/2)/width,y:(e.clientY-b.top-(b.height-height)/2)/height,aspect};}
    const snapOn=()=>$('[data-sc-snap]')?.checked!==false;
    const setTip=text=>{const p=$('[data-sc-tip]');if(p&&p.textContent!==text)p.textContent=text;};
    function centre(g){
      if(!g.obj)return null;
      if(g.kind==='actors')return R.actorAt(g.scene,g.obj,g.clock);
      if(g.kind==='props')return R.propAt(g.scene,g.obj,g.clock);
      if(g.kind==='lights')return R.lights(g.scene,g.clock).find(l=>l.id===g.obj.id)||g.obj;
      if(g.kind==='shots'){
        if(T.shotAt(g.scene,g.clock).shot.id===g.obj.id)return R.cameraAt(g.scene,g.clock);
        return R.cameraAt(g.scene,T.bounds(g.scene,g.obj).start);
      }
      return null;
    }
    function targetMarks(g){
      const center=centre(g);
      if(!center||g.obj?.locked||center.visible===false||tool==='pan')return [];
      const obj=g.obj,marks=[];
      if(g.kind==='shots'||(g.kind==='lights'&&obj.kind!=='point')){
        const t=T.shotAt(g.scene,g.clock).shot.id===obj.id?g.clock:(g.kind==='shots'?T.bounds(g.scene,obj).start:g.clock);
        const cam=g.kind==='shots'?R.cameraAt(g.scene,t):null;
        const light=g.kind==='lights'?R.lights(g.scene,t).find(l=>l.id===g.selected):null;
        const lens=cam||light,aim={x:lens.aimX,z:lens.aimZ};
        marks.push({key:'aim',...aim,dx:0,dy:-23,from:center});
        if(cam&&(tool==='focus'||obj.focusMode==='target'||obj.focusMode==='manual')){
          const unit=R.ray(cam,.5,.5,pad.width/pad.height),dist=cam.focusDistance;
          const point=obj.focusMode==='target'?R.subjectPoint(g.scene,obj.focusTarget||obj.target,t):obj.focusPoint;
          const f=point||{x:cam.x+unit.dx*dist,z:cam.z+unit.dz*dist};
          marks.push({key:'focus',x:f.x,z:f.z,dx:22,dy:4,from:center});
        }
      }else if(moving(g.kind)){
        if(tool==='path'){
          const shot=T.shotAt(g.scene,g.clock).shot,ends=T.endpoints(g.scene,shot,obj);
          if(scope.JJMotion?.track(shot,g.kind,obj.id).length){
            ends.start=scope.JJMotion.pose(g.scene,g.kind,obj.id,scope.JJMotion.timeAt(g.scene,shot,0));
            ends.end=scope.JJMotion.pose(g.scene,g.kind,obj.id,scope.JJMotion.timeAt(g.scene,shot,1));
          }
          marks.push({key:'start',x:ends.start.x,z:ends.start.z,dx:-16,dy:-15});
          marks.push({key:'end',x:ends.end.x,z:ends.end.z,dx:17,dy:13,from:ends.start});
        }else if(tool==='turn'){
          const a=center.yaw*Math.PI/180,m=(plan.view()?.height||8)/Math.max(1,pad.getBoundingClientRect().height);
          marks.push({key:'turn',x:center.x+Math.sin(a)*m*40,z:center.z+Math.cos(a)*m*40,from:center});
        }
      }
      return marks;
    }
    function options(){
      const g=current();
      if(!g.scene.shots.some(s=>s.id===sceneKey)){
        sceneKey=g.scene.shots[0]?.id||'';frameMode='all';view=null;overlaps=[];
      }
      if(!modeAllowed(tool,g))tool='move';
      return {editor:{handles:targetMarks(g),view,framing:frameMode}};
    }
    function sync(){
      const g=current(),bar=$('.sc-tools');
      if(!bar)return;
      if(!view&&plan.view())view=plan.view();
      if(!modeAllowed(tool,g))tool='move';
      if(overlaps.length)overlaps=overlaps.filter(id=>{const found=P.selectObject(g.scene,id);return found&&!found.obj.locked;});
      const locator=$('[data-plan-object]');
      if(locator&&root.dataset.view==='plan'){
        const entries=Object.keys(labels).flatMap(kind=>g.scene[kind].map(o=>[kind,o.id,o.name,!!o.locked]));
        const sig=JSON.stringify(entries);
        if(sig!==objectSignature){
          objectSignature=sig;
          locator.replaceChildren(...entries.map(([kind,id,name,locked])=>{
            const option=new Option(labels[kind]+' · '+name+(locked?'（锁定）':''),id);
            option.disabled=locked;return option;
          }));
        }
        locator.disabled=!!g.locked;
        if(locator.value!==g.selected)locator.value=g.selected;
      }
      const signature=[g.kind,g.selected,g.obj?.kind,tool,overlaps.join('|'),g.locked].join(':');
      if(lastToolbar===signature)return;lastToolbar=signature;
      for(const b of all('[data-sc-tool]')){
        b.hidden=!modeAllowed(b.dataset.scTool,g);b.disabled=!!g.locked;b.setAttribute('aria-pressed',String(b.dataset.scTool===tool));
      }
      for(const b of all('[data-sc-view]'))b.disabled=!!g.locked;
      const magnet=$('[data-sc-magnet]');if(magnet)magnet.hidden=tool!=='aim'&&tool!=='focus'&&!(tool==='move'&&(g.kind==='shots'||g.kind==='lights'));
      const picker=$('[data-sc-pick]'),label=$('[data-sc-overlap]');
      if(picker&&label){
        picker.replaceChildren();
        for(const id of overlaps){
          const found=P.selectObject(g.scene,id);if(!found)continue;
          const opt=document.createElement('option');opt.value=id;opt.textContent=labels[found.key]+' · '+found.obj.name;picker.append(opt);
        }
        label.hidden=picker.options.length<2;if(overlaps.includes(g.selected))picker.value=g.selected;
      }
      pad.dataset.scMode=tool;cameraPad.dataset.scMode=tool;
      pad.setAttribute('aria-label','顶视布景网格，'+buttons[tool]+'工具');
      if(!session&&!gesture)setTip(tips[tool]);
    }
    function refreshToolbar(){lastToolbar='';sync();}
    function redraw(){if(!queued)queued=requestAnimationFrame(()=>{queued=0;draw();sync();});}
    const viewNow=()=>view||plan.view();
    function zoom(factor,pivot){
      const base=viewNow();if(!base)return;const h=pad.getBoundingClientRect().height;
      const rect=pad.getBoundingClientRect(),at=pivot||{x:rect.width/2,y:h/2};
      const wx=base.x+(at.x-rect.width/2)*base.height/h,wz=base.z-(at.y-h/2)*base.height/h;
      const height=clamp(base.height*factor,1,180);
      view={x:wx-(at.x-rect.width/2)*height/h,z:wz+(at.y-h/2)*height/h,height};
      draw();sync();
    }
    function setView(key){
      if(key==='expand'){
        const open=pad.dataset.scExpanded!=='true';pad.dataset.scExpanded=String(open);
        const b=$('[data-sc-view=expand]');b.setAttribute('aria-pressed',String(open));b.textContent=open?'收起画布':'展开画布';
        return;
      }
      if(key==='fit'){view=null;frameMode='all';draw();sync();return;}
      if(key==='frame'){
        const g=current(),p=centre(g);if(!p)return;
        let height=moving(g.kind)&&g.kind==='props'?Math.max(p.d,p.w*pad.clientHeight/Math.max(1,pad.clientWidth))*1.45:4.8;
        view={x:p.x,z:p.z,height:clamp(height,3.2,90)};draw();sync();return;
      }
      zoom(key==='in'?.76:1/.76);
    }
    const keep=()=>{const g=current();return !g.locked;};
    function pickAt(x,y,g){
      const ids=plan.hitAll(x,y);
      for(const id of ids){
        const found=P.selectObject(g.scene,id);
        if(!found||!moving(found.key))continue;
        const point=R.subjectPoint(g.scene,id,g.clock);
        if(!point)continue;const s=plan.planPoint(point.x,point.z);
        if(Math.hypot(x-s.x,y-s.y)<=18)return {id,point};
      }
      return null;
    }
    function selectId(id,seek=true){
      const found=P.selectObject(get().scene,id);
      if(!found||found.obj.locked)return null;
      select(found.key,id,seek);
      return found;
    }
    function pickBody(loc,alt){
      const g=current(),ids=plan.hitAll(loc.x,loc.y).filter(id=>!P.selectObject(g.scene,id)?.obj.locked);
      if(!ids.length){overlaps=[];refreshToolbar();return null;}
      const idx=ids.indexOf(g.selected);
      const retained=pinned?.id===g.selected&&ids.includes(pinned.id)&&Math.hypot(loc.x-pinned.x,loc.y-pinned.y)<24;
      const id=alt&&idx>=0?ids[(idx+1)%ids.length]:retained?pinned.id:ids[0];
      overlaps=ids;overlapAt=loc;
      if(alt)pinned={id,...loc};else if(!retained)pinned=null;
      if(g.selected!==id){const found=P.selectObject(g.scene,id),sameTake=found?.key==='shots'&&T.shotAt(g.scene,g.clock).shot.id===id;selectId(id,!sameTake);}
      refreshToolbar();return P.selectObject(get().scene,id);
    }
    function binding(g,role,point,snap){
      const obj=g.obj,aim=snap?.point||point;
      if(!aim)return;
      const shot=T.shotAt(g.scene,g.clock).shot,M=scope.JJMotion,keys=M?.track(shot,g.kind,g.selected)||[];
      if(role==='aim'&&keys.some(k=>k.yaw!==undefined||k.pitch!==undefined)){
        const origin=centre(g),dx=aim.x-origin.x,dy=aim.y-origin.y,dz=aim.z-origin.z;
        if(Math.hypot(dx,dy,dz)<.01)return;
        const ok=M.set(shot,g.kind,g.selected,M.uAt(g.scene,shot,g.clock),{yaw:Math.atan2(dx,dz)*180/Math.PI,pitch:Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI});
        setTip(ok?'已将这个朝向写入当前帧。':'这一镜的关键帧已满。');return !!ok;
      }
      if(role==='aim'){
        if(g.kind==='lights'){
          Object.assign(obj,{aimX:pos(aim.x),aimY:pos(aim.y),aimZ:pos(aim.z)});
          if(snap)obj.aimTarget=snap.id;else delete obj.aimTarget;
        }else{
          delete obj.trackingCarry;
          Object.assign(obj,{target:snap?.id||'',aimX:pos(aim.x),aimY:pos(aim.y),aimZ:pos(aim.z),aimOffsetX:0,aimOffsetZ:0});
          if(snap)obj.aimTrack=true;else delete obj.aimTrack;
        }
      }else{
        const t=keys.length?g.clock:T.bounds(g.scene,obj).start,cam=R.cameraAt(g.scene,t),unit=R.ray(cam,.5,.5,1);
        const d=(aim.x-cam.x)*unit.dx+(aim.y-cam.y)*unit.dy+(aim.z-cam.z)*unit.dz;
        if(d<.1){setTip('这个点在机位后方，换一个镜头前方的位置。');return;}
        obj.focusDistance=Number(clamp(round(d),.1,120).toFixed(2));obj.focusMode=snap?'target':'manual';obj.focusTarget=snap?.id||'';
        if(snap)delete obj.focusPoint;else obj.focusPoint={x:pos(aim.x),y:pos(aim.y),z:pos(aim.z)};
      }
      setTip((role==='aim'?(g.kind==='lights'?'灯靶':'构图中心'):'光学焦点')+' · '+(snap?P.selectObject(g.scene,snap.id).obj.name:
        [pos(aim.x),pos(aim.y),pos(aim.z)].join('，')+' m'));return true;
    }
    function translationEntries(g,ends,role){
      const geom=g.kind==='props'||g.kind==='actors',shot=T.shotAt(g.scene,g.clock).shot;
      if(geom&&(g.local||role==='start'||role==='end')){
        const snapshot=ends||T.endpoints(g.scene,shot,g.obj),rec=S.stageRecord(shot,g.kind,g.obj.id);
        return [{obj:rec,start:snapshot.start,end:snapshot.end}];
      }
      const entries=[{obj:g.obj,start:{...g.obj}}];
      if(geom){
        const bucket=g.kind==='actors'?'cast':'props';
        for(const s of g.scene.shots){const obj=s.block?.[bucket]?.[g.obj.id];if(obj)entries.push({obj,start:{...obj}});}
      }
      return entries;
    }
    function moveEntries(edit,dx,dz){
      const {g,role,records}=edit;
      if((g.local&&moving(g.kind))||role==='start'||role==='end'){
        const {obj,start,end}=records[0];
        Object.assign(obj,{x:pos(start.x+(role==='end'?0:dx)),z:pos(start.z+(role==='end'?0:dz)),
          endX:pos(end.x+(role==='start'?0:dx)),endZ:pos(end.z+(role==='start'?0:dz))});
      }else for(const {obj,start} of records){
        for(const [k,delta] of [['x',dx],['z',dz],['endX',dx],['endZ',dz]])if(Number.isFinite(start[k]))obj[k]=pos(start[k]+delta);
      }
    }
    function rotate(edit,pt){
      const {g,at,zero,heading,records}=edit;
      const delta=angle(Math.atan2(pt.x-at.x,pt.z-at.z)*180/Math.PI-zero);
      if(g.local){
        const a=records[0],key=g.rigEnd?'endYaw':'yaw';a.obj[key]=angle(heading+delta);
        if(!g.rigEnd&&a.end?.yaw===a.start?.yaw)a.obj.endYaw=a.obj.yaw;
      }else for(const {obj,start} of records){
        for(const k of ['yaw','endYaw'])if(Number.isFinite(start[k]))obj[k]=angle(start[k]+delta);
      }
      setTip('朝向 '+angle(heading+delta)+'°');
    }
    function startEdit(el,e,role,loc,point,surface,handle){
      const g=current();if(!g.obj||g.obj.locked||!point)return;
      const geom=moving(g.kind),take=T.shotAt(g.scene,g.clock),ends=geom?T.endpoints(g.scene,take.shot,g.obj):null;
      const at=centre(g),h=el===pad?plan.view():null;
      const s={el,id:e.pointerId,loc,role,g,point,handle,at,ends,baseView:h,screenCam:R.cameraAt(g.scene,g.clock),surface,started:false,records:null};
      const M=scope.JJMotion,keys=M?.track(take.shot,g.kind,g.selected)||[];
      const isPath=['move','start','end'].includes(role)&&keys.some(k=>k.x!==undefined||k.z!==undefined);
      if(isPath||role==='turn'&&keys.some(k=>k.yaw!==undefined)){
        const time=role==='start'?take.start:role==='end'?(take.endFrame-1)/24:g.clock;
        s.motion={shot:take.shot,u:M.uAt(g.scene,take.shot,time),base:M.pose(g.scene,g.kind,g.selected,time),time};
      }
      s.heading=s.motion?s.motion.base.yaw:g.local?(g.rigEnd?ends?.end.yaw:ends?.start.yaw):at.yaw;
      s.zero=Math.atan2(point.x-at.x,point.z-at.z)*180/Math.PI;
      s.targetHeight=role==='focus'?(g.obj.focusPoint?.y??R.subjectPoint(g.scene,g.obj.focusTarget,g.clock)?.y??g.obj.aimY):g.obj.aimY;
      session=s;el.setPointerCapture(e.pointerId);
    }
    function materialize(s){
      if(s.started)return;
      before();s.started=true;
      if(['move','start','end','turn'].includes(s.role)){
        if(!s.motion)s.records=translationEntries(s.g,s.ends,s.role);
        if((s.role==='start'||s.role==='end')&&api.seek){const b=T.bounds(s.g.scene,T.shotAt(s.g.scene,s.g.clock).shot);api.seek(s.role==='start'?b.start:Math.max(b.start,b.end-1/24));}
      }
    }
    function freeOnPlan(s,loc){
      const w=plan.world(loc.x,loc.y);
      return {x:w.x,y:s.targetHeight??1,z:w.z};
    }
    function editAt(s,e,tap=false){
      const g=s.g,loc=screen(e,s.el);
      if(Math.hypot(loc.x-s.loc.x,loc.y-s.loc.y)<2.8&&!tap&&!s.started)return;
      if(s.role==='pan'){
        const b=s.baseView,h=pad.getBoundingClientRect().height;
        view={x:b.x-(loc.x-s.loc.x)*b.height/h,z:b.z+(loc.y-s.loc.y)*b.height/h,height:b.height};redraw();return;
      }
      if(tap&&s.role!=='aim'&&s.role!=='focus')return;
      if(s.role==='aim'||s.role==='focus'){
        let p,hit;
        if(s.el===pad){
          // A separated handle has a short leader. Once the user drags over a subject, its visual centre takes priority.
          hit=snapOn()&&!e.altKey?pickAt(loc.x,loc.y,g):null;
          if(s.handle&&!tap){const x=loc.x-s.handle.dx,y=loc.y-s.handle.dy;
            p=freeOnPlan(s,{x,y});if(!hit&&snapOn()&&!e.altKey)hit=pickAt(x,y,g);}
          else p=freeOnPlan(s,loc);
        }else{
          const n=normalized(e),mesh=R.pickPicture(cameraPad,n.x,n.y,s.screenCam);
          if(mesh){p=mesh.point;const anchor=mesh.id&&R.subjectPoint(g.scene,mesh.id,g.clock);
            if(anchor&&snapOn()&&!e.altKey)hit={id:mesh.id,point:anchor};
          }else{
            const ray=R.ray(s.screenCam,n.x,n.y,n.aspect),height=s.targetHeight??1;
            p=R.groundHit(ray,height);
            if(!p){setTip('画面此处没有可定位的表面，可在俯视图放置目标。');return;}
          }
        }
        if(!p)return;materialize(s);binding(g,s.role,p,hit);redraw();return;
      }
      let p;
      if(s.el===pad)p=plan.world(loc.x,loc.y);
      else{
        const n=normalized(e);p=R.groundHit(R.ray(s.screenCam,n.x,n.y,n.aspect),s.point.y);
        if(!p)return;
      }
      if(s.role==='move'&&api.beginMove){
        s.placement??=api.beginMove();if(!s.placement)return;
        s.started=true;const scale=(s.baseView?.height||s.screenCam.focusDistance||8)/Math.max(1,s.el.getBoundingClientRect().height);
        if(s.el===pad)s.placement.applyPlan(p.x-s.point.x,p.z-s.point.z,e.shiftKey);
        else s.placement.apply(p.x-s.point.x,(s.loc.y-loc.y)*scale,p.z-s.point.z,e.shiftKey);
        return;
      }
      if((s.role==='start'||s.role==='end')&&api.constrain){
        const d=api.constrain(s.motion?.base||s.ends[s.role],{x:p.x-s.point.x,z:p.z-s.point.z},e.shiftKey);
        p={...p,x:s.point.x+d.x,z:s.point.z+d.z};
      }
      materialize(s);
      if(s.motion){
        const {shot,u,base}=s.motion;
        const changes=s.role==='turn'?{yaw:angle(base.yaw+angle(Math.atan2(p.x-s.at.x,p.z-s.at.z)*180/Math.PI-s.zero))}:
          {x:pos(base.x+p.x-s.point.x),z:pos(base.z+p.z-s.point.z)};
        const saved=scope.JJMotion.set(shot,g.kind,g.selected,u,changes);setTip(saved?'已更新当前帧的位置或朝向。':'这一镜的关键帧已满，请先移除闲置帧。');
        redraw();return;
      }
      if(s.role==='turn')rotate(s,p);
      else{moveEntries(s,p.x-s.point.x,p.z-s.point.z);const value=s.records[0].obj;
        setTip((s.role==='start'?'起点':s.role==='end'?'落点':'位置')+' · X '+(s.role==='end'?value.endX:value.x)+'　Z '+(s.role==='end'?value.endZ:value.z)+' m');}
      redraw();
    }
    function finish(cancelled=false){
      if(!session)return;
      const s=session;session=null;
      if(s.el.hasPointerCapture(s.id))s.el.releasePointerCapture(s.id);
      if(s.placement)s.placement.finish();
      else if(s.started){if(queued){cancelAnimationFrame(queued);queued=0;}commit(true);}
      if(!cancelled)setTip(tips[tool]);sync();
    }
    function beginPinch(){
      const points=[...touches.values()];if(points.length!==2)return;
      finish(true);stop();for(const id of touches.keys())if(!pad.hasPointerCapture(id))pad.setPointerCapture(id);
      const [a,b]=points,m={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      gesture={base:viewNow(),origin:plan.world(m.x,m.y),size:Math.max(4,Math.hypot(a.x-b.x,a.y-b.y))};
    }
    function updatePinch(){
      if(!gesture||touches.size!==2)return;const [a,b]=[...touches.values()],{base,origin,size}=gesture;
      const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,rect=pad.getBoundingClientRect();
      const height=clamp(base.height*size/Math.max(4,Math.hypot(a.x-b.x,a.y-b.y)),1,180);
      view={x:origin.x-(mx-rect.width/2)*height/rect.height,z:origin.z+(my-rect.height/2)*height/rect.height,height};redraw();
    }
    function planDown(e){
      if(!keep()||e.button>1)return;
      const loc=screen(e);pad.focus({preventScroll:true});
      if(e.pointerType==='touch'){touches.set(e.pointerId,loc);pad.setPointerCapture(e.pointerId);if(touches.size===2){beginPinch();return;}}
      if(session||gesture)return;stop();
      const world=plan.world(loc.x,loc.y);
      if(tool==='pan'||e.button===1||mouseSpace){
        e.preventDefault();view=viewNow();session={el:pad,id:e.pointerId,loc,role:'pan',baseView:{...view}};pad.setPointerCapture(e.pointerId);return;
      }
      if(e.ctrlKey||e.metaKey){
        const id=plan.hitAll(loc.x,loc.y)[0];if(id)scope.MomoStageLayers.extend(root,id);return;
      }
      scope.MomoStageLayers.clear(root);const mark=plan.handleHit(loc.x,loc.y);
      if(mark){startEdit(pad,e,mark.key,loc,world,null,mark);return;}
      if(tool==='aim'||tool==='focus'){startEdit(pad,e,tool,loc,world);return;}
      const found=pickBody(loc,e.altKey);if(!found)return;
      // Grabbing a moving camera edits its recorded starting rig.
      if(found.key==='shots'&&!scope.JJMotion?.track(found.obj,'shots',found.obj.id).length&&get().clock!==T.bounds(get().scene,found.obj).start)select('shots',found.obj.id,true);
      const role=tool==='turn'&&moving(found.key)?'turn':'move';
      startEdit(pad,e,role,loc,world);
    }
    function cameraDown(e){
      if(!keep()||cameraPad.classList.contains('pv-picking')||e.button!==0||session||gesture||tool==='pan')return;
      const g=current(),n=normalized(e);if(n.x<0||n.x>1||n.y<0||n.y>1)return;
      const ignored=(tool==='aim'||tool==='focus')?null:new Set([...g.scene.actors,...g.scene.props].filter(o=>o.locked).map(o=>o.id));
      const surface=R.pickPicture(cameraPad,n.x,n.y,null,ignored);
      if(tool==='aim'||tool==='focus'){
        stop();startEdit(cameraPad,e,tool,screen(e,cameraPad),surface?.point||{x:0,y:g.obj?.aimY??1,z:0},surface);return;
      }
      if(!surface?.id)return;
      if(e.ctrlKey||e.metaKey){scope.MomoStageLayers.extend(root,surface.id);return;}
      scope.MomoStageLayers.clear(root);stop();if(!selectId(surface.id,false))return;overlaps=[];refreshToolbar();
      if(tool==='move')startEdit(cameraPad,e,'move',screen(e,cameraPad),surface.point,surface);
    }
    on(pad,'pointerdown',planDown);on(cameraPad,'pointerdown',cameraDown);
    for(const el of [pad,cameraPad]){
      on(el,'pointermove',e=>{
        if(el===pad&&touches.has(e.pointerId)){touches.set(e.pointerId,screen(e));if(gesture){updatePinch();return;}}
        if(session?.id===e.pointerId){editAt(session,e);return;}
        if(el===pad&&e.pointerType==='mouse'&&!gesture){
          const p=screen(e),next=plan.handleHit(p.x,p.y)?.key||'';
          if(next!==hover){hover=next;pad.dataset.scHover=next;}
        }
      });
      function end(e,cancelled){
        if(el===pad)touches.delete(e.pointerId);
        if(gesture){if(touches.size<2)gesture=null;return;}
        if(session?.id!==e.pointerId)return;
        const inspect=!cancelled&&session.role==='move'&&!session.started&&!session.handle;
        if(!cancelled&&(!session.handle||session.started))editAt(session,e,!session.started);
        finish(cancelled);
        if(inspect)scope.MomoStageLayers.inspect(root);
      }
      on(el,'pointerup',e=>end(e,false));on(el,'pointercancel',e=>end(e,true));
      on(el,'lostpointercapture',e=>{if(session?.id===e.pointerId)finish(true);});
    }
    on(pad,'wheel',e=>{if(!keep())return;e.preventDefault();zoom(Math.exp(clamp(e.deltaY*(e.deltaMode?16:1),-170,170)*.0025),screen(e));},{passive:false});
    on(root,'click',e=>{
      if(e.target.closest('[data-bounds-fit]')&&pad.offsetHeight){const box=scope.JJProductionUI.bounds(get().scene);view={x:box.x,z:box.z,height:Math.max(box.depth,box.width*pad.clientHeight/Math.max(1,pad.clientWidth))*1.16};draw();sync();return;}
      const b=e.target.closest('[data-sc-tool],[data-sc-view]');if(!b||!keep())return;
      if(b.dataset.scView){setView(b.dataset.scView);return;}
      if(!modeAllowed(b.dataset.scTool,current()))return;
      tool=b.dataset.scTool;if(tool==='path')api.setLocal?.();if(tool!=='pan')stop();
      refreshToolbar();draw();
    });
    on(root,'change',e=>{if(e.target.matches('[data-plan-object]')&&keep()){
      stop();if(selectId(e.target.value,true)){refreshToolbar();setView('frame');}return;
    }if(e.target.matches('[data-sc-pick]')&&keep()){stop();pinned=overlapAt?{id:e.target.value,...overlapAt}:null;selectId(e.target.value,true);refreshToolbar();draw();}});
    pad.tabIndex=0;
    on(pad,'keydown',e=>{
      if(!keep()||e.ctrlKey||e.altKey||e.metaKey)return;
      if(e.key===' '){e.preventDefault();mouseSpace=true;return;}
      if(['=','+','-','0','f','F'].includes(e.key)){e.preventDefault();setView(e.key==='-'?'out':e.key==='0'?'fit':e.key.toLowerCase()==='f'?'frame':'in');}
    });
    on(scope,'keyup',e=>{if(e.key===' ')mouseSpace=false;});on(pad,'blur',()=>{mouseSpace=false;});
    on(root,'dragstart',e=>{const b=e.target.closest('[data-pv="place"]');if(b&&e.dataTransfer)e.dataTransfer.setData('application/x-jingjian-object',b.dataset.key);});
    on(pad,'dragover',e=>{if(e.dataTransfer?.types.includes('application/x-jingjian-object'))e.preventDefault();});
    on(pad,'drop',e=>{e.preventDefault();if(!keep())return;const k=e.dataTransfer?.getData('application/x-jingjian-object'),p=screen(e);if(Object.hasOwn(labels,k))add(k,plan.world(p.x,p.y));});
    const resize=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{
      const r=entries[0].contentRect,key=Math.round(r.width)+'x'+Math.round(r.height);
      if(key!==sizeKey&&r.height&&r.width){
        sizeKey=key;const ratio=Math.min(scope.devicePixelRatio||1,3,4096/r.width,3072/r.height);
        pad.width=Math.max(1,Math.round(r.width*ratio));pad.height=Math.max(1,Math.round(r.height*ratio));redraw();
      }
    }):null;resize?.observe(pad);
    function destroy(){abort.abort();resize?.disconnect();if(queued)cancelAnimationFrame(queued);queued=0;touches.clear();gesture=null;finish(true);}
    api.signal?.addEventListener('abort',destroy,{once:true});
    function beginTarget(role){
      const g=current();if(g.locked||!g.obj||g.obj.locked||!modeAllowed(role,g))return null;
      let started=false,changed=false;
      return {place(point,id){
        if(!point||g.obj.locked||get().locked||g.selected!==get().selected)return '';
        if(!started){before();started=true;}
        const subject=id&&R.subjectPoint(g.scene,id,g.clock),ok=binding(g,role,point,subject?{id,point:subject}:null);
        if(ok){changed=true;draw();}
        return $('[data-sc-tip]')?.textContent||'';
      },finish(){if(changed)commit(true);}};
    }
    return {options,sync,beginTarget,busy:()=>Boolean(session||gesture),destroy};
  }
  scope.JJStageCanvas=Object.freeze({toolbar,mount});
})(globalThis);
