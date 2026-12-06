/* 本镜的运动取样沿用渲染器；画布标记和录制草稿只在编辑期间存在。 */
(function(scope){
  'use strict';
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  // RAF reports the start of the refresh. A pointermove in that refresh can already have recorded a later frame.
  const recordingFrame=(start,previous,last,elapsedMs)=>clamp(start+Math.floor(elapsedMs*24/1000),previous,last);
  const rounded=n=>Math.round(n*100)/100;
  const angle=n=>((n+180)%360+360)%360-180;
  const radians=Math.PI/180;
  const categories={shots:'摄影机',lights:'灯光',actors:'人物',props:'道具'};
  const numeric=(name,label,unit,lo,hi,step)=>'<label class="mo-input" data-mo-field="'+name+'"><span>'+label+'</span><i><input type="number" inputmode="decimal" data-mo-param="'+name+'" min="'+lo+'" max="'+hi+'" step="'+step+'" aria-label="'+label+'"><small>'+unit+'</small></i></label>';
  function markup(){
    return '<section class="mo-editor" aria-label="动画关键帧"><label class="mo-target">动画对象<select aria-label="动画对象" data-mo-target></select></label><header class="mo-head"><div><b>镜内运动</b><span data-mo-summary></span></div><div class="mo-actions">'+
      '<button type="button" data-mo="open" aria-expanded="false">编辑关键帧</button><button type="button" data-mo="record" class="mo-rec"><i aria-hidden="true"></i><span>录移动</span></button></div></header>'+
      '<div class="mo-controls" hidden><div class="mo-tools"><div class="mo-views" role="group" aria-label="轨迹视角"><button type="button" data-mo-view="plan" aria-pressed="true">俯视 · 走位</button><button type="button" data-mo-view="side" aria-pressed="false">侧视 · 升降</button></div>'+
      '<div class="mo-actions"><button type="button" data-mo="fit">看全轨迹</button><button type="button" data-mo="cancel" hidden>取消录制</button></div></div>'+
      '<div class="mo-timehead"><span>本镜时间</span><output data-mo-clock title="从帧 0 起算，时间显示当前帧的起点"></output><button type="button" data-mo="replay">回放本镜</button></div>'+
      '<div class="mo-scrubber"><input id="mo-time" type="range" min="0" max="1" step="1" value="0" aria-label="本镜播放帧"><div class="mo-ticks" aria-label="已设关键帧"></div></div>'+
      '<div class="mo-editrow"><div class="mo-actions"><button type="button" data-mo="add">＋ 设关键帧</button><button type="button" data-mo="delete">删这一帧</button></div><div class="mo-step"><button type="button" data-mo="step-prev" aria-label="上个关键帧" title="上个关键帧（[）">‹</button><output data-mo-count></output><button type="button" data-mo="step-next" aria-label="下个关键帧" title="下个关键帧（]）">›</button></div></div>'+
      '<div class="mo-editrow"><button type="button" data-mo="smooth" title="保留关键帧位置和时刻，调整贝塞尔切线">一键平滑路径</button><label><input data-mo-link type="checkbox"> 联动两侧手柄</label></div><div class="mo-fit"><label for="mo-fit-level">录制降噪</label><select id="mo-fit-level" aria-label="轨迹平滑强度"><option value="raw">保留原始</option><option value="light">轻度</option><option value="standard" selected>标准</option><option value="strong">强</option></select><span data-mo-limit></span><button type="button" data-mo="optimize">精简记录帧</button><button type="button" data-mo="refit" hidden>重新处理上次录制</button><button type="button" data-mo="undo-fit" hidden>撤销轨迹修改</button></div>'+
      '<details class="mo-numbers"><summary>精调位置与角度</summary><div>'+
      numeric('y','离地高度','m',-360,360,.05)+numeric('z','前后位置','m',-360,360,.05)+numeric('distance','距瞄准点','m',.05,600,.05)+numeric('yaw','水平朝向','°',-180,180,1)+numeric('pitch','俯仰角','°',-89.5,89.5,.5)+numeric('roll','画面倾斜','°',-90,90,1)+numeric('fov','垂直视角','°',1,160,.1)+
      '</div></details><p class="mo-status" role="status" data-mo-status></p></div></section>';
  }
  function visibleKeys(keys,limit){
    if(keys.length<=limit)return keys;
    const last=keys.length-1;
    return Array.from({length:limit},(_,i)=>keys[Math.round(i*last/(limit-1))]);
  }
  function mount(api){
    const M=scope.JJMotion,T=scope.JJFilmTimeline,R=scope.JJPrevisRender,P=scope.JJPrevis;
    const root=api.root,pad=api.pad,plan=api.plan,box=root?.querySelector('.mo-editor');
    if(!box||!M||!pad||!plan)return {sync(){},destroy(){},busy:()=>false,active:()=>false,finish(){},open(){},close(){}};
    const controller=new AbortController(),signal=controller.signal;
    const on=(el,type,cb,extra={})=>el.addEventListener(type,cb,{...extra,signal});
    const $=sel=>box.querySelector(sel),action=k=>$('[data-mo="'+k+'"]');
    const control=$('.mo-controls'),scrub=$('#mo-time'),ticks=$('.mo-ticks'),tip=$('[data-mo-status]'),counter=$('[data-mo-count]');
    const surface=document.createElement('div');surface.className='mo-surface';
    pad.before(surface);surface.append(pad);
    const overlay=document.createElement('canvas');overlay.id='mo-overlay';overlay.hidden=true;overlay.tabIndex=0;
    overlay.setAttribute('aria-label','运动轨迹编辑画布');surface.append(overlay);
    const readout=document.createElement('output');readout.className='mo-readout';readout.hidden=true;readout.setAttribute('aria-live','off');surface.append(readout);
    const pen=overlay.getContext('2d'),stage=pad.closest('.pv-plan');
    let opened=false,view='plan',fitted=null,sideFit=null,contextId='',signature='',geometry=null,tickKey=null,markers=[];
    let pointer=null,armed=false,session=null,playing=0,recordFrame=0,closing=false,fitAfter=false,notice='',fieldEdit=null;
    let tWidth=0,tHeight=0,level='standard',lastEdit=null,lastTake=null,fieldSnapshot=null,contextScene=null;
    let targetSignature='';
    const strength=$('#mo-fit-level');
    const opts={position:'#dcf193',curve:'#a3e7df',handle:'#a3e7df',rotation:'#ffc07c',dark:'#1e3333'};
    const sameFrame=(a,b,span)=>Math.round(a*(span.frames-1))===Math.round(b*(span.frames-1));
    const fmt=t=>Number.isFinite(t)?t.toFixed(2):'—';
    const txt=(el,s)=>{if(el.textContent!==String(s))el.textContent=s;};
    function current(){
      const g=api.get(),scene=g.scene,span=T.shotAt(scene,g.clock);
      if(!span||!Object.hasOwn(categories,g.kind))return null;
      const owner=g.kind==='shots'?span.shot:scene[g.kind]?.find(o=>o.id===g.selected);
      const obj=g.kind==='lights'?scope.JJShotLighting.lamp(scene,span.shot,owner):owner;
      if(!obj)return null;
      const shot=span.shot,id=obj.id,kind=g.kind,track=M.track(shot,kind,id),u=M.uAt(scene,shot,g.clock);
      return {scene,span,shot,kind,id,obj,track,u,time:g.clock,locked:!!(g.locked||g.transportLocked||shot.locked||owner.locked||obj.locked),transportLocked:!!g.transportLocked,mainPlaying:!!g.playing,
        key:shot.id+'/'+kind+'/'+id,angular:kind!=='lights'||obj.kind!=='point',optical:kind==='shots'||kind==='lights'&&obj.kind!=='point'};
    }
    const coordinates=g=>M.pose(g.scene,g.kind,g.id,g.time);
    const at=(g,u)=>M.pose(g.scene,g.kind,g.id,M.timeAt(g.scene,g.shot,u));
    const preview=t=>(api.preview||api.seek)(t);
    const timeForFrame=(g,frame)=>M.timeAt(g.scene,g.shot,frame/Math.max(1,g.span.frames-1));
    const frameOf=(g,u)=>Math.round(clamp(u,0,1)*Math.max(0,g.span.frames-1));
    function setMessage(message){notice=message;txt(tip,message);}
    function invalidate(){geometry=null;signature='';tickKey=null;}
    const matchesTake=g=>lastTake?.shot===g.shot&&lastTake.kind===g.kind&&lastTake.id===g.id&&lastTake.frames===g.span.frames&&lastTake.expected===g.track;
    function haltReplay(){if(playing)cancelAnimationFrame(playing);playing=0;txt(action('replay'),'回放本镜');}
    function stopMain(){haltReplay();api.stop();}
    function setOpened(value){
      opened=value;control.hidden=!opened;overlay.hidden=!opened;readout.hidden=!opened;stage?.classList.toggle('mo-active',opened);
      action('open').setAttribute('aria-expanded',String(opened));txt(action('open'),opened?'结束编辑':'编辑关键帧');
      if(opened){notice='';invalidate();}else{haltReplay();clearGesture();sideFit=null;fitted=null;}
      sync();
    }
    function prepareFrame(g,u,patch){
      const keys=g.track,active=Object.keys(patch),startPatch={};
      if(u>0){
        const start=at(g,0);
        for(const f of active)if(Number.isFinite(start?.[f])&&!keys.some(k=>Number.isFinite(k[f])))startPatch[f]=start[f];
      }
      const additions=Number(!keys.some(k=>sameFrame(k.u,u,g.span)))+Number(Object.keys(startPatch).length>0&&!keys.some(k=>sameFrame(k.u,0,g.span)));
      if(additions&&keys.length+additions>M.capacity(g.shot)){setMessage('本镜此对象的关键帧已满，先优化轨迹或删去一帧。');return false;}
      if(Object.keys(startPatch).length)M.set(g.shot,g.kind,g.id,0,startPatch);
      return !!M.set(g.shot,g.kind,g.id,u,patch);
    }
    function safePose(g){
      const a=coordinates(g),fields=['x','y','z'];
      if(g.kind==='actors'||g.kind==='props')fields.push('stageTiltX','stageTiltZ','scaleX','scaleY','scaleZ');
      if(g.angular)fields.push('yaw');if(g.optical)fields.push('pitch');if(g.kind==='shots')fields.push('roll','fov');
      return Object.fromEntries(fields.filter(f=>Number.isFinite(a[f])).map(f=>[f,a[f]]));
    }
    function aim(g){
      if(!g.optical)return null;
      if(g.kind==='shots'){const base=R.cameraAt(g.scene,g.time,true);return {x:base.aimX,y:base.aimY,z:base.aimZ};}
      return (g.obj.aimTarget&&R.subjectPoint(g.scene,g.obj.aimTarget,g.time))||{x:g.obj.aimX,y:g.obj.aimY,z:g.obj.aimZ};
    }
    function toPatch(g,key,n){
      if(key!=='distance')return {[key]:n};
      const a=coordinates(g),target=aim(g);if(!target)return null;
      const dx=a.x-target.x,dy=a.y-target.y,dz=a.z-target.z,m=Math.hypot(dx,dy,dz);
      if(m<.0001)return null;
      return {x:target.x+n*dx/m,y:target.y+n*dy/m,z:target.z+n*dz/m};
    }
    function makeGeometry(g){
      const s=g.obj,sig=[g.key,g.span.frames,s.x,s.z,s.y,s.yaw,s.move,s.travel,s.aimX,s.aimZ,s.fov].join('|');
      if(sig===signature&&geometry?.track===g.track)return geometry;
      signature=sig;
      const knots=visibleKeys(g.track,75).map(k=>({key:k,pose:at(g,k.u)})).filter(k=>k.pose);
      const path=[];
      if(knots.length){
        const count=Math.min(g.span.frames-1,Math.max(32,Math.min(150,knots.length*5)));
        for(let i=0;i<=count;i++)path.push(at(g,count?i/count:0));
      }
      geometry={knots,path,track:g.track};return geometry;
    }
    function boundsMap(g,mode,w,h){
      const {path,knots}=makeGeometry(g),p=coordinates(g),points=[p,...path,...knots.map(k=>k.pose)].filter(Boolean);
      if(mode==='side'){
        const ax=points.map(v=>v.z),ay=points.map(v=>v.y);
        const left=Math.min(p.z-3,...ax)-.55,right=Math.max(p.z+3,...ax)+.55,bottom=Math.min(g.scene.groundY||0,...ay)-.65,top=Math.max(bottom+3.2,...ay)+.75;
        return {a:(left+right)/2,b:(top+bottom)/2,ha:Math.max((top-bottom)/.82,(right-left)*h/w/.82)};
      }
      const left=Math.min(p.x-1.6,...points.map(v=>v.x))-.7,right=Math.max(p.x+1.6,...points.map(v=>v.x))+.7;
      const bottom=Math.min(p.z-1.5,...points.map(v=>v.z))-.7,top=Math.max(p.z+1.5,...points.map(v=>v.z))+.7;
      return {a:(left+right)/2,b:(bottom+top)/2,ha:Math.max((top-bottom)/.83,(right-left)*h/w/.82)};
    }
    function transform(g,w,h){
      if(view==='plan'&&!fitted)return {
        project:p=>plan.planPoint(p.x,p.z),
        inverse:p=>plan.world(p.x,p.y)
      };
      const m=view==='side'?(sideFit ||= boundsMap(g,'side',w,h)):fitted,scale=h/m.ha;
      return {project:p=>({x:w/2+((view==='side'?p.z:p.x)-m.a)*scale,y:h/2-( (view==='side'?p.y:p.z)-m.b)*scale}),
        inverse:p=>view==='side'?{z:m.a+(p.x-w/2)/scale,y:m.b-(p.y-h/2)/scale}:{x:m.a+(p.x-w/2)/scale,z:m.b-(p.y-h/2)/scale},scale};
    }
    function line(a,b,color,width=1,dash=[]){
      if(!a||!b)return;pen.beginPath();pen.moveTo(a.x,a.y);pen.lineTo(b.x,b.y);pen.strokeStyle=color;pen.lineWidth=width;pen.setLineDash(dash);pen.stroke();pen.setLineDash([]);
    }
    function circle(p,r,fill,stroke,width=1.5){
      pen.beginPath();pen.arc(p.x,p.y,r,0,Math.PI*2);pen.fillStyle=fill;pen.fill();if(stroke){pen.strokeStyle=stroke;pen.lineWidth=width;pen.stroke();}
    }
    function diamond(p,r,fill,stroke){
      pen.beginPath();pen.moveTo(p.x,p.y-r);pen.lineTo(p.x+r,p.y);pen.lineTo(p.x,p.y+r);pen.lineTo(p.x-r,p.y);pen.closePath();pen.fillStyle=fill;pen.fill();pen.strokeStyle=stroke;pen.lineWidth=1.5;pen.stroke();
    }
    function pathline(points,map,color,width){
      pen.beginPath();let first=true;for(const p of points){if(!p)continue;const a=map.project(p);if(!a)continue;if(first){pen.moveTo(a.x,a.y);first=false;}else pen.lineTo(a.x,a.y);}
      pen.lineWidth=width;pen.strokeStyle=color;pen.stroke();
    }
    function glyph(g,kind,obj,pose,point,map,chosen){
      const side=view==='side',stroke=chosen?'#bed38c':'#85a49a',fill=chosen?'#536e55':'#3e5752';
      const scale=map.scale,ground=g.scene.groundY||0;
      pen.save();pen.translate(point.x,point.y);pen.strokeStyle=stroke;pen.fillStyle=fill;pen.lineWidth=1.2;
      if(kind==='shots'||kind==='lights'){
        const pitch=(pose.pitch||0)*radians,yaw=(pose.yaw||0)*radians;
        if(side){
          const groundY=(pose.y-ground)*scale;
          if(groundY>8){line({x:0,y:3},{x:0,y:Math.min(groundY,95)},'#687f73',1.1,[3,3]);line({x:-3,y:Math.min(groundY,95)},{x:3,y:Math.min(groundY,95)},stroke);}
          pen.scale(Math.cos(yaw)<0?-1:1,1);pen.rotate(-pitch);
        }else pen.rotate(yaw-Math.PI/2);
        if(kind==='shots'){
          pen.beginPath();pen.moveTo(-15,-6);pen.lineTo(-5,-6);pen.lineTo(-2,-3);pen.lineTo(2,-3);pen.lineTo(2,3);pen.lineTo(-14,5);pen.closePath();pen.fill();pen.stroke();
          pen.strokeRect(-13,-9,5,3);pen.beginPath();pen.moveTo(2,-3);pen.lineTo(7,-6);pen.lineTo(7,5);pen.lineTo(2,3);pen.closePath();pen.fill();pen.stroke();
        }else if(obj.kind==='point'){
          circle({x:0,y:0},5,fill,stroke);for(let i=0;i<8;i++){const t=i*Math.PI/4;line({x:7*Math.cos(t),y:7*Math.sin(t)},{x:10*Math.cos(t),y:10*Math.sin(t)},stroke);}
        }else{
          pen.fillStyle='#e3c4861f';pen.beginPath();pen.moveTo(3,-3);pen.lineTo(31,-12);pen.lineTo(31,12);pen.lineTo(3,3);pen.closePath();pen.fill();pen.fillStyle=fill;
          pen.beginPath();pen.moveTo(-11,-4);pen.lineTo(1,-6);pen.lineTo(4,-4);pen.lineTo(4,4);pen.lineTo(1,6);pen.lineTo(-11,4);pen.closePath();pen.fill();pen.stroke();line({x:5,y:-5},{x:5,y:5},'#e3c486',1.6);
        }
      }else if(kind==='actors'&&side){
        const tall=clamp((T.modelHeights?.[obj.model]||1.75)*scale,8,130);
        if(obj.model==='dog'||obj.model==='cat'){
          pen.beginPath();pen.ellipse(-tall*.08,-tall*.47,tall*.46,tall*.22,0,0,2*Math.PI);pen.fill();pen.stroke();circle({x:tall*.36,y:-tall*.72},tall*.16,fill,stroke);
          for(const x of [-.35,-.22,.16,.29])line({x:tall*x,y:-tall*.38},{x:tall*(x-.04),y:0},stroke,1.5);
        }else{
          circle({x:0,y:-tall*.87},Math.max(2,tall*.11),fill,stroke);
          line({x:0,y:-tall*.74},{x:0,y:-tall*.36},stroke,Math.max(2,tall*.13));line({x:-tall*.03,y:-tall*.67},{x:-tall*.12,y:-tall*.42},stroke,1.8);
          line({x:0,y:-tall*.36},{x:-tall*.09,y:0},stroke,2.2);line({x:tall*.02,y:-tall*.36},{x:tall*.1,y:0},stroke,2.2);
        }
      }else if(kind==='props'){
        const yaw=(pose.yaw||0)*radians;
        const width=side?(Math.abs(Math.cos(yaw))*(obj.d||.2)+Math.abs(Math.sin(yaw))*(obj.w||.2))*scale:(obj.w||.2)*scale;
        const height=side?(obj.h||.2)*scale:(obj.d||.2)*scale;pen.fillStyle='#748c7d29';
        if(!side)pen.rotate(yaw);
        const y=side?-height:-height/2;pen.fillRect(-width/2,y,width,height);pen.strokeRect(-width/2,y,width,height);
      }else{circle({x:0,y:0},4.2,fill,stroke);}
      pen.restore();
    }

    function backdrop(g,map,w,h){
      const side=view==='side',axes=side?['z','y']:['x','z'];
      pen.fillStyle='#203332';pen.fillRect(0,0,w,h);
      const a=map.inverse({x:0,y:h}),b=map.inverse({x:w,y:0}),step=[.25,.5,1,2,5,10,20,50].find(v=>v*map.scale>=28)||100;
      const loc=(x,y)=>map.project(side?{z:x,y}:{x,z:y});
      for(let x=Math.ceil(a[axes[0]]/step)*step;x<b[axes[0]];x+=step)line(loc(x,a[axes[1]]),loc(x,b[axes[1]]),'#39504e');
      for(let y=Math.ceil(a[axes[1]]/step)*step;y<b[axes[1]];y+=step)line(loc(a[axes[0]],y),loc(b[axes[0]],y),'#39504e');
      if(side){
        const ground=g.scene.groundY||0;
        line(loc(a.z,ground),loc(b.z,ground),'#8faba0',1.5);pen.fillStyle='#cfdfcb';pen.font='11px sans-serif';pen.fillText('地面',7,clamp(loc(a.z,ground).y-5,14,h-7));
      }
      pen.fillStyle='#c5dbcf';pen.font='11px sans-serif';pen.textAlign='left';pen.fillText(side?'↑ 高度':'↑ 纵深',9,17);pen.textAlign='right';pen.fillText(side?'纵深 →':'横向 →',w-9,h-7);pen.textAlign='left';
      for(const group of ['props','actors','lights','shots']){
        const objs=group==='shots'?[g.shot]:group==='lights'?scope.JJShotLighting.list(g.scene,g.shot):g.scene[group];
        for(const obj of objs){
          const pose=M.pose(g.scene,group,obj.id,g.time);if(!pose)continue;
          if(group==='props'&&R.propAt(g.scene,obj,g.time).visible===false||group==='actors'&&R.actorAt(g.scene,obj,g.time).visible===false)continue;
          const xy=map.project(pose);glyph(g,group,obj,pose,xy,map,obj.id===g.id);
          if(xy.x<0||xy.x>w||xy.y<0||xy.y>h||w<245)continue;
          if(group==='actors'||group==='shots'||obj.id===g.id){pen.fillStyle='#c4d9c9';pen.fillText(obj.name,xy.x+9,clamp(xy.y+17,15,h-6));}
        }
      }
    }
    function paint(g){
      const rect=surface.getBoundingClientRect(),w=rect.width,h=rect.height;if(w<2||h<2||!pen)return;
      const dpi=Math.min(2,window.devicePixelRatio||1);if(overlay.width!==Math.round(w*dpi)||overlay.height!==Math.round(h*dpi)){overlay.width=Math.round(w*dpi);overlay.height=Math.round(h*dpi);}
      tWidth=w;tHeight=h;pen.setTransform(overlay.width/w,0,0,overlay.height/h,0,0);pen.clearRect(0,0,w,h);pen.lineJoin='round';pen.lineCap='round';
      if(fitAfter){if(view==='side')sideFit=boundsMap(g,'side',w,h);else fitted=boundsMap(g,'plan',w,h);fitAfter=false;}
      const map=transform(g,w,h);if(view==='side'||fitted)backdrop(g,map,w,h);
      const {knots,path}=makeGeometry(g),pose=coordinates(g),center=pose&&map.project(pose);if(!center)return;
      const angular=pointer?.rotation||session?.rotates||fieldEdit?.dataset.moParam==='yaw'||fieldEdit?.dataset.moParam==='pitch';
      const field=(view==='side'||fieldEdit?.dataset.moParam==='pitch')&&g.optical?'pitch':'yaw';
      if(angular){
        const base=pointer?.pose||session?.startPose||knots.filter(k=>frameOf(g,k.key.u)<frameOf(g,g.u)).at(-1)?.pose||pose;
        const delta=field==='yaw'?angle(pose.yaw-base.yaw):pose.pitch-base.pitch;
        const direction=field==='yaw'?(delta<0?'向左转':'向右转'):(delta<0?'向下俯':'向上仰');
        txt(readout,(field==='yaw'?'水平 ':'俯仰 ')+rounded(pose[field])+'° · '+direction+' '+rounded(Math.abs(delta))+'°');
      }else{
        const origin=knots.filter(k=>frameOf(g,k.key.u)<frameOf(g,g.u)).at(-1)?.pose;
        const d=origin&&Number.isFinite(pose[field])?angle(pose[field]-origin[field]):0;
        const name=g.kind==='shots'?'机高':g.kind==='lights'?'灯高':'高度';
        txt(readout,name+' '+rounded(pose.y)+' m'+(g.angular?' · '+(field==='yaw'?'水平 ':'俯仰 ')+rounded(pose[field])+'°':'')+
          (origin&&Math.abs(d)>=.1?'（'+(d>0?'+':'')+rounded(d)+'°）':''));
      }
      markers=[];const mark=(hit,p,r)=>{if(p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h)markers.push({...hit,px:p.x,py:p.y,r});};
      if(path.length){pathline(path,map,'#1b3530',5);pathline(path,map,opts.curve,2.3);}
      for(const {key,pose:point} of knots){const p=map.project(point);if(!p)continue;diamond(p,4.6,opts.dark,opts.curve);mark({type:'key',u:key.u,pose:point},p,10);}
      if(session&&session.samples.length){const trace=session.samples.map(v=>({...session.startPose,...v}));pathline(trace,map,'#ffd08c',2.6);}
      const selectedKey=g.track.find(k=>sameFrame(k.u,g.u,g.span));
      const focused=selectedKey&&{key:selectedKey,pose};
      if(focused&&!session){
        const axes=view==='side'?['z','y']:['x','z'];
        if(axes.some(f=>Number.isFinite(focused.key[f])))for(const side of ['in','out']){
          const dir=side==='in'?-1:1;
          if(!g.track.some(k=>(k.u-focused.key.u)*dir>1e-7&&axes.some(f=>Number.isFinite(k[f]))))continue;
          const offset=M.handle(g.shot,g.kind,g.id,focused.key.u,side)||{};
          const base=focused.pose,end=map.project({x:base.x+(offset.x||0),y:base.y+(offset.y||0),z:base.z+(offset.z||0)}),pt=map.project(base);
          let dx=end.x-pt.x,dy=end.y-pt.y,len=Math.hypot(dx,dy);if(len<.01){dx=dir;dy=0;len=1;}
          const d=Math.max(24,len),display={x:pt.x+dx/len*d,y:pt.y+dy/len*d};
          line(pt,display,opts.handle,1,[3,3]);circle(display,4.6,opts.handle,'#153b34');
          mark({type:side,u:focused.key.u,pose:base,offset:{...offset}},display,13);
        }
      }
      circle(center,8,opts.dark,opts.position,2);line({x:center.x-4,y:center.y},{x:center.x+4,y:center.y},opts.position,1.5);line({x:center.x,y:center.y-4},{x:center.x,y:center.y+4},opts.position,1.5);
      mark({type:'body',u:g.u,pose},center,16);
      if(g.angular&&(view==='plan'||g.optical)){
        const yaw=(pose.yaw||0)*radians,pitch=(pose.pitch||0)*radians;
        const k=view==='plan'?{x:Math.sin(yaw),y:-Math.cos(yaw)}:{x:(Math.cos(yaw)<0?-1:1)*Math.cos(pitch),y:-Math.sin(pitch)};
        const len=Math.min(43,Math.max(25,h*.15)),tip={x:center.x+k.x*len,y:center.y+k.y*len};
        line({x:center.x+k.x*11,y:center.y+k.y*11},tip,opts.rotation,1.6);
        pen.beginPath();pen.moveTo(tip.x+k.x*4,tip.y+k.y*4);pen.lineTo(tip.x-k.x*4-k.y*4.5,tip.y-k.y*4+k.x*4.5);pen.lineTo(tip.x-k.x*4+k.y*4.5,tip.y-k.y*4-k.x*4.5);pen.closePath();pen.fillStyle=opts.rotation;pen.fill();mark({type:'turn',u:g.u,pose},tip,15);
      }
    }

    function updateInputs(g){
      const pose=coordinates(g),target=aim(g);
      for(const input of box.querySelectorAll('[data-mo-param]')){
        const key=input.dataset.moParam;
        const available=!(['pitch','distance'].includes(key)&&!g.optical)&&!(['fov','roll'].includes(key)&&g.kind!=='shots')&&!(key==='yaw'&&!g.angular);
        input.closest('label').hidden=!available;if(!available)continue;
        input.disabled=g.locked||armed||!!session;
        const value=key==='distance'&&target?Math.hypot(pose.x-target.x,pose.y-target.y,pose.z-target.z):pose[key];
        if(document.activeElement!==input&&Number.isFinite(value))input.value=String(rounded(key==='yaw'?angle(value):value));
      }
    }
    function interruptEdit(){
      const changed=Boolean(session||armed||pointer||fieldEdit);
      const p=pointer;
      if(p?.applied&&M.track(p.g.shot,p.g.kind,p.g.id)===p.applied)
        M.restoreTrack(p.g.shot,p.g.kind,p.g.id,p.original);
      if(fieldSnapshot&&fieldSnapshot.applied===M.track(fieldSnapshot.g.shot,fieldSnapshot.g.kind,fieldSnapshot.g.id)){
        const f=fieldSnapshot;M.restoreTrack(f.g.shot,f.g.kind,f.g.id,f.original);
      }
      fieldEdit=null;fieldSnapshot=null;teardownRecording();
      if(changed){invalidate();notice='已锁定。未完成的调整已取消。';queueMicrotask(()=>{if(!closing)api.draw();});}
    }
    function sync(){
      if(closing)return;
      const state=api.get(),target=$('[data-mo-target]');
      const objects=Object.keys(categories).flatMap(kind=>state.scene[kind].map(o=>[kind,o.id,o.name,!!o.locked]));
      const listKey=JSON.stringify(objects);
      if(targetSignature!==listKey){
        targetSignature=listKey;target.replaceChildren();
        for(const [kind,title] of Object.entries(categories)){
          const group=document.createElement('optgroup');group.label=title;
          for(const [k,id,name,locked] of objects)if(k===kind){
            const option=new Option(name,id);option.dataset.kind=k;option.disabled=locked;group.append(option);
          }
          if(group.children.length)target.append(group);
        }
      }
      target.disabled=!!(armed||session||state.transportLocked||state.sceneLocked);
      target.value=state.selected;
      const g=current();if(!g){
        if(session||armed||pointer||fieldEdit)interruptEdit();
        haltReplay();action('open').disabled=true;action('record').disabled=true;return;
      }
      if(g.key!==contextId||contextScene!==g.scene){
        if(session||armed||pointer||fieldEdit)interruptEdit();haltReplay();
        contextId=g.key;contextScene=g.scene;fieldEdit=null;fieldSnapshot=null;sideFit=null;fitted=null;notice='';invalidate();
      }
      if(g.locked&&(session||armed||pointer||fieldEdit))interruptEdit();
      if(g.transportLocked&&playing)haltReplay();
      action('open').disabled=false;action('record').disabled=g.locked||g.span.frames<2;
      txt($('[data-mo-summary]'),'第 '+(g.span.index+1)+' 镜 · '+g.obj.name);
      const recording=!!session,ready=armed&&!recording;
      action('record').classList.toggle('mo-hot',recording||ready);
      action('record').setAttribute('aria-pressed',String(recording||ready));txt(action('record').querySelector('span'),recording?'完成录制':ready?'结束待录':'录移动');
      const auto=root.querySelector('[data-stage-auto-key]'),quick=root.querySelector('[data-stage-set-key]');
      if(auto){
        auto.disabled=g.locked||ready||recording||!g.track.length||g.span.frames<2;
        auto.setAttribute('aria-pressed',String(!!g.track.length&&M.autoMode(g.shot,g.kind,g.id)===true));
        auto.title=g.track.length?'换到另一时刻，移动、旋转或缩放后自动设帧':'先在当前时刻设一个关键帧';
      }
      if(quick)quick.disabled=g.locked||ready||recording;
      if(!opened)return;
      box.dataset.moState=recording?'recording':ready?'armed':playing?'playing':'editing';
      for(const tab of box.querySelectorAll('[data-mo-view]')){tab.setAttribute('aria-pressed',String(view===tab.dataset.moView));tab.disabled=recording||ready;}
      const frame=frameOf(g,g.u),key=g.track.find(k=>sameFrame(k.u,g.u,g.span)),n=g.track.length;
      scrub.max=String(Math.max(0,g.span.frames-1));scrub.value=String(frame);scrub.disabled=g.transportLocked||recording||ready||g.span.frames<2;
      txt($('[data-mo-clock]'),fmt(frame/24)+' / '+fmt(g.span.frames/24)+' 秒 · 帧 '+frame);
      const markerLimit=clamp(Math.floor((surface.clientWidth||480)/14),15,75);
      if(tickKey?.track!==g.track||tickKey.limit!==markerLimit||tickKey.frames!==g.span.frames){
        tickKey={track:g.track,limit:markerLimit,frames:g.span.frames};
        ticks.replaceChildren(...visibleKeys(g.track,markerLimit).map(k=>{
          const b=document.createElement('button');b.type='button';b.dataset.moTick=String(k.u);b.style.left=(k.u*100)+'%';
          const label='跳到 '+fmt(frameOf(g,k.u)/24)+' 秒关键帧';b.title=label;b.setAttribute('aria-label',label);return b;
        }));
      }
      for(const b of ticks.children){b.disabled=recording||ready||g.transportLocked;b.setAttribute('aria-current',String(sameFrame(Number(b.dataset.moTick),g.u,g.span)));}
      action('add').disabled=g.locked||ready||recording;txt(action('add'),key?'更新关键帧':'＋ 设关键帧');
      action('delete').disabled=!key||ready||recording||g.locked;action('replay').disabled=ready||recording||g.transportLocked||g.span.frames<2;
      action('step-prev').disabled=!g.track.some(k=>frameOf(g,k.u)<frame)||ready||recording||g.transportLocked;action('step-next').disabled=!g.track.some(k=>frameOf(g,k.u)>frame)||ready||recording||g.transportLocked;
      action('smooth').disabled=g.locked||ready||recording||g.track.filter(k=>['x','y','z'].some(f=>Number.isFinite(k[f]))).length<3;
      action('fit').disabled=recording||ready;
      strength.value=level;strength.disabled=g.locked||ready||recording;
      const limits=M.fitLevels[level];
      txt($('[data-mo-limit]'),level==='raw'?'逐帧保留':'误差上限 '+rounded(limits.metres*100)+' cm / '+limits.degrees+'°');
      action('optimize').disabled=g.locked||ready||recording||n<3||level==='raw';
      const canRefit=matchesTake(g)&&(lastTake.level!==level||lastTake.failed);
      action('refit').hidden=!canRefit;action('refit').disabled=!canRefit||g.locked||ready||recording;
      const undoable=lastEdit?.shot===g.shot&&lastEdit.kind===g.kind&&lastEdit.id===g.id&&lastEdit.after===g.track;
      action('undo-fit').hidden=!undoable;action('undo-fit').disabled=g.locked||ready||recording||!undoable;
      action('cancel').hidden=!(recording||ready);
      txt(counter,key?'关键帧 '+(g.track.indexOf(key)+1)+' / '+n:n+' 个关键帧');
      let message=notice;
      if(recording)message=session.rotates?'正在录转向。拖橙色箭头转动，松手会留下停顿。':'正在录走位。可松手停顿，接着拖；点「完成录制」收尾。';
      else if(ready)message=(view==='side'?'侧视录 Z/Y':'顶视录 X/Z')+' · 拖动录走位，拖橙色箭头录转向。';
      else if(g.locked&&!message)message='已锁定。可查看关键帧、切换视角和回放。';
      else if(!message)message='拖亮点走位'+(g.angular?'，拖橙色箭头转向':'')+'。选关键帧后拖青色手柄修弧线。';
      txt(tip,message);updateInputs(g);paint(g);
    }
    function clearGesture(){
      const id=pointer?.id;pointer=null;
      if(id!=null&&overlay.hasPointerCapture?.(id))overlay.releasePointerCapture(id);
    }
    function localPoint(e){const r=overlay.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    function hitAt(pos){
      const candidates=markers.map(m=>({m,d:Math.hypot(pos.x-m.px,pos.y-m.py)})).filter(a=>a.d<=a.m.r);
      candidates.sort((a,b)=>a.d-b.d||(a.m.type==='body'?-1:b.m.type==='body'?1:0));return candidates[0]?.m;
    }
    function selectAt(pos,g,map){
      let id=null;
      if(view==='plan'&&!fitted)id=plan.hitAll(pos.x,pos.y).find(id=>id!==g.id&&!P.selectObject(g.scene,id)?.obj.locked);
      else{
        let nearest=13;
        for(const group of ['actors','props','lights','shots'])for(const obj of group==='shots'?[g.shot]:g.scene[group]){
          if(obj.locked)continue;
          const pose=M.pose(g.scene,group,obj.id,g.time),xy=pose&&map.project(pose);if(!xy)continue;
          const d=Math.hypot(pos.x-xy.x,pos.y-xy.y);if(d<nearest&&obj.id!==g.id){nearest=d;id=obj.id;}
        }
      }
      const item=id&&P.selectObject(g.scene,id);if(item)api.select(item.key,id,item.key==='shots');
    }
    function startPointer(e){
      if(!opened||pointer||e.button!==0)return;const g=current();if(!g||g.transportLocked)return;
      const pos=localPoint(e),map=transform(g,tWidth,tHeight),hit=hitAt(pos)||((armed||session&&!session.rotates)?{type:'body'}:null);
      if(!hit){if(!armed&&!session)selectAt(pos,g,map);return;}
      if(g.locked){
        if(hit.type==='key')api.seek(M.timeAt(g.scene,g.shot,hit.u));
        return;
      }
      e.preventDefault();stopMain();const isRecording=armed||!!session;
      if(session&&((hit.type==='turn')!==session.rotates)){setMessage('这次正在录制同一种动作。');return;}
      if(!isRecording&&hit.type==='key'&&!sameFrame(hit.u,g.u,g.span)){preview(M.timeAt(g.scene,g.shot,hit.u));sync();}
      const ctx=current(),pose=coordinates(ctx),center=map.project(pose),startAngle=Math.atan2(pos.x-center.x,center.y-pos.y)/radians;
      pointer={id:e.pointerId,g:ctx,hit:hit.type,side:hit.type==='in'||hit.type==='out'?hit.type:null,
        pose,offset:hit.offset,origin:pos,world:map.inverse(pos),map,center,startAngle,moved:false,started:false,
        u:isRecording?ctx.u:hit.u??ctx.u,rotation:hit.type==='turn',record:isRecording,original:ctx.track};
      overlay.setPointerCapture(e.pointerId);overlay.focus({preventScroll:true});
      if(isRecording){
        pointer.side=null;
        if(!session)beginRecord(ctx,pointer.rotation);
        if(!session){clearGesture();return;}
        pointer.pose={...coordinates(ctx),...session.values};pointer.center=map.project(pointer.pose);pointer.startAngle=Math.atan2(pos.x-pointer.center.x,pointer.center.y-pos.y)/radians;
      }else if(hit.type==='key')setMessage('已选 '+fmt(frameOf(ctx,pointer.u)/24)+' 秒的关键帧。');
      if(!pointer.side&&!pointer.rotation)pointer.settle=api.surfaceMove?.(ctx.scene,ctx.time,ctx.kind,ctx.obj,pointer.pose);
    }
    function pointerPatch(p,pos,fine){
      if(p.rotation){
        const k=view==='side'?'pitch':'yaw',dx=pos.x-p.center.x,dy=pos.y-p.center.y;
        if(Math.hypot(dx,dy)<3)return null;
        if(view==='side'){
          const initial=Math.atan2(p.center.y-p.origin.y,Math.abs(p.origin.x-p.center.x))/radians;
          return {pitch:rounded(clamp((p.pose.pitch||0)+Math.atan2(-dy,Math.abs(dx))/radians-initial,-89.5,89.5))};
        }
        return {[k]:rounded(angle((p.pose.yaw||0)+angle(Math.atan2(dx,-dy)/radians-p.startAngle)))};
      }
      const atPoint=p.map.inverse(pos),data={};
      if(!atPoint||!p.world)return null;
      const names=view==='side'?['y','z']:['x','z'];
      const movement=Object.fromEntries(names.map(k=>[k,atPoint[k]-p.world[k]]));
      const delta=p.side?movement:(api.constrain?.(p.pose,movement,fine,p.record?'free':undefined)||movement);
      for(const [k,value] of Object.entries(p.settle?p.settle(delta):delta))if(Number.isFinite(value)){
        data[k]=rounded(clamp(p.side?(p.offset?.[k]||0)+value:(p.pose[k]||0)+value,-360,360));
      }
      return Object.keys(data).length?data:null;
    }
    function movePointer(e){
      const p=pointer;if(!p||p.id!==e.pointerId)return;
      const g=current();if(!g||g.locked||g.key!==p.g.key||g.scene!==p.g.scene){interruptEdit();return;}
      const pos=localPoint(e);if(!p.moved&&Math.hypot(pos.x-p.origin.x,pos.y-p.origin.y)<2)return;
      const patch=pointerPatch(p,pos,e.shiftKey);if(!patch)return;p.moved=true;
      if(p.record){
        if(!session)return;
        if(session.rotates&&Object.hasOwn(patch,'yaw'))patch.yaw=session.values.yaw+angle(patch.yaw-session.values.yaw);
        Object.assign(session.values,patch);capture(performance.now(),true);return;
      }
      if(!p.started){api.before();p.started=true;}
      let ok;
      if(p.side){
        const value={...p.offset,...patch},g=p.g;
        ok=M.setHandle(g.shot,g.kind,g.id,p.u,p.side,value);
        if(ok&&$('[data-mo-link]').checked){
          const sign=p.side==='in'?-1:1,other=p.side==='in'?'out':'in',mirrored={};
          for(const [axis,v] of Object.entries(value)){
            const points=g.track.filter(k=>Number.isFinite(k[axis])),index=points.findIndex(k=>sameFrame(k.u,p.u,g.span));
            const near=points[index+sign],far=points[index-sign];
            if(index>=0&&near&&far)mirrored[axis]=v*(far.u-p.u)/(near.u-p.u);
          }
          if(Object.keys(mirrored).length)M.setHandle(g.shot,g.kind,g.id,p.u,other,mirrored);
        }
      }
      else ok=prepareFrame(p.g,p.u,patch);
      if(ok){p.applied=M.track(p.g.shot,p.g.kind,p.g.id);invalidate();api.draw();}else setMessage('此处暂时不能再加关键帧。');
    }
    function endPointer(e){
      if(!pointer||pointer.id!==e.pointerId)return;
      if(current()?.locked){interruptEdit();return;}
      if(pointer.record&&session&&e.type==='pointerup')movePointer(e);
      if(!pointer)return;
      const p=pointer;clearGesture();
      if(p.started){api.commit(false);invalidate();sync();}
      else if(!p.record&&p.hit==='key'){api.seek(M.timeAt(p.g.scene,p.g.shot,p.u));sync();}
    }
    function arm(){
      const g=current();if(!g||g.locked||g.span.frames<2)return;stopMain();
      if(!opened)setOpened(true);clearGesture();
      if(frameOf(g,g.u)>=g.span.frames-1)api.seek(g.span.start);
      armed=true;notice='';sync();
    }
    function beginRecord(g,rotates){
      if(g.locked||g.span.frames<2)return;
      const start=frameOf(g,g.u);if(start>=g.span.frames-1)return;
      const fields=rotates?[view==='side'?'pitch':'yaw']:view==='side'?['z','y']:['x','z'];
      const initial=coordinates(g),values=Object.fromEntries(fields.map(k=>[k,initial[k]||0]));
      session={g,fields,rotates,t0:performance.now(),start,frame:start,startPose:{...initial},values,samples:[{u:start/(g.span.frames-1),...values}]};
      armed=false;
      function tick(now){recordFrame=0;if(!session||closing)return;capture(now,false);if(session)recordFrame=requestAnimationFrame(tick);}
      recordFrame=requestAnimationFrame(tick);sync();
    }
    function capture(now,force){
      const s=session;if(!s)return;
      const active=api.get();
      if(active.locked||active.transportLocked||active.scene!==s.g.scene){interruptEdit();return;}
      const last=s.g.span.frames-1,frame=recordingFrame(s.start,s.frame,last,now-s.t0);
      if(frame!==s.frame||force){
        const u=frame/last,item={u,...s.values};
        if(frame===s.frame){if(frame!==s.start)s.samples[s.samples.length-1]=item;}
        else{
          // A slow render can span several frames. Keep the preceding hold until the input actually arrives.
          for(let f=s.frame+1;f<frame;f++)s.samples.push({...s.samples.at(-1),u:f/last});
          s.samples.push(item);
        }
        s.frame=frame;M.preview(s.g.shot,s.g.kind,s.g.id,u,Object.hasOwn(s.values,'yaw')?{...s.values,yaw:angle(s.values.yaw)}:s.values);
        preview(timeForFrame(s.g,frame));sync();
      }
      if(frame>=last)finish();
    }
    function teardownRecording(){
      if(recordFrame)cancelAnimationFrame(recordFrame);recordFrame=0;
      const s=session;if(s)M.preview(s.g.shot,s.g.kind,s.g.id,0,null);
      session=null;armed=false;clearGesture();return s;
    }
    function cancelRecord(refresh=true){
      if(!session&&!armed)return;const s=teardownRecording();notice='已取消录制。';
      if(refresh){if(s)api.seek(timeForFrame(s.g,s.start));api.draw();sync();}
    }
    function guardsFor(s,stop){
      const n=s.g.span.frames-1,g=s.g,fields=s.fields.filter(f=>!M.track(g.shot,g.kind,g.id).some(k=>Number.isFinite(k[f])));
      if(!fields.length)return {};
      function guards(start,end){
        if(start>end)return [];
        const pts=[];let previous=null;
        for(let f=start;f<=end;f++){
          const u=f/n,pose=at(g,u),p={u};
          for(const key of fields)p[key]=key==='yaw'&&previous?previous[key]+angle(pose[key]-previous[key]):pose[key];
          previous=p;pts.push(p);
        }
        return M.guardPath(pts,fields);
      }
      return {before:guards(0,s.start-1),after:guards(stop+1,n)};
    }
    function remember(g,prior){
      lastEdit={shot:g.shot,kind:g.kind,id:g.id,before:prior,after:M.track(g.shot,g.kind,g.id)};
    }
    function publishTrack(g,candidate,prior){
      const rows=M.track(candidate,g.kind,g.id);
      api.before();if(!M.restoreTrack(g.shot,g.kind,g.id,rows))return false;
      remember(g,prior);invalidate();return true;
    }
    function temporaryShot(g){
      const shot={...g.shot};if(shot.motion)shot.motion={...shot.motion};M.noteFrames(shot,g.span.frames);return shot;
    }
    function finish(){
      if(!session){if(armed){armed=false;notice='';sync();}return false;}
      const g=current();if(!g||g.locked||g.key!==session.g.key||g.scene!==session.g.scene){interruptEdit();return false;}
      const s=teardownRecording(),stop=s.frame;
      if(stop===s.start){notice='尚未录到一帧移动。';api.draw();sync();return false;}
      lastTake={shot:g.shot,kind:g.kind,id:g.id,frames:g.span.frames,expected:g.track,original:g.track,samples:s.samples,
        start:s.start,stop,fields:s.fields,guards:guardsFor(s,stop),failed:false,level:null};
      return applyTake(g);
    }
    function applyTake(g){
      if(!matchesTake(g)||g.locked)return false;
      const s=lastTake,n=s.frames-1,trial=temporaryShot(g),fitted=M.fitRecording(s.samples,s.fields,level);
      M.restoreTrack(trial,g.kind,g.id,s.original);s.failed=true;
      const ok=fitted&&M.replaceRange(trial,g.kind,g.id,s.start/n,s.stop/n,s.fields,fitted.points,s.guards);
      if(!ok){notice='轨迹点数超出本镜容量。可提高平滑强度后重新处理上次录制。';api.draw();sync();return false;}
      if(!publishTrack(g,trial,g.track)){api.draw();sync();return false;}
      s.failed=false;s.level=level;s.expected=M.track(g.shot,g.kind,g.id);
      const deviation=fitted.position?rounded(fitted.peak*100)+' cm':rounded(fitted.peak)+'°';
      notice='已录 '+fmt((s.stop-s.start)/24)+' 秒，'+fitted.sourceCount+' 个采样 → '+fitted.points.length+' 个关键帧，最大偏差 '+deviation+'。';
      api.commit(false);sync();return true;
    }
    function optimize(g){
      const trial=temporaryShot(g),result=M.optimizeTrack(trial,g.kind,g.id,level);
      if(!result.changed){notice='当前轨迹已足够精简。';sync();return;}
      if(publishTrack(g,trial,g.track)){
        notice='位置关键帧 '+result.positionBefore+' → '+result.positionAfter+'，最大偏差 '+rounded(result.metres*100)+' cm。';
        api.commit(false);
      }
      sync();
    }
    function replay(){
      if(playing){haltReplay();return;}const g=current();if(!g||armed||session||g.transportLocked||g.span.frames<2)return;
      api.stop();clearGesture();const start=performance.now(),n=g.span.frames-1;let previous=-1;txt(action('replay'),'暂停回放');
      function update(now){playing=0;if(closing||!opened)return;
        const frame=Math.min(n,Math.floor((now-start)*24/1000));
        if(frame!==previous){previous=frame;preview(timeForFrame(g,frame));}
        if(frame<n)playing=requestAnimationFrame(update);else{haltReplay();api.seek(timeForFrame(g,frame));sync();}
      }
      playing=requestAnimationFrame(update);
    }
    function click(e){
      const quick=e.target.closest('[data-stage-set-key],[data-stage-auto-key]');
      if(quick){
        const g=current();if(!g||g.locked||armed||session||quick.disabled)return;
        stopMain();
        if(quick.hasAttribute('data-stage-auto-key')){
          M.armAuto(g.shot,g.kind,g.id,M.autoMode(g.shot,g.kind,g.id)!==true);
        }else{
          api.before();
          if(M.set(g.shot,g.kind,g.id,g.u,safePose(g))){invalidate();api.commit(false);}
          else setMessage('本镜关键帧已满。');
        }
        sync();return;
      }
      const open=e.target.closest('[data-motion-open]'),b=e.target.closest('[data-mo],[data-mo-view],[data-mo-tick]');
      if(open){
        if(!opened)setOpened(true);
        if(open.dataset.motionOpen==='record'&&!armed&&!session)arm();
        box.scrollIntoView({block:'center',behavior:'instant'});return;
      }
      if(!b||!box.contains(b))return;const g=current();if(!g)return;
      const a=b.dataset.mo;
      if(a==='open'){if(opened){finish();setOpened(false);}else setOpened(true);return;}
      if(a==='record'){if(session||armed)finish();else arm();return;}
      if(a==='cancel'){cancelRecord();return;}
      if(armed||session)return;
      if(b.dataset.moView){haltReplay();view=b.dataset.moView;sideFit=null;fitted=null;notice='';sync();return;}
      if(a==='fit'){fitAfter=true;sync();return;}
      if(a==='replay'){replay();return;}
      if(g.transportLocked)return;
      stopMain();
      if(b.hasAttribute('data-mo-tick')){api.seek(M.timeAt(g.scene,g.shot,Number(b.dataset.moTick)));sync();return;}
      const frame=frameOf(g,g.u);
      if(a==='step-prev'||a==='step-next'){
        const next=a==='step-prev'?g.track.filter(k=>frameOf(g,k.u)<frame).at(-1):g.track.find(k=>frameOf(g,k.u)>frame);
        if(next)api.seek(M.timeAt(g.scene,g.shot,next.u));sync();return;
      }
      if(g.locked)return;
      if(a==='refit'){applyTake(g);return;}
      if(a==='smooth'){
        const trial=temporaryShot(g);
        if(M.smoothPath(trial,g.kind,g.id)&&publishTrack(g,trial,g.track)){notice='已平滑路径，可拖动手柄微调。';api.commit(false);}
        else notice='当前路径已平滑。';
        sync();return;
      }
      if(a==='optimize'){optimize(g);return;}
      if(a==='undo-fit'){
        if(lastEdit?.shot===g.shot&&lastEdit.kind===g.kind&&lastEdit.id===g.id&&lastEdit.after===g.track){
          const previous=lastEdit.before;api.before();M.restoreTrack(g.shot,g.kind,g.id,previous);
          lastEdit=null;invalidate();notice='已恢复上次轨迹修改前的关键帧。';api.commit(false);
        }
        sync();return;
      }
      if(a==='add'){
        api.before();const ok=prepareFrame(g,g.u,safePose(g));
        if(ok){notice='已设置本镜 '+fmt(frame/24)+' 秒的姿态。';invalidate();api.commit(false);}
      }else if(a==='delete'&&g.track.some(k=>sameFrame(k.u,g.u,g.span))){
        api.before();M.remove(g.shot,g.kind,g.id,g.u);notice='已移除此关键帧。';invalidate();api.commit(false);
      }
      sync();
    }
    function adjustNumber(input,finishEdit){
      const g=current();if(!g||g.locked||session||armed||!opened)return;
      const key=input.dataset.moParam,n=input.valueAsNumber;if(!Number.isFinite(n)||n<Number(input.min)||n>Number(input.max))return;
      const patch=toPatch(g,key,n);if(!patch)return;
      if(fieldEdit!==input){api.before();fieldEdit=input;fieldSnapshot={g,original:g.track};}
      if(prepareFrame(g,g.u,patch)){fieldSnapshot.applied=M.track(g.shot,g.kind,g.id);notice='已记录 '+fmt(frameOf(g,g.u)/24)+' 秒的调整。';invalidate();api.draw();}
      if(finishEdit){fieldEdit=null;fieldSnapshot=null;api.commit(false);}
    }
    on(root,'click',click);
    on(root,'click',e=>{
      if(box.contains(e.target)||e.target===overlay||e.target.closest('[data-motion-open]'))return;
      if(session||armed)setTimeout(()=>{if(!closing&&(session||armed))finish();},0);
      if(playing)haltReplay();
    },{capture:true});
    on(scrub,'input',()=>{if(session||armed)return;const g=current();if(!g||g.transportLocked)return;stopMain();notice='';preview(timeForFrame(g,+scrub.value));sync();});
    on(scrub,'change',()=>{const g=current();if(g&&!g.transportLocked&&!session&&!armed)api.seek(timeForFrame(g,+scrub.value));});
    on($('[data-mo-target]'),'change',e=>{
      if(session||armed||api.get().transportLocked)return;
      const option=e.target.selectedOptions[0];
      if(option){stopMain();api.select(option.dataset.kind,option.value,option.dataset.kind==='shots');sync();}
    });
    const keyCommand=e=>{
      if(!opened||session||armed||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
        e.target.closest?.('input:not([type=range]),select,textarea,[contenteditable="true"]'))return;
      const command={Delete:'delete',Insert:'add',BracketLeft:'step-prev',BracketRight:'step-next'}[e.code]||({Delete:'delete',Insert:'add'}[e.key]);
      if(!command)return;e.preventDefault();e.stopPropagation();if(!e.repeat)action(command).click();
    };
    on(box,'keydown',keyCommand);on(overlay,'keydown',keyCommand);
    on(strength,'change',()=>{
      const g=current();if(!g||g.locked||armed||session||!Object.hasOwn(M.fitLevels,strength.value)){sync();return;}
      level=strength.value;notice='';sync();
    });
    on(box,'input',e=>{if(e.target.matches('[data-mo-param]'))adjustNumber(e.target,false);});
    on(box,'change',e=>{if(e.target.matches('[data-mo-param]'))adjustNumber(e.target,true);});
    on(box,'focusout',e=>{if(fieldEdit===e.target){if(current()?.locked){interruptEdit();return;}fieldEdit=null;fieldSnapshot=null;api.commit(false);}});
    on(overlay,'pointerdown',startPointer);on(overlay,'pointermove',movePointer);on(overlay,'pointerup',endPointer);
    on(overlay,'pointercancel',e=>{if(pointer?.id===e.pointerId){if(session||armed)cancelRecord();else endPointer(e);}});
    on(overlay,'lostpointercapture',e=>{if(pointer?.id===e.pointerId)endPointer(e);});
    on(window,'keydown',e=>{if(e.key==='Escape'&&(armed||session)){e.preventDefault();cancelRecord();}});
    on(document,'visibilitychange',()=>{if(document.hidden){haltReplay();finish();}});
    on(window,'pagehide',()=>{haltReplay();finish();});
    const resize=new ResizeObserver(()=>{if(opened&&!closing)sync();});resize.observe(surface);
    function destroy(){
      if(closing)return;closing=true;haltReplay();teardownRecording();clearGesture();resize.disconnect();controller.abort();
      stage?.classList.remove('mo-active');if(surface.isConnected){surface.before(pad);surface.remove();}
    }
    api.signal?.addEventListener('abort',destroy,{once:true});
    sync();
    return {sync,busy:()=>!!(session||armed||pointer||playing),active:()=>opened,finish,open:(record=false)=>{if(!opened)setOpened(true);if(record&&!armed&&!session)arm();},
      close:()=>{finish();setOpened(false);},destroy};
  }
  scope.JJMotionEditor=Object.freeze({markup,mount,recordingFrame});
})(globalThis);
