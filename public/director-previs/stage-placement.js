(function(scope){
  'use strict';
  const limit=(n,a,b)=>Math.max(a,Math.min(b,n)),round=n=>Math.round(n*1000)/1000;
  const locks=[['free','自由','F5'],['x','X','F6'],['y','Y','F7'],['z','Z','F8']];
  function buttons(toolbar=false){return '<span class="pd-axis-switch" role="group" aria-label="移动方向">'+(toolbar?'<button type="button" data-force-ground aria-pressed="false" aria-keyshortcuts="F4" title="移动后贴合地面或承托面（F4）">F4 强制落地</button>':'')+locks.map(([axis,label,key])=>'<button type="button" data-axis-toggle="'+axis+'" aria-pressed="'+(axis==='free')+'" aria-keyshortcuts="'+key+'" title="'+(axis==='free'?'清除全部轴锁':'切换 '+label+' 方向')+'（'+key+'）">'+key+' '+label+'</button>').join('')+'</span>';}
  function controls(){return '<div class="pd-precision"><div class="pd-axes"><input type="hidden" id="pd-axis" value="free">'+buttons()+'<label>网格吸附 <select id="pd-grid" aria-label="网格吸附"><option value="0">连续</option><option value=".01">1 厘米</option><option value=".1">10 厘米</option><option value=".5">50 厘米</option><option value="1">1 米</option></select></label><button type="button" data-move-ground title="贴齐地面（End）">落地</button><output id="pd-coordinates" aria-label="选中对象位置"></output></div>'+
    '<details class="pd-fine"><summary>位置微调</summary><div class="pd-jogs" role="group" aria-label="定量微调">'+[['x',-1,'左'],['x',1,'右'],['z',1,'前'],['z',-1,'后'],['y',1,'升'],['y',-1,'降']].map(([k,s,n])=>'<button type="button" data-jog="'+k+'" data-dir="'+s+'">'+n+'</button>').join('')+'</div><p>方向键微移，Page Up／Down 调高度。按住 Shift 以厘米微调。</p><fieldset><legend>排练区边框（米）</legend><div class="pd-bounds">'+[['width','宽度',2,100],['depth','纵深',2,100],['x','中心 X',-40,40],['z','中心 Z',-40,40]].map(([k,label,min,max])=>'<label>'+label+'<input type="number" data-room-bound="'+k+'" min="'+min+'" max="'+max+'" step=".1" inputmode="decimal"></label>').join('')+'</div><button class="pv-button" type="button" data-bounds-fit>查看排练区</button></fieldset></details></div>';}
  function mount({root,get,before,draw,commit,signal}){
    const $=q=>root.querySelector(q),P=scope.JJPrevis,T=scope.JJFilmTimeline,M=scope.JJMotion,S=scope.JJStageTools;
    const on=(el,ev,fn)=>el.addEventListener(ev,fn,{signal});
    let boundSig='',forceGround=false;
    function constrain(base,delta,fine=false,axis=$('#pd-axis').value){
      const grid=Number($('#pd-grid').value),out={};
      for(const [k,v] of Object.entries(delta)){
        const value=fine?v*.1:v,step=fine?(grid?Math.min(.01,grid):0):grid;
        out[k]=axis!=='free'&&!axis.includes(k)||Math.abs(value)<1e-9?0:round(step?Math.round((base[k]+value)/step)*step-base[k]:value);
      }return out;
    }
    function surfaceMove(scene,clock,kind,item,base){
      const settle=scope.MomoStageSupport.movement(scene,clock,kind,item,base);
      return settle?delta=>settle(delta,forceGround):null;
    }
    function begin(){
      const g=get(),{scene,kind,selected,clock,local}=g,master=scene[kind]?.find(o=>o.id===selected);
      const obj=kind==='lights'?scope.JJShotLighting.lamp(scene,T.shotAt(scene,clock).shot,master):master;
      if(g.locked||!obj||obj.locked)return null;
      const shot=T.shotAt(scene,clock).shot,u=M.uAt(scene,shot,clock),model=kind==='actors'||kind==='props',any=M.track(shot,kind,obj.id);
      const base=M.pose(scene,kind,selected,clock);if(!base)return null;
      const auto=any.length?M.autoMode(shot,kind,selected):undefined;
      const asTrack=auto===true||auto!==false&&(!model||local)&&any.length>0,ends=model?T.endpoints(scene,shot,obj):null;
      const settle=surfaceMove(scene,clock,kind,obj,base);
      let begun=false,done=false,rec=null,wide=[],tracks=[],last={},pending={};
      function start(){
        before();begun=true;
        if(auto===true)return;
        if(model&&local)rec=S.stageRecord(shot,kind,selected);
        if(model&&!local){
          const bucket=kind==='actors'?'cast':'props';
          wide=[obj,...scene.shots.map(s=>s.block?.[bucket]?.[selected]).filter(Boolean)].map(ref=>({ref,src:{...ref}}));
          tracks=scene.shots.map(s=>({s,keys:M.track(s,kind,selected).map(k=>({...k}))})).filter(o=>o.keys.length);
        }else if(!model)wide=[{ref:obj,src:{...obj}}];
      }
      function apply(raw,fine=false,axisOverride=false){
        if(done||get().locked||obj.locked)return;
        const delta=axisOverride?raw:constrain(base,raw,fine),d=settle?settle(delta):delta;
        if(last.y && d.y===undefined)d.y=0;
        const moved=Object.entries(d).filter(([k,n])=>Number.isFinite(n)&&(n!==0||last[k]));if(!moved.length)return;
        if(!begun)start();
        const keyed={};
        for(const [k,delta] of moved){
          if(!['x','y','z'].includes(k))continue;
          const n=round(limit(base[k]+delta,-40,40)),diff=n-base[k];
          if(asTrack||auto!==false&&model&&local&&k==='y'){keyed[k]=n;continue;}
          if(auto===false&&(local||!model)&&any.some(key=>Number.isFinite(key[k]))){
            for(const key of any)if(Number.isFinite(key[k]))M.set(shot,kind,selected,key.u,{[k]:round(limit(key[k]+diff,-40,40))});
            continue;
          }
          if(model&&local&&k==='y'){rec.y=n;continue;}
          if(model&&local){
            const endKey=k==='x'?'endX':'endZ';rec[k]=round(limit(ends.start[k]+diff,-40,40));rec[endKey]=round(limit(ends.end[k]+diff,-40,40));
          }else{
            for(const {ref,src} of wide){
              if(Number.isFinite(src[k])||ref===obj)ref[k]=round(limit((src[k]||0)+diff,-40,40));
              const endKey=k==='x'?'endX':k==='z'?'endZ':null;if(endKey&&Number.isFinite(src[endKey]))ref[endKey]=round(limit(src[endKey]+diff,-40,40));
            }
            for(const {s,keys} of tracks)for(const key of keys)if(Number.isFinite(key[k]))M.set(s,kind,selected,key.u,{[k]:round(limit(key[k]+diff,-40,40))});
          }
        }
        if(auto===true){Object.assign(pending,keyed);M.preview(shot,kind,selected,u,pending);}
        else if(Object.keys(keyed).length&&!M.set(shot,kind,selected,u,keyed)){apiStatus('已达到该镜的关键帧上限。');}
        last=d;draw();
      }
      return {base,grounded:forceGround&&model,apply:(dx,dy,dz,fine)=>{const axis=$('#pd-axis').value;apply(axis==='free'?{x:dx,z:dz}:{x:dx,y:dy,z:dz},fine);},
        applyScreen:(dx,dy,dz,fine)=>apply({x:dx,y:dy,z:dz},fine),
        applyPlan:(dx,dz,fine)=>apply({x:dx,z:dz},fine),
        nudge:(k,step)=>apply({[k]:step},false,true),finish(){if(done)return;done=true;
          if(auto===true){
            M.preview(shot,kind,selected,u,null);
            const current=get();
            if(current.locked||obj.locked||current.scene!==scene||current.clock!==clock||current.selected!==selected){draw();return;}
            if(!Object.keys(pending).some(k=>Math.abs(pending[k]-base[k])>.000001)){draw();return;}
            if(!M.setAuto(shot,kind,selected,u,pending,base)){apiStatus('本镜关键帧已满。');draw();return;}
          }
          if(begun)commit(true);}};
    }
    function apiStatus(v){const el=$('#pv-viewport-note');if(el)el.textContent=v;}
    function jog(axis,dir,fine=false){const task=begin();if(!task)return false;const grid=Number($('#pd-grid').value),n=fine?.01:grid||.1;task.nudge(axis,n*dir);task.finish();return true;}
    function ground(){
      const g=get(),item=g.scene[g.kind]?.find(o=>o.id===g.selected);
      if(!item||item.locked||g.locked||g.playing||!['actors','props'].includes(g.kind))return false;
      const lowest=scope.JJPrevisRender.lowestPoint(g.scene,g.kind,item,g.clock);
      const delta=round((Number(g.scene.groundY)||0)-lowest);
      if(!Number.isFinite(delta)||Math.abs(delta)<.001)return false;
      const move=begin();if(!move)return false;
      move.nudge('y',delta);move.finish();return true;
    }
    const mask=$('#pd-axis');
    function toggle(axis){
      const selected=new Set(mask.value==='free'?[]:[...mask.value]);
      if(axis==='free')selected.clear();
      else if(selected.has(axis))selected.delete(axis);
      else selected.add(axis);
      mask.value=[...'xyz'].filter(k=>selected.has(k)).join('')||'free';
      for(const button of root.querySelectorAll('[data-axis-toggle]')){
        const k=button.dataset.axisToggle;
        button.setAttribute('aria-pressed',String(k==='free'?mask.value==='free':selected.has(k)));
      }
      draw();
    }
    on(window,'keydown',e=>{
      if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||get().locked||!root.isConnected||!root.getClientRects().length||root.ownerDocument.querySelector('dialog[open]'))return;
      if(e.key==='F4'){e.preventDefault();if(!e.repeat){forceGround=!forceGround;sync();}return;}
      const binding=locks.find(row=>row[2]===e.key);
      if(binding){e.preventDefault();if(!e.repeat)toggle(binding[0]);return;}
      if(!e.target?.closest?.('input,textarea,select,[contenteditable="true"]')&&e.key==='End'&&ground())e.preventDefault();
    });
    on(root,'click',e=>{
      if(get().locked)return;
      const button=e.target.closest('[data-axis-toggle]');
      if(e.target.closest('[data-force-ground]')){forceGround=!forceGround;sync();}
      else if(button)toggle(button.dataset.axisToggle);
      else if(e.target.closest('[data-move-ground]'))ground();
    });
    function sync(){
      const g=get(),obj=g.scene[g.kind]?.find(o=>o.id===g.selected),p=obj&&M.pose(g.scene,g.kind,g.selected,g.clock);
      $('[data-move-ground]').disabled=g.playing||g.locked||!obj||obj.locked||!['actors','props'].includes(g.kind);
      const latch=$('[data-force-ground]');if(latch){latch.disabled=g.locked;latch.setAttribute('aria-pressed',String(forceGround));}
      const out=$('#pd-coordinates'),t=p?'X '+p.x.toFixed(2)+'　Y '+p.y.toFixed(2)+'　Z '+p.z.toFixed(2)+' m':'';
      if(out.textContent!==t)out.textContent=t;
      const b=scope.JJProductionUI.bounds(g.scene),sig=JSON.stringify(b);if(boundSig!==sig){root.querySelectorAll('[data-room-bound]').forEach(el=>{if(document.activeElement!==el)el.value=b[el.dataset.roomBound];});boundSig=sig;}
      root.querySelectorAll('[data-jog]').forEach(el=>el.disabled=!obj||!!obj.locked||g.locked);
    }
    on(root,'click',e=>{const b=e.target.closest('[data-jog]');if(b)jog(b.dataset.jog,Number(b.dataset.dir),e.shiftKey);});
    on(root,'change',e=>{const el=e.target,key=el.dataset.roomBound;if(!key||get().locked)return;
      const g=get(),b=scope.JJProductionUI.bounds(g.scene),v=Number(el.value);if(!el.value.trim()||!Number.isFinite(v)){el.value=b[key];return;}
      const n=round(limit(v,Number(el.min),Number(el.max)));before();g.scene.rehearsal={...b,[key]:n};el.value=n;commit(true);
    });
    on(root,'keydown',e=>{if(!['pv-plan','pd-room-marks'].includes(e.target.id)||e.altKey||e.ctrlKey||e.metaKey)return;
      const k={ArrowRight:['x',1],ArrowLeft:['x',-1],ArrowUp:['z',1],ArrowDown:['z',-1],PageUp:['y',1],PageDown:['y',-1]}[e.key];if(k){e.preventDefault();jog(...k,e.shiftKey);}
    });
    return {begin,constrain,surfaceMove,sync,ground};
  }
  scope.JJStagePlacement={controls,buttons,mount};
})(globalThis);
