(function(scope){
  'use strict';
  function mount(root,{signal,point,commit,notice,get}){
    const stage=root.querySelector('.desk-stage');
    const hint=document.createElement('div');
    hint.className='pd-placement-hint';hint.setAttribute('role','status');hint.hidden=true;
    const layer=document.createElement('div'),canvas=document.createElement('canvas'),marker=document.createElement('i'),icon=document.createElement('img');
    layer.className='pd-placement-preview';layer.hidden=true;layer.setAttribute('aria-hidden','true');
    icon.alt='';icon.hidden=true;marker.append(icon);layer.append(canvas,marker);stage.append(layer,hint);
    let pending=null,press=null,pointer=null,sceneKey,viewKey,renderer,prepared=false,unavailable=false,raf=0;
    const capture={capture:true,signal};
    const viewport=e=>e.target.closest?.('#pv-plan,#pd-room-marks');
    const consume=e=>{e.preventDefault();e.stopImmediatePropagation();};
    function cancel(){
      if(raf)cancelAnimationFrame(raf);raf=0;
      renderer?.clear();pending=null;press=null;pointer=null;prepared=false;layer.hidden=true;hint.hidden=true;delete root.dataset.catalogPlace;
    }
    function valid(){
      if(!pending)return false;
      const state=get();
      if(state.locked||state.playing||state.scene!==sceneKey||root.dataset.view!==viewKey){cancel();return false;}
      return true;
    }
    function locate(area,x,y,width,height){
      if(x<0||x>width||y<0||y>height||width<1||height<1)return null;
      const world=point(area.id==='pv-plan'?'plan':'room',x,y,width,height,pending);
      return world&&Number.isFinite(world.x)&&Number.isFinite(world.z)&&Math.max(Math.abs(world.x),Math.abs(world.z))<=40?world:null;
    }
    function paint(){
      raf=0;if(!valid())return;
      const area=root.querySelector(viewKey==='plan'?'#pv-plan':'#pd-room-marks'),r=area?.getBoundingClientRect();
      if(!r||!r.width||!r.height||!pointer){layer.hidden=true;return;}
      const cx=pointer.center?r.width/2:pointer.x-r.left,cy=pointer.center?r.height/2:pointer.y-r.top;
      const p=locate(area,cx,cy,r.width,r.height);
      if(!p){layer.hidden=true;return;}
      const {scene,clock,eye,top}=get(),parent=stage.getBoundingClientRect();
      const model=pending.kind==='props'||pending.kind==='actors';
      if(model&&!unavailable&&(viewKey==='plan'?top:eye)){
        try{
          renderer??=scope.JJPrevisRender.placementPreview(canvas);
          if(!prepared){renderer.prepare(pending,scene,clock);prepared=true;}
          renderer.draw({x:p.x,y:p.contactY??(scene.groundY||0),z:p.z},eye,viewKey==='plan'?top:null,r.width,r.height);
        }catch{unavailable=true;}
      }
      const showModel=model&&prepared&&!unavailable;
      canvas.hidden=!showModel;icon.hidden=showModel;
      if(!showModel&&!icon.getAttribute('src')){
        const k=pending.pose?'pose-'+pending.pose:pending.kind==='shots'?'tripodCamera':pending.type;
        icon.src='assets/thumbs/'+encodeURIComponent(k)+(k==='mechanical'?'.svg':'.webp');
      }
      Object.assign(layer.style,{left:(r.left-parent.left)+'px',top:(r.top-parent.top)+'px',width:r.width+'px',height:r.height+'px'});
      marker.style.left=cx+'px';marker.style.top=cy+'px';layer.hidden=false;
    }
    function sync(){if(valid()&&!raf)raf=requestAnimationFrame(paint);}
    function arm(entry){
      cancel();if(get().locked)return;
      pending=entry;sceneKey=get().scene;viewKey=root.dataset.view;pointer={center:true};
      icon.removeAttribute('src');root.dataset.catalogPlace='on';hint.textContent=entry.label+' · 点击放置 · Esc 取消';hint.hidden=false;sync();
    }
    root.addEventListener('pointermove',e=>{
      if(!pending||!e.isPrimary)return;
      pointer=viewport(e)?{x:e.clientX,y:e.clientY}:null;sync();
    },capture);
    root.addEventListener('pointerleave',()=>{if(pending){pointer=null;sync();}},{signal});
    root.addEventListener('pointerdown',e=>{
      if(!valid())return;
      const area=viewport(e);
      if(!area){
        if(!e.target.closest('.pd-placement-hint'))cancel();
        return;
      }
      if(e.button===2){consume(e);cancel();return;}
      if(e.button!==0||!e.isPrimary)return;
      consume(e);pointer={x:e.clientX,y:e.clientY};sync();
      press={area,id:e.pointerId,x:e.clientX,y:e.clientY};area.setPointerCapture(e.pointerId);
    },capture);
    root.addEventListener('pointerup',e=>{
      if(!valid()||!press||press.id!==e.pointerId)return;
      consume(e);const start=press;press=null;
      if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>6)return;
      const b=start.area.getBoundingClientRect(),p=locate(start.area,e.clientX-b.left,e.clientY-b.top,b.width,b.height);
      if(!p){notice('请点选舞台范围内的落点。');return;}
      const item=pending;cancel();commit(item,p);
    },capture);
    root.addEventListener('pointercancel',cancel,capture);
    root.addEventListener('wheel',()=>{if(pending)requestAnimationFrame(sync);},{signal,passive:true});
    window.addEventListener('keydown',e=>{if(pending&&e.key==='Escape'){consume(e);cancel();}},capture);
    window.addEventListener('resize',sync,{signal});window.addEventListener('blur',cancel,{signal});
    signal.addEventListener('abort',()=>{cancel();renderer?.dispose();hint.remove();layer.remove();},{once:true});
    return {arm,cancel,sync};
  }
  scope.MomoCatalogPlacement={mount};
})(window);
