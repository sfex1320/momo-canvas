/* Stage cameras use a vertical film gate. Keeping one vertical angle per key preserves old projects. */
(function(scope){
  'use strict';
  const frames=Object.freeze({'16:9':[1280,720],'9:16':[720,1280],'4:3':[960,720],'3:4':[720,960],'2:1':[1440,720],'1:2':[720,1440],'1:1':[720,720],'3:2':[1080,720],'2:3':[720,1080],'3:1':[2160,720],'1:3':[720,2160]});
  const degrees=180/Math.PI,gates=[24,18,13],presets=[14,18,24,28,35,50,65,85,100,135,200,300];
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v)),fmt=(v,p=2)=>Number(v.toFixed(p)).toString();
  const gate=shot=>gates.includes(shot?.gateHeight)?shot.gateHeight:24;
  const focal=(angle,h=24)=>h/(2*Math.tan(angle/(2*degrees)));
  const angle=(millimetres,h=24)=>2*degrees*Math.atan(h/(2*millimetres));
  function supportedAspect(value){
    if(typeof value!=='string'||!/^\d{1,4}(?:\.\d{1,3})?:\d{1,4}(?:\.\d{1,3})?$/.test(value))return false;
    const [w,h]=value.split(':').map(Number);
    return w>0&&h>0&&w/h>=1/8&&w/h<=8;
  }
  function dimensions(aspect='16:9',shortEdge=720){
    const [w,h]=(supportedAspect(aspect)?aspect:'16:9').split(':').map(Number),ratio=w/h;
    const edge=Number(shortEdge)||720,even=n=>Math.max(2,Math.round(n/2)*2);
    return {width:even(edge*Math.max(1,ratio)),height:even(edge*Math.max(1,1/ratio)),ratio};
  }
  function formatPreview(canvas,box,select,aspect,shortEdge){
    const {width,height,ratio}=dimensions(aspect,shortEdge);
    // Integer multiples keep the sampling surface and the guide lines at exactly the same aspect.
    const unit=aspect.split(':').map(Number),rect=box.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,3);
      const target=rect.width&&rect.height?Math.min(rect.width*dpr/unit[0],rect.height*dpr/unit[1]):Math.min(864/unit[0],720/unit[1]);
      const steps=Math.max(1,Math.round(Math.min(4096/unit[0],3072/unit[1],target)));
    const exact=Object.hasOwn(frames,aspect);
    const fit=Math.max(1,Math.min(4096,3072*ratio,rect.width?rect.width*dpr:864,rect.height?rect.height*dpr*ratio:720*ratio));
    const w=exact?unit[0]*steps:Math.round(fit),h=exact?unit[1]*steps:Math.max(1,Math.round(fit/ratio));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    box.style.setProperty('--pv-gate-ratio',String(ratio));box.classList.toggle('pv-portrait',ratio<1);
    box.closest('.desk-film')?.style.setProperty('--monitor-ratio',String(ratio));
    if(select){
      if(supportedAspect(aspect)&&!Array.from(select.options).some(o=>o.value===aspect))select.add(new Option(aspect,aspect));
      select.value=aspect;
    }
    const note=select?.closest('label')?.querySelector('output');
    if(note)note.textContent=width+' × '+height;
    const use=box.closest('#pv-desk')?.querySelector('[data-aspect-use]');
    if(use){use.hidden=ratio>.5&&ratio<2;use.textContent=ratio<=.5?'窄竖幅适合单人全身、竖向动作与立式条屏。':'宽条幅适合多人横向调度、风景与横向屏幕。';}
  }
  function parseAspect(text,fallback='16:9'){
    const explicit=String(text||'').match(/(?:^|[^\d])(\d{1,2})\s*[:：比]\s*(\d{1,2})(?!\d)/g)||[];
    for(const token of explicit){const pair=token.match(/(\d{1,2})\s*[:：比]\s*(\d{1,2})/),key=pair[1]+':'+pair[2];if(Object.hasOwn(frames,key))return key;}
    if(/方幅|正方形画幅|方形构图|正方画面/.test(text))return '1:1';
    if(/竖屏|竖幅|竖画幅/.test(text))return '9:16';
    return supportedAspect(fallback)?fallback:'16:9';
  }
  const lampNames={sun:'平行日光',area:'矩形柔光箱',tube:'条形洗墙灯'};
  const lampEnglish={sun:'directional sunlight',area:'rectangular softbox',tube:'linear wall washer'};
  const lampDimensions={area:{emitWidth:1.5,emitHeight:1},tube:{emitWidth:1.8}};
  const lampDefaults={sun:{power:1.7,color:'#ffe8c3'},area:{power:1.75,color:'#fff6e8',...lampDimensions.area},tube:{power:1.5,color:'#e9f5ff',angle:58,softness:.66,...lampDimensions.tube}};
  function changeLamp(lamp,next,names){
    if(lamp.kind===next)return;
    if(lamp.name===names[lamp.kind])lamp.name=names[next];
    lamp.kind=next;
    for(const [key,value] of Object.entries(lampDimensions[next]||{}))if(!Number.isFinite(lamp[key]))lamp[key]=value;
    if(next==='tube'){lamp.angle=lamp.angle??58;lamp.softness=lamp.softness??.66;}
  }
  function applyBrief(scene,text,shots=scene.shots){
    text=String(text||'');scene.aspect=parseAspect(text,scene.aspect);
    const lens=text.match(/(?:焦距|焦段|镜头)\s*(?:设为|为|用)?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i)
      ||text.match(/(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*(?:镜头|焦段|焦距|定焦|长焦|广角)/i)
      ||text.match(/(?:^|[，,、；;。])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*(?=$|[，,、；;。])/i);
    const stop=text.match(/(?:\bf\s*[/／]\s*|光圈\s*[fF]?\s*[/／]?\s*)(\d+(?:\.\d+)?)/i);
    const distance=text.match(/(?:对焦距离|焦平面|对焦(?:在|到)?)\s*(\d+(?:\.\d+)?)\s*(?:米|m\b)/i);
    for(const shot of shots){
      if(lens&&+lens[1]>=8&&+lens[1]<=300){shot.gateHeight=gate(shot);shot.fov=angle(+lens[1],shot.gateHeight);}
      if(stop&&+stop[1]>=.7&&+stop[1]<=32){shot.gateHeight=gate(shot);shot.aperture=+stop[1];if(!shot.focusMode||shot.focusMode==='deep'){shot.focusMode='target';shot.focusTarget=shot.target||scene.actors[0]?.id||scene.props[0]?.id||'';}}
      if(distance&&+distance[1]>=.1&&+distance[1]<=120){shot.gateHeight=gate(shot);shot.focusMode='manual';shot.focusDistance=+distance[1];delete shot.focusPoint;}
    }
    for(const [kind,re] of [['sun',/平行光|平行日光|日光灯?照|直射阳光|太阳光/],['area',/柔光箱|矩形面光|面光源|面板灯|柔光板灯/],['tube',/灯管|条形灯|长条灯|洗墙灯/]]){
      if(re.test(text)&&!scene.lights.some(l=>l.kind===kind)&&scene.lights.length<6)scene.lights.push(scope.JJPrevis.light(kind));
    }
    return scene;
  }
  function lensFacts(cam){
    const h=gate(cam.shot),f=focal(cam.fov,h),N=clamp(cam.aperture??cam.shot.aperture??2.8,.7,32);
    const s=cam.focusDistance,coc=h/800; // 0.030 mm conventional reference at a 24 mm vertical gate.
    if(!Number.isFinite(s)||s<=f/1000)return {h,f,N,s,coc,near:null,far:null,total:null};
    const q=coc*N*(s*1000-f)/(f*f),near=s/(1+q),far=q>=1?Infinity:s/(1-q);
    return {h,f,N,s,coc,near,far,total:far-near};
  }
  function description(cam,english=false){
    const q=lensFacts(cam);
    const glass=english?fmt(q.f,1)+' mm lens on a '+q.h+' mm vertical gate':fmt(q.f,1)+' mm 焦段，画门高 '+q.h+' mm';
    if(!['target','manual'].includes(cam.focusMode||cam.shot.focusMode)||q.near===null)return glass;
    const range=fmt(q.near)+'–'+(Number.isFinite(q.far)?fmt(q.far):'∞');
    return english?glass+', f/'+fmt(q.N)+', approximate depth of field '+range+' m':glass+'，f/'+fmt(q.N)+'，估算清晰范围 '+range+' 米';
  }
  const label=(name,control)=>'<label class="pv-field"><span>'+name+'</span>'+control+'</label>';
  const select=(attr,choices)=>'<select '+attr+'>'+choices+'</select>';
  function option(U,key,name,selected){return '<option value="'+U.esc(String(key))+'"'+(String(key)===String(selected)?' selected':'')+'>'+U.esc(name)+'</option>';}
  const pick=(U,choices,current)=>Object.entries(choices).map(([k,name])=>option(U,k,name,current)).join('');
  function lensMenu(U,scene,shot,time){
    const M=scope.JJMotion,has=M?.track(shot,'shots',shot.id)?.some(k=>Number.isFinite(k.fov));
    const f=focal(has?scope.JJPrevisRender.cameraAt(scene,time).fov:shot.fov,gate(shot));
    const standard=presets.find(mm=>Math.abs(mm-f)<.12);
    let items=standard?'':option(U,'current','自定 '+fmt(f,1)+' mm','current');
    function use(mm){const equivalent=mm*24/gate(shot);return equivalent<=20?'狭小空间':equivalent<=28?'环境全景':equivalent<=40?'人物与环境':equivalent<=58?'对话中景':equivalent<=90?'人像近景':equivalent<=150?'远处特写':'远距离细节';}
    items+=presets.map(mm=>option(U,mm,mm+' mm · '+use(mm),standard)).join('')+option(U,'custom','输入其他焦距…',standard);
    return label(has?'当前帧焦段':'镜头焦段',select('data-optics="preset"',items));
  }
  function cameraForm(U,scene,shot,time,names){
    const cam=scope.JJPrevisRender.cameraAt(scene,time),f=focal(cam.fov,gate(shot));
    const end=shot.focusEndTarget||((Number.isFinite(shot.focusEndDistance))?'$distance':'');
    const endItems=option(U,'','保持起始焦面',end)+option(U,'$distance','移至指定距离',end)+pick(U,names,end);
    const field=(key,title,v,lo,hi,step)=>label(title,'<input type="number" inputmode="decimal" data-pv-field="'+key+'" value="'+U.esc(String(v))+'" min="'+lo+'" max="'+hi+'" step="'+step+'">');
    const mode=shot.focusMode||'deep';
    return '<div class="pv-fields">'+label('自定焦距（mm）','<input type="number" inputmode="decimal" data-optics="mm" min="8" max="300" step=".1" value="'+fmt(f,1)+'">')+
      label('有效画门高度',select('data-optics="gate"',gates.map(h=>option(U,h,h+' mm',gate(shot))).join('')))+'</div>'+
      label('对焦方式',select('data-pv-field="focusMode"',pick(U,{deep:'全景深预演',target:'焦点跟随对象',manual:'手动设焦平面'},mode)))+
      (mode==='target'?label('焦点跟随谁',select('data-pv-field="focusTarget"',pick(U,names,shot.focusTarget||shot.target))):'')+
      (mode==='manual'?field('focusDistance','起始对焦距离（米）',shot.focusDistance??fmt(cam.focusDistance),.1,120,.05):'')+
      (mode==='deep'?'':'<div class="pv-fields">'+field('aperture','光圈 f/',shot.aperture??2.8,.7,32,.1)+label('镜尾移焦到',select('data-optics="endFocus"',endItems))+'</div>'+
        (end==='$distance'?field('focusEndDistance','镜尾对焦距离（米）',shot.focusEndDistance,.1,120,.05):''))+
      '<output class="op-depth" data-optics-readout></output><p class="op-tip">画幅沿水平方向裁切，所选画门的高度固定。景深按薄透镜和画门高度的 1/800 弥散圈直径估算。</p>';
  }
  function sync(root,scene,shot,time){
    const el=root.querySelector('[data-optics-readout]');if(!el)return;
    const cam=scope.JJPrevisRender.cameraAt(scene,time),q=lensFacts(cam),val=v=>Number.isFinite(v)?fmt(v):'∞';
    const active=['manual','target'].includes(cam.focusMode);
    const width=q.h*dimensions(scene.aspect).ratio;
    const readout='当前 '+fmt(q.f,1)+' mm · 画门 '+fmt(width,1)+' × '+fmt(q.h)+' mm · 水平视角 '+fmt(angle(q.f,width),1)+'° · 垂直视角 '+fmt(cam.fov,1)+'°'+(active?' · 焦平面 '+fmt(q.s)+' m'+
      (q.near===null?'。焦平面须在薄透镜焦距之外。':'。清晰范围约 '+val(q.near)+'–'+val(q.far)+' m，景深 '+val(q.total)+' m。'):' · 全景深预演');
    if(el.textContent!==readout)el.textContent=readout;
    el.title='薄透镜估算，弥散圈直径 '+fmt(q.coc,4)+' mm。画门高度保持不变，切换画幅改变水平取景。';
  }
  function apply(scene,shot,time,el){
    const key=el.dataset.optics,raw=el.value;
    if(!key||!shot)return null;
    if(key==='endFocus'){
      const current=scope.JJPrevisRender.cameraAt(scene,time).focusDistance;
      shot.gateHeight=gate(shot);delete shot.focusEndDistance;delete shot.focusEndTarget;
      if(raw==='$distance')shot.focusEndDistance=current;
      else if(raw)shot.focusEndTarget=raw;
      return {changed:true};
    }
    if(key==='preset'&&raw==='custom')return {custom:true};
    if(!raw.trim()||!Number.isFinite(Number(raw)))return {changed:false};
    const value=Number(raw),M=scope.JJMotion,keys=M?.track(shot,'shots',shot.id)||[],h=gate(shot);
    if(key==='gate'){
      if(!gates.includes(value)||value===h)return {changed:false};
      const convert=v=>clamp(angle(focal(v,h),value),1,160);
      // Rewrite through the motion API so its curve-index cache is invalidated.
      for(const knot of keys)if(Number.isFinite(knot.fov))M.set(shot,'shots',shot.id,knot.u,{fov:convert(knot.fov)});
      shot.fov=convert(shot.fov);shot.gateHeight=value;return {changed:true};
    }
    if(!['mm','preset'].includes(key)||value<8||value>300)return {changed:false};
    const fov=angle(value,h);
    if(keys.some(k=>Number.isFinite(k.fov))){
      if(!M.set(shot,'shots',shot.id,M.uAt(scene,shot,time),{fov}))return {changed:false,full:true};
      shot.gateHeight=h;return {changed:true};
    }
    shot.fov=fov;shot.gateHeight=h;
    const moves=['zoomIn','zoomOut','dollyZoom'];
    return {changed:true,seek:moves.includes(shot.move)?scope.JJFilmTimeline.bounds(scene,shot).start:null};
  }
  function emitterForm(U,lamp){
    const lo=.1,hi=12,field=(key,labelText,val)=>label(labelText,'<input type="number" data-pv-field="'+key+'" inputmode="decimal" min="'+lo+'" max="'+hi+'" step=".05" value="'+U.esc(String(val))+'">');
    if(lamp.kind==='sun')return '<p class="op-tip">移动灯靶改变日光方向。保持同一方向时，灯光照度随距离保持恒定。</p>';
    const d=lampDimensions[lamp.kind];if(!d)return '';
    const a=field('emitWidth',lamp.kind==='tube'?'发光长度（米）':'发光面宽（米）',lamp.emitWidth??d.emitWidth);
    return lamp.kind==='area'?'<div class="pv-fields">'+a+field('emitHeight','发光面高（米）',lamp.emitHeight??d.emitHeight)+'</div>':a;
  }
  function emitterText(lamp,en=false){
    const d=lampDimensions[lamp.kind];
    if(lamp.kind==='sun')return en?'parallel rays with constant illuminance':'平行光线，照度不随距离衰减';
    if(lamp.kind==='area')return (en?'luminous face ':'发光面 ')+fmt(lamp.emitWidth??d.emitWidth)+' × '+fmt(lamp.emitHeight??d.emitHeight)+(en?' m':' 米');
    if(lamp.kind==='tube')return (en?'luminous length ':'发光长度 ')+fmt(lamp.emitWidth??d.emitWidth)+(en?' m':' 米');
    return '';
  }
  function aspects(){
    return Object.keys(frames).map(r=>'<option value="'+r+'">'+r+'</option>').join('');
  }
  scope.JJOptics=Object.freeze({frames,supportedAspect,dimensions,formatPreview,parseAspect,gate,focal,angle,lensFacts,description,lensMenu,cameraForm,sync,apply,aspects,
    lampNames,lampEnglish,lampDefaults,changeLamp,emitterForm,emitterText,applyBrief});
})(window);