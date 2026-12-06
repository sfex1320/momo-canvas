(function(scope){
  'use strict';
  const R=()=>scope.JJPrevisRender, M=()=>scope.JJMotion, T=()=>scope.JJFilmTimeline, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const rad=Math.PI/180;
  function viewbar(){return '<div class="pd-viewbar" role="group" aria-label="舞台视图"><button type="button" data-stage-view="plan" aria-pressed="true">俯视布置</button><button type="button" data-stage-view="room" aria-pressed="false">三维排练</button></div>';}
  function markup(){return '<section id="pd-room" hidden aria-label="三维排练空间"><div class="pd-roomtools"><div role="group" aria-label="三维工具"><button type="button" data-room-mode="move" aria-pressed="true">摆放</button><button type="button" data-room-mode="aim" aria-pressed="false">瞄准</button><button type="button" data-room-mode="focus" aria-pressed="false">对焦</button><button type="button" data-room-mode="orbit">环绕</button><button type="button" data-room-mode="pan">平移视图</button></div><label>视角 <select id="pd-room-angle"><option value="orbit">透视</option><option value="front">正面</option><option value="side">侧面</option><option value="high">高位</option></select></label><button type="button" data-room-fit>看全场</button><button type="button" data-room-focus>看选中</button></div>'+
    '<div class="pd-room-picture"><canvas id="pd-room-picture" width="960" height="520" aria-label="可编辑的三维排练空间"></canvas><canvas id="pd-room-marks" width="960" height="520" tabindex="0" aria-label="拖对象摆位，拖空处环绕场地"></canvas></div>'+
    '<div class="pd-roomhint"><details><summary aria-label="舞台操作说明" title="舞台操作说明">?</summary><span>拖彩色轴移动或缩放，沿圆环旋转。聚焦轴标后可用方向键微调。左键拖空处环绕，右键拖动平移。滚轮缩放，双指可缩放或平移。</span></details><output id="pd-room-status"></output></div></section>';}
  function mount(api){
    const {root,get,draw,select,beginMove,signal}=api,screen=root.querySelector('#pd-room-picture'),pad=root.querySelector('#pd-room-marks');
    const box=root.querySelector('#pd-room'),stage=box.closest('.pv-plan'),pen=pad.getContext('2d');
    const on=(el,type,fn,opt={})=>el.addEventListener(type,fn,{...opt,signal});
    let renderer=null,working=false,mode='move',cam=null,marks=[],state=null,sceneId='',gesture=null,raf=0;
    const fingers=new Map(),say=text=>{root.querySelector('#pd-room-status').textContent=text;};
    const later=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(working)draw();});};
    const palette={};
    function updatePalette(){
      const styles=getComputedStyle(root),token=(key,fallback)=>styles.getPropertyValue(key).trim()||fallback;
      palette.accent=token('--studio-accent','Highlight');palette.text=token('--studio-monitor-text','CanvasText');
      palette.muted=token('--studio-monitor-muted','GrayText');palette.back=token('--studio-stage-panel','Canvas');
      palette.font='600 13px '+token('--font-ui','system-ui');later();
    }
    on(document,'momo-studio-appearance',updatePalette);updatePalette();
    const gizmo=scope.JJStageGizmo;
    let handles=[],selectionToken='';
    const buttons=['x','y','z'].map((axis,i)=>{
      const el=document.createElement('button');el.type='button';el.dataset.stageAxis=axis;el.textContent=axis.toUpperCase();el.hidden=true;
      Object.assign(el.style,{position:'absolute',zIndex:'2',transform:'translate(-50%, -50%)',width:'21px',height:'21px',
        padding:'0',minWidth:'0',minHeight:'0',font:'bold 12px/1 system-ui',border:'1px solid white',borderRadius:'50%',color:'white',
        background:['#bb3944','#237642','#275fc0'][i],cursor:'grab',touchAction:'none',boxShadow:'0 0 0 1px #3338'});
      pad.parentElement.append(el);return el;
    });
    function pivot(g,obj){
      if(g.kind==='actors'||g.kind==='props'){
        const p=g.kind==='actors'?R().actorAt(g.scene,obj,g.clock):R().propAt(g.scene,obj,g.clock);
        const h=p.height||p.h||1,scaled=h*(p.stageScale?.[1]||1)*(p.nativeEntity?.scale3?.[1]||1);
        return {...p,y:p.y+Math.max(.12,scaled*.48)};
      }
      return worldPoint(g.kind,obj,g.clock);
    }
    const modeLabels={move:'移动',rotate:'旋转',scale:'缩放'};
    function worldPoint(kind,obj,t){
      if(obj.stageHidden)return null;
      const g=get();if(kind==='actors'||kind==='props'){
        const p=kind==='actors'?R().actorAt(g.scene,obj,t):R().propAt(g.scene,obj,t);
        return p?.visible?{x:p.x,y:(p.y||0)+(kind==='actors'?p.height*.48:Math.max(.05,p.h*.48)),z:p.z}:null;
      }
      if(kind==='lights')return R().lights(g.scene,t).find(l=>l.id===obj.id);
      return R().cameraAt(g.scene,obj.id===T().shotAt(g.scene,t).shot.id?t:T().bounds(g.scene,obj).start);
    }
    function fit(selected=false,rigs=false){
      const {scene,clock,kind,selected:id}=get(),pts=[];
      if(selected){const obj=scene[kind]?.find(o=>o.id===id),p=obj&&worldPoint(kind,obj,clock);if(p)pts.push(p);}
      if(!pts.length){
        for(const k of ['actors','props'])for(const o of scene[k]){
          const p=worldPoint(k,o,clock);if(!p)continue;
          const w=k==='props'?(o.w||1)/2:.4,d=k==='props'?(o.d||1)/2:.35;
          pts.push({...p,x:p.x-w,z:p.z-d},{...p,x:p.x+w,z:p.z+d});
        }
        if(rigs)for(const k of ['lights','shots'])for(const obj of scene[k]){const p=worldPoint(k,obj,clock);if(p)pts.push(p);}
        if(scene.rehearsal){const b=scene.rehearsal;pts.push({x:b.x-b.width/2,z:b.z-b.depth/2,y:0},{x:b.x+b.width/2,z:b.z+b.depth/2,y:0});}
      }
      if(!pts.length)pts.push({x:0,y:1,z:0});
      const v=k=>pts.map(p=>p[k]||0),x=v('x'),z=v('z'),y=v('y');
      const mid=a=>(Math.min(...a)+Math.max(...a))/2;
      const range=clamp(Math.max(Math.max(...x)-Math.min(...x),Math.max(...z)-Math.min(...z),Math.max(...y)-Math.min(...y)),0,100);
      state={x:mid(x),y:Math.max(.45,mid(y)),z:mid(z),yaw:state?.yaw??-24,pitch:state?.pitch??26,distance:clamp(selected?Math.max(4.5,range*1.5):Math.max(9,range*1.23),2,98)};
    }
    function lens(){
      const g=get(),a=state.yaw*rad,b=state.pitch*rad,h=state.distance*Math.cos(b),base=R().cameraAt(g.scene,g.clock);
      return {...base,shot:{...base.shot,focusMode:'deep'},x:state.x+h*Math.sin(a),y:state.y+state.distance*Math.sin(b),z:state.z-h*Math.cos(a),aimX:state.x,aimY:state.y,aimZ:state.z,roll:0,fov:53,focusMode:'deep',focusDistance:state.distance};
    }
    function frame(){
      if(!working||!box.clientWidth)return;
      if(root.dataset.filmGap==='true'){
        marks=[];handles=[];selectionToken='';buttons.forEach(el=>el.hidden=true);return;
      }
      const selection=get(),object=selection.scene[selection.kind]?.find(o=>o.id===selection.selected);
      for(const key of ['aim','focus','rotate','scale']){
        const button=root.querySelector('[data-room-mode="'+key+'"]');
        const model=['actors','props'].includes(selection.kind);
        button.disabled=selection.locked||!object||object.locked||((key==='rotate'||key==='scale')?!model:!(selection.kind==='shots'||key==='aim'&&selection.kind==='lights'&&object.kind!=='point'));
        if(button.disabled&&mode===key)mode='move';
      }
      root.querySelectorAll('[data-room-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.roomMode===mode)));
      const g=get(),rect=pad.getBoundingClientRect();if(rect.width<2||rect.height<2)return;
      const id=g.scene.shots[0]?.id;if(!state||sceneId!==id){sceneId=id;fit();}
      // Geometry and overlays have separate budgets. Text always uses physical screen pixels.
      const pixelRatio=devicePixelRatio||1;
      const ratio=Math.min(pixelRatio,3,(selection.playing?2560:4096)/rect.width,(selection.playing?1600:3072)/rect.height);
      const w=Math.max(1,Math.round(rect.width*ratio)),h=Math.max(1,Math.round(rect.height*ratio));
      if(screen.width!==w||screen.height!==h){screen.width=w;screen.height=h;}
      const overlayRatio=Math.min(pixelRatio,4,5120/rect.width,3200/rect.height);
      const ow=Math.max(1,Math.round(rect.width*overlayRatio)),oh=Math.max(1,Math.round(rect.height*overlayRatio));
      if(pad.width!==ow||pad.height!==oh){pad.width=ow;pad.height=oh;}
      renderer??=R().create(screen);cam=lens();renderer.draw(g.scene,g.clock,{view:'rehearsal',stageEye:cam});
      const project=p=>{const a=R().projectCamera(cam,p,w/h);return {x:a.x*rect.width,y:a.y*rect.height,depth:a.depth,visible:a.visible};};
      pen.setTransform(ow/rect.width,0,0,oh/rect.height,0,0);pen.clearRect(0,0,rect.width,rect.height);
      scope.JJProductionUI.guide(pen,g.scene,project,palette.muted);marks=[];
      for(const kind of ['lights','shots','actors','props']){
        for(const obj of g.scene[kind]){
          const active=obj.id===g.selected||obj.id===scope.MomoStageLayers.secondary(root),rig=kind==='lights'||kind==='shots';if(!rig&&!active)continue;
          const p=worldPoint(kind,obj,g.clock);if(!p)continue;const xy=project(p);if(!xy.visible)continue;
          pen.save();pen.translate(xy.x,xy.y);pen.strokeStyle=active?palette.accent:rig?palette.text:palette.muted;pen.fillStyle=palette.back;pen.lineWidth=active?2:1.2;
          if(kind==='shots'){pen.beginPath();pen.rect(-9,-5,11,9);pen.moveTo(2,-2);pen.lineTo(8,-5);pen.lineTo(8,4);pen.lineTo(2,1);pen.closePath();pen.fill();pen.stroke();}
          else{pen.beginPath();pen.arc(0,0,kind==='lights'?6:9,0,2*Math.PI);if(rig)pen.fill();pen.stroke();if(kind==='lights')for(let i=0;i<6;i++){const a=i*Math.PI/3;pen.beginPath();pen.moveTo(8*Math.cos(a),8*Math.sin(a));pen.lineTo(11*Math.cos(a),11*Math.sin(a));pen.stroke();}}
          if(active||rig){pen.font=palette.font;const text=obj.name+(obj.locked?' · 锁':'');const tw=pen.measureText(text).width;pen.fillStyle=palette.back;pen.fillRect(11,-13,tw+8,21);if(active){pen.fillStyle=palette.accent;pen.fillRect(11,-13,2,21);}pen.fillStyle=palette.text;pen.fillText(text,15,2);}
          pen.restore();if(rig&&!obj.locked)marks.push({id:obj.id,kind,xy,p});
        }
      }
      const point=object&&pivot(g,object);
      handles=modeLabels[mode]&&point&&point.visible!==false&&!selection.locked&&!object.locked?
        gizmo.layout(point,mode,project,cam,rect.height):[];
      const mask=mode==='move'?root.querySelector('#pd-axis').value:'free';
      gizmo.draw(pen,handles,gesture?.axis,mask);
      selectionToken=g.kind+'|'+g.selected+'|'+mode;
      buttons.forEach((el,i)=>{
        const handle=handles[i];el.hidden=!handle||!handle.anchor.visible;
        if(el.hidden)return;
        el.disabled=mask!=='free'&&!mask.includes(handle.axis);
        el.style.opacity=el.disabled?'.25':'1';
        el.style.outline=!el.disabled&&mask!=='free'?'2px solid #f4be55':'';
        const label=modeLabels[mode]+' '+handle.axis.toUpperCase()+' 轴';
        el.setAttribute('aria-label',label);el.title=label+' · 方向键微调';
        // Place the label on the outer side so arrowheads and scale boxes are visible.
        const center=project(point),p=handle.anchor,dx=p.x-center.x,dy=p.y-center.y,length=Math.hypot(dx,dy)||1;
        el.style.left=clamp(p.x+dx/length*12,11,rect.width-11)+'px';el.style.top=clamp(p.y+dy/length*12,11,rect.height-11)+'px';
      });
    }
    function active(on){
      if(working===on)return;end();working=on;box.hidden=!on;stage.classList.toggle('pd-room-on',on);
      root.querySelectorAll('[data-stage-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.stageView===(on?'room':'plan'))));
      if(on){api.closeMotion?.();fit();say('');}later();draw();
    }
    const xy=e=>{const r=pad.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top,w:r.width,h:r.height};};
    const gap=(a,b)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    function panBy(base,dx,dy,h){
      const speed=base.distance/h*.95,a=base.yaw*rad,b=base.pitch*rad;
      state.x=clamp(base.x-dx*speed*Math.cos(a)-dy*speed*Math.sin(a)*Math.sin(b),-80,80);
      state.z=clamp(base.z-dx*speed*Math.sin(a)+dy*speed*Math.cos(a)*Math.sin(b),-80,80);
      state.y=clamp(base.y+dy*speed*Math.cos(b),-20,40);
    }
    function end(){const old=gesture;gesture=null;if(old?.edit)old.edit.finish();}
    function axisEdit(axis){
      api.stop?.();
      if(mode!=='move')return api.beginTransform(mode,axis);
      const edit=beginMove();if(!edit)return null;
      const grid=Number(root.querySelector('#pd-grid').value);
      return {apply(value,fine=false){
        const step=fine?Math.min(grid,.01):grid,delta=fine?value*.1:value;
        edit.nudge(axis,step?Math.round((edit.base[axis]+delta)/step)*step-edit.base[axis]:delta);
      },nudge:value=>edit.nudge(axis,value),finish:edit.finish};
    }
    function start(e){
      if(!working||!cam||e.button>2||get().locked||root.dataset.filmGap==='true')return;
      e.preventDefault();pad.focus({preventScroll:true});pad.setPointerCapture(e.pointerId);
      const p=xy(e);fingers.set(e.pointerId,p);
      if(fingers.size>1){end();const [a,b]=[...fingers.values()];gesture={type:'pinch',base:{...state},gap:gap(a,b),x:(a.x+b.x)/2,y:(a.y+b.y)/2};return;}
      const g=get();let tool=e.button===1||e.button===2||e.shiftKey&&mode==='orbit'?'pan':mode;
      const extend=e.ctrlKey||e.metaKey;if(e.button===0&&!extend)scope.MomoStageLayers.clear(root);
      if(!extend&&modeLabels[tool]&&selectionToken===g.kind+'|'+g.selected+'|'+tool){
        const mask=tool==='move'?root.querySelector('#pd-axis').value:'free';
        const hit=gizmo.nearest(mask==='free'?handles:handles.filter(h=>mask.includes(h.axis)),p,e.target.dataset.stageAxis);
        if(hit){
          const edit=axisEdit(hit.h.axis);
          if(edit){
            // The button is just outside the handle. Anchor rotational drags to the ring itself.
            const anchor=e.target.dataset.stageAxis&&tool==='rotate'?hit.h.anchor:p;
            const value=gizmo.drag(hit,anchor);
            gesture={type:'axis',id:e.pointerId,point:p,axis:hit.h.axis,edit,
              value:q=>value({x:anchor.x+q.x-p.x,y:anchor.y+q.y-p.y})};return;
          }
        }
      }
      if(tool==='aim'||tool==='focus'){
        const edit=api.beginTarget(tool);if(!edit)return;
        gesture={type:'target',id:e.pointerId,point:p,edit};return;
      }
      if(tool==='move'||tool==='rotate'||tool==='scale'){
        const near=marks.filter(m=>gap(m.xy,p)<=13).sort((a,b)=>gap(a.xy,p)-gap(b.xy,p))[0];
        const ignored=new Set(['props','actors'].flatMap(k=>g.scene[k].filter(o=>o.locked).map(o=>o.id)));
        const hit=near||R().pickPicture(screen,p.x/p.w,p.y/p.h,cam,ignored);
        const found=hit?.id&&scope.JJPrevis.selectObject(g.scene,hit.id);
        if(found&&!found.obj.locked&&extend){scope.MomoStageLayers.extend(root,found.obj.id);return;}
        if(found&&!found.obj.locked){select(found.key,found.obj.id,found.key==='shots'&&T().shotAt(g.scene,g.clock).shot.id!==found.obj.id);const at=near?.p||hit.point,ray=R().ray(cam,p.x/p.w,p.y/p.h,p.w/p.h);
          const edit=tool==='move'?beginMove():api.beginTransform(tool);
          if(edit){gesture={type:tool,id:e.pointerId,point:p,mask:root.querySelector('#pd-axis').value,at,ray,floorDrag:e.altKey||(edit.grounded&&tool==='move'),planeY:at.y,yaw:state.yaw,depth:Math.max(.2,R().projectCamera(cam,at,p.w/p.h).depth),world:R().groundHit(ray,at.y)||at,eye:cam,edit};return;}}
        tool='orbit';
      }
      gesture={type:tool,id:e.pointerId,point:p,base:{...state}};
    }
    function lockedDrag(a,p,dx,dy){
      const cast=R().ray(a.eye,p.x/p.w,p.y/p.h,p.w/p.h),mask=a.mask,delta={x:0,y:0,z:0};
      if(mask.length===2){
        const normal=['x','y','z'].find(k=>!mask.includes(k));
        const intersect=r=>{
          const direction=r['d'+normal],t=(a.at[normal]-r[normal])/direction;
          if(Math.abs(direction)<.06||t<0||!Number.isFinite(t))return null;
          return Object.fromEntries([...mask].map(k=>[k,r[k]+t*r['d'+k]]));
        };
        const first=intersect(a.ray),now=intersect(cast);
        if(first&&now){for(const k of mask)delta[k]=now[k]-first[k];return delta;}
      }
      // If the allowed plane is edge-on, move along its visible projection only.
      const project=v=>R().projectCamera(a.eye,v,p.w/p.h),center=project(a.at);
      const vectors=[...mask].map(k=>{
        const tip=project({...a.at,[k]:a.at[k]+.01}),x=(tip.x-center.x)*p.w/.01,y=(tip.y-center.y)*p.h/.01;
        return {k,x,y,length:x*x+y*y};
      }).sort((left,right)=>right.length-left.length);
      const v=vectors[0],metres=2*a.depth*Math.tan(a.eye.fov*rad/2)/p.h;
      delta[v.k]=v.length>1?(dx*v.x+dy*v.y)/v.length:-dy*metres;
      return delta;
    }
    function move(e){
      if(!fingers.has(e.pointerId)||!gesture)return;const p=xy(e);fingers.set(e.pointerId,p);const a=gesture;
      if(a.type==='pinch'){if(fingers.size!==2)return;const [l,r]=[...fingers.values()];panBy(a.base,(l.x+r.x)/2-a.x,(l.y+r.y)/2-a.y,p.h);state.distance=clamp(a.base.distance*a.gap/gap(l,r),1,110);later();return;}
      if(a.id!==e.pointerId)return;const dx=p.x-a.point.x,dy=p.y-a.point.y;
      if(a.type==='axis'){
        if(Math.hypot(dx,dy)>2||a.moved){a.moved=true;a.edit.apply(a.value(p),e.shiftKey);}
        return;
      }
      if(a.type==='target'){
        const hit=R().pickPicture(screen,p.x/p.w,p.y/p.h,cam);if(hit)say(a.edit.place(hit.point,e.altKey?'':hit.id));return;
      }
      if(a.type==='rotate'||a.type==='scale'){if(Math.abs(dx)+Math.abs(dy)>2){a.moved=true;a.edit.apply(dx,dy);}return;}
      if(a.type==='move'){
        if(Math.hypot(dx,dy)<2&&!a.moved)return;
        if(a.mask!=='free'&&a.mask!=='xyz'){
          const result=lockedDrag(a,p,dx,dy);
          a.moved=true;a.edit.applyScreen(result.x,result.y,result.z,e.shiftKey);return;
        }
        if(!a.floorDrag){
          const metres=2*a.depth*Math.tan(a.eye.fov*rad/2)/p.h,az=a.yaw*rad;
          a.moved=true;a.edit.applyScreen(dx*metres*Math.cos(az),-dy*metres,dx*metres*Math.sin(az),e.shiftKey);return;
        }
        const hit=R().groundHit(R().ray(a.eye,p.x/p.w,p.y/p.h,p.w/p.h),a.planeY);
        if(!hit||Math.abs(a.ray.dy)<.075){
          const scale=2*a.depth*Math.tan(a.eye.fov*rad/2)/p.h,az=a.yaw*rad;
          a.moved=true;a.edit.applyPlan((dx*Math.cos(az)+dy*Math.sin(az))*scale,(dx*Math.sin(az)-dy*Math.cos(az))*scale,e.shiftKey);return;
        }
        a.moved=true;a.edit.applyPlan(hit.x-a.world.x,hit.z-a.world.z,e.shiftKey);return;
      }
      if(a.type==='orbit'){state.yaw=(a.base.yaw-dx*.36)%360;state.pitch=clamp(a.base.pitch+dy*.28,-12,87);root.querySelector('#pd-room-angle').value='orbit';}
      if(a.type==='pan')panBy(a.base,dx,dy,p.h);later();
    }
    function up(e){if(!fingers.has(e.pointerId))return;
      if(gesture?.type==='target'&&e.type==='pointerup')move(e);
      const inspect=e.type==='pointerup'&&modeLabels[gesture?.type]&&!gesture.moved;
      fingers.delete(e.pointerId);if(!fingers.size||gesture?.type==='pinch')end();
      if(inspect)scope.MomoStageLayers.inspect(root);}
    for(const b of buttons){
      on(b,'pointerdown',start);
      on(b,'keydown',e=>{
        const direction={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[e.key];
        if(!direction||get().locked)return;
        e.preventDefault();e.stopPropagation();
        const edit=axisEdit(b.dataset.stageAxis);if(!edit)return;
        const grid=Number(root.querySelector('#pd-grid').value);
        const step=mode==='rotate'?(e.shiftKey?.1:5):mode==='scale'?(e.shiftKey?.01:.05):(e.shiftKey?.01:grid||.1);
        if(mode==='move')edit.nudge(direction*step);else edit.apply(mode==='scale'?Math.exp(direction*step):direction*step);
        edit.finish();
      });
    }
    on(pad,'pointerdown',start);on(pad,'pointermove',move);for(const name of ['pointerup','pointercancel','lostpointercapture'])on(pad,name,up);
    on(pad,'contextmenu',e=>e.preventDefault());on(pad,'wheel',e=>{if(!working)return;e.preventDefault();state.distance=clamp(state.distance*Math.exp(clamp(e.deltaY,-200,200)*.002),1,110);later();},{passive:false});
    on(pad,'keydown',e=>{if(e.ctrlKey||e.altKey||e.metaKey)return;const mode=({w:'move',e:'rotate',r:'scale'})[e.key.toLowerCase()];
      if(mode){e.preventDefault();root.querySelector('[data-room-mode="'+mode+'"]').click();}
      else if(e.key.toLowerCase()==='f'){e.preventDefault();fit(true);later();}
    });
    on(root,'click',e=>{const b=e.target.closest('button');if(!b)return;
      if(b.dataset.stageView){active(b.dataset.stageView==='room');return;}
      if(b.dataset.roomMode){mode=b.dataset.roomMode;root.querySelectorAll('[data-room-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)));pad.dataset.mode=mode;later();say(mode==='focus'||mode==='aim'?'点或拖到需要的对象。按 Alt 可精确指定表面上的一点。':'');return;}
      if(working&&(b.hasAttribute('data-bounds-fit')||b.hasAttribute('data-room-fit')||b.hasAttribute('data-room-focus'))){fit(b.hasAttribute('data-room-focus'),true);later();}
    });
    on(root,'change',e=>{if(e.target.id!=='pd-room-angle')return;const a={front:[0,7],side:[90,8],high:[-24,71],orbit:[-24,26]}[e.target.value];if(a){[state.yaw,state.pitch]=a;later();}});
    const observer=new ResizeObserver(later);observer.observe(box);
    signal.addEventListener('abort',()=>{end();observer.disconnect();cancelAnimationFrame(raf);renderer?.dispose();},{once:true});
    return {frame,active,busy:()=>!!gesture,eye:()=>working?cam:null};
  }
  scope.JJRehearsalSpace={viewbar,markup,mount};
})(globalThis);
