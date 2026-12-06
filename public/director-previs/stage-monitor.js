(() => {
  'use strict';
  function markup(){return '<aside id="pv-monitor-dock" aria-label="随行取景器" hidden><header><b>实时取景</b><output id="pv-dock-clock"></output><button type="button" data-monitor="expand" title="回到主取景器" aria-label="回到主取景器">↗</button><button type="button" data-monitor="fold" aria-label="收起小窗" aria-expanded="true">−</button></header><canvas id="pv-dock-camera" aria-label="当前镜头实时画面"></canvas></aside>';}
  function mount(root,signal){
    const dock=root.querySelector('#pv-monitor-dock'),small=dock.querySelector('canvas'),source=root.querySelector('#pv-camera'),ctx=small.getContext('2d',{alpha:false}),clock=root.querySelector('#pv-clock');
    const home=document.createComment('随行取景器'), stage=root.querySelector('.pv-plan'), phone=root.querySelector('#pv-dock-stage'), aside=root.querySelector('#pv-dock-aside');
    dock.before(home);
    let raf=0,folded=false;
    function frame(){if(dock.hidden)return;dock.querySelector('output').textContent=clock.textContent; if(folded)return;
      const portrait=source.height>source.width,w=portrait?162:320,h=Math.round(w*source.height/source.width);
      if(small.width!==w||small.height!==h){small.width=w;small.height=h;}ctx.drawImage(source,0,0,w,h); dock.classList.toggle('portrait',portrait);}
    function locate(){raf=0;const r=source.getBoundingClientRect(),nav=document.querySelector('#topbar')?.getBoundingClientRect(),edge=Math.max(0,Math.min(nav?.bottom||0,90));
      const bounds=stage?.getBoundingClientRect();
      const editing=stage?.classList.contains('mo-active')&&bounds.bottom>edge+24&&bounds.top<innerHeight;
      const narrow=window.matchMedia('(max-width:700px)').matches;
      const side=aside?.parentElement.getBoundingClientRect(), mainAway=r.bottom<=edge+source.clientHeight*.24;
      const asideVisible=side&&side.top<innerHeight-50&&side.bottom>edge+50;
      let slot=null;
      if(narrow&&mainAway){
        if(asideVisible&&side.top<edge+innerHeight*.40)slot=aside;
        else if(bounds&&bounds.bottom>edge+24&&bounds.top<innerHeight)slot=phone;
      }else if(!narrow&&(editing||mainAway&&asideVisible))slot=aside;
      if(slot&&dock.parentElement!==slot)slot.append(dock);
      if(!slot&&dock.parentElement!==home.parentElement)home.after(dock);
      dock.hidden=!slot&&(narrow||r.bottom>edge+source.clientHeight*.24||root.getBoundingClientRect().bottom<edge+35);
      dock.style.setProperty('--dock-top',Math.max(edge+6,8)+'px');if(!dock.hidden)frame();}
    const later=()=>{if(!raf)raf=requestAnimationFrame(locate);};
    const observer=new MutationObserver(later);
    if(stage)observer.observe(stage,{attributes:true,attributeFilter:['class']});
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    document.addEventListener('scroll',later,{capture:true,passive:true,signal});window.addEventListener('resize',later,{passive:true,signal});
    dock.addEventListener('click',e=>{const a=e.target.closest('[data-monitor]');if(!a)return;if(a.dataset.monitor==='expand'){source.scrollIntoView({behavior:'instant',block:'center'});return;}
      folded=!folded;small.hidden=folded;a.textContent=folded?'＋':'−';a.setAttribute('aria-expanded',String(!folded));a.setAttribute('aria-label',folded?'展开小窗':'收起小窗');frame();},{signal});
    signal.addEventListener('abort',()=>cancelAnimationFrame(raf),{once:true});locate();return {frame,locate};
  }
  window.JJStageMonitor={markup,mount};
})();
