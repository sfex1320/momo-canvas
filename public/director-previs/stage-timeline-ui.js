(function(scope){
  'use strict';
  const S=scope.MomoStageTimeline,FPS=S.FPS,MIME='application/x-momo-stage-entity';
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const sec=f=>Number((f/FPS).toFixed(3)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const frameInput=(attr,label,frames)=>'<label>'+label+'<input data-mt-'+attr+' aria-label="'+label+'" type="number" min="0" step="any" value="'+sec(frames)+'"></label>';
  function mount(root,api){
    const state=api.get,on=(el,event,fn)=>el.addEventListener(event,fn,{signal:api.signal});
    const footer=root.querySelector('.desk-time'),transport=footer.querySelector('.desk-transport');
    const board=document.createElement('section');board.className='mt-editor';board.tabIndex=-1;board.setAttribute('aria-label','预演分层时间轴');footer.append(board);
    board.innerHTML='<header><b>时间轴</b><label class="mt-frame-tools">关键帧<select data-mt-key-tool aria-label="关键帧工具"><option value="select">选择</option><option value="add">点击添加</option><option value="erase">点击删除</option></select></label><button type="button" data-mt-key-step="-1" aria-label="上一个关键帧" title="上一关键帧（[）">‹◆</button><button type="button" data-mt-key-step="1" aria-label="下一个关键帧" title="下一关键帧（]）">◆›</button><button data-mt="add" title="把已有场景放到指定时段，重叠部分会被替换，可撤销">插入场景段</button><button data-mt="layer" title="在选定的场景中添加人物、道具或灯光轨">新建对象轨</button><button data-mt="settings">场景设置</button><button data-mt="collapse" aria-expanded="true" title="收起时间轴轨道">⌄</button></header><div data-mt-options hidden></div><div class="mt-row mt-ruler"><b>秒</b><div class="mt-line" data-mt-ruler><div class="mt-ticks"></div></div></div><div data-mt-rows></div>';
    const $=q=>board.querySelector(q),rows=$('[data-mt-rows]'),options=$('[data-mt-options]'),ruler=$('[data-mt-ruler]');
    const slider=transport.querySelector('#pv-time'),play=transport.querySelector('[data-pv="play"]');
    play.title='播放 / 暂停（K）';board.querySelector('header').prepend(play,transport.querySelector('#pv-clock'));ruler.append(slider);
    slider.title='拖动预览，松手停帧';root.querySelector('[data-desk-page=story]').prepend(footer.querySelector('.desk-strip'));transport.remove();
    let selectedKey=null,keyTool='select';
    const keyHint={select:'点选菱形；Delete 删选中帧，Insert 在播放头加帧，[ / ] 切换',add:'在时间尺或动作轨上点击，添加当前姿态',erase:'点击菱形，删除该关键帧'};
    const keySelect=$('[data-mt-key-tool]');
    function setTool(tool){keyTool=tool;keySelect.value=tool;board.dataset.keyTool=tool;keySelect.title=keyHint[tool];}
    setTool('select');on(keySelect,'change',()=>setTool(keySelect.value));
    let signature='',gesture=null,selection=null,ignoreClick=false,scrubId=null,horizon=FPS*6,items=new Map();
    const playhead=()=>Math.round((state().filmTime??S.globalTime(state().scene,state().clock))*FPS);
    function seek(frame){api.seekGlobal(clamp(frame,0,Math.round(S.total(state().scene)*FPS))/FPS);}
    function frameAt(line,x){const rect=line.getBoundingClientRect();return Math.round(clamp((x-rect.left)/Math.max(1,rect.width),0,1)*horizon);}
    on(slider,'pointerdown',e=>{
      if(e.button||state().locked||scrubId!==null)return;
      if(keyTool==='add'){e.preventDefault();board.focus();editAt(frameAt(ruler,e.clientX),'add');return;}
      selectedKey=null;paintKeySelection();
      e.preventDefault();slider.focus({preventScroll:true});scrubId=e.pointerId;slider.setPointerCapture(e.pointerId);seek(frameAt(ruler,e.clientX));
    });
    on(slider,'pointermove',e=>{if(scrubId===e.pointerId)seek(frameAt(ruler,e.clientX));});
    on(slider,'pointerup',e=>{if(scrubId===e.pointerId){seek(frameAt(ruler,e.clientX));scrubId=null;}});
    for(const ev of ['lostpointercapture','pointercancel'])on(slider,ev,()=>{scrubId=null;});
    const closeButton='<button data-mt="close" aria-label="关闭时间轴面板">×</button>';
    const sceneKey=s=>S.current(s)?.id??S.library(s)[0]?.id;
    function key(item){return JSON.stringify([item.kind,item.clipId,item.lane,item.id]);}
    function close(){selection=null;options.replaceChildren();options.hidden=true;markSelection();}
    function markSelection(){for(const button of rows.querySelectorAll('button[data-mt-item]'))button.setAttribute('aria-pressed',String(button.dataset.mtItem===selection));}
    function edit(fn,resample=true){
      if(state().locked)return false;
      try{
        api.stop();const at=playhead();api.before();fn(state().scene);signature='';
        api.commit(true);if(resample)seek(at);sync();return true;
      }
      catch(e){api.notice(e.message);return false;}
    }
    function show(content){options.innerHTML=content+closeButton;options.hidden=false;}
    const rangeLabel=(a,b)=>sec(a)+'–'+sec(b)+' 秒';
    function canJoin(item){
      return !item.locked&&!item.fallback&&[...items.values()].some(next=>next.kind===item.kind&&next.ref===item.ref&&next.from===item.to&&
        (item.kind==='object'?next.clipId===item.clipId&&next.lane===item.lane:
          (item.kind==='scene'||next.clipId===item.clipId&&!next.fallback)&&next.offset===item.offset+item.to-item.from));
    }
    function pick(item,movePlayhead){
      selectedKey=null;paintKeySelection();
      selection=key(item);if(movePlayhead)seek(item.from);markSelection();
      show('<b>'+esc(item.name)+'</b>'+frameInput('in','起点（秒）',item.from)+frameInput('out','终点（秒）',item.to)+
        '<button data-mt="save-clip">应用</button>'+
        ('<button data-mt="split" title="在播放头位置切开（Ctrl+B）">切开</button><button data-mt="join" title="拼接右侧相邻的同源时间片">向右拼接</button>')+
        (item.fallback?'':'<button data-mt="remove-clip" title="移除时间片，场景和机位保存在图层中（Delete）">移除时间片</button>'));
      if(item.locked)for(const button of options.querySelectorAll('button:not([data-mt="close"]),input'))button.disabled=true;
      const join=$('[data-mt="join"]');
      if(join){
        const compatible=canJoin(item);
        join.disabled=!compatible;
        if(!compatible)join.title=item.kind==='object'?'右侧需有同轨道紧邻的同一对象段，并解锁对象及场景':'右侧需有紧邻且源时间连续的同一素材段';
      }
    }
    function draftFor(scene,id){return S.library(scene).find(r=>r.id===id)?.draft;}
    function objectClip(scene,item){
      const span=S.describeFilm(scene).find(s=>s.clipId===item.clipId);
      const draft=span?.draft,lane=draft&&S.writable(draft).find(l=>l.id===item.lane);
      if(!lane||span.locked||draft[lane.kind].find(o=>o.id===item.ref)?.locked)throw Error('请先解锁所属场景或当前对象。');
      return {draft,lane,span,source:f=>span.sourceFrame+f-span.startFrame};
    }
    function put(scene,item,from,to){
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<=from)throw Error('请输入有效时间，起点和终点至少相隔一帧。');
      if(item.kind==='scene'){
        const offset=to===item.to&&from!==item.from?Math.max(0,item.offset+from-item.from):item.offset;
        return S.setSceneClip(scene,item.ref,from,to,item.clipId,offset);
      }
      if(item.kind==='camera'){
        const a=from-item.base,b=to-item.base,offset=to===item.to&&from!==item.from?Math.max(0,item.offset+from-item.from):item.offset;
        return S.setCameraClip(scene,item.clipId,item.ref,a,b,item.fallback?undefined:item.id,offset);
      }
      const {span,draft,lane,source}=objectClip(scene,item);
      if(from<span.startFrame||to>span.startFrame+span.frames)throw Error('对象时间片须位于所属场景段内。');
      return S.setClip(draft,lane.id,item.ref,source(from),source(to),item.id);
    }
    function action(name){
      const item=items.get(selection);if(!item)return;
      if(name==='split'&&(playhead()<=item.from||playhead()>=item.to)){api.notice('先把播放头放在所选时间片中间。');return;}
      if(edit(scene=>{
        if(name==='save-clip')put(scene,item,Math.round($('[data-mt-in]').valueAsNumber*FPS),Math.round($('[data-mt-out]').valueAsNumber*FPS));
        if(name==='remove-clip'){
          if(item.kind==='scene')S.removeSceneClip(scene,item.clipId);
          else if(item.kind==='camera'){if(!item.fallback)S.removeCameraClip(scene,item.clipId,item.id);}
          else{const {lane}=objectClip(scene,item);lane.clips=lane.clips.filter(c=>c.id!==item.id);}
        }
        if(name==='split'){
          const at=playhead();if(item.kind==='scene')S.splitSceneClip(scene,item.clipId,at);
          else if(item.kind==='object')S.splitObjectClip(scene,item.clipId,item.lane,item.id,at);
          else if(item.kind==='camera'){
            const id=item.fallback?put(scene,item,item.from,item.to).id:item.id;
            S.splitCameraClip(scene,item.clipId,id,at-item.base);
          }
        }
        if(name==='join'){
          if(item.kind==='scene')S.joinSceneClip(scene,item.clipId);
          else if(item.kind==='object')S.joinObjectClip(scene,item.clipId,item.lane,item.id);
          else if(item.kind==='camera'&&!item.fallback)S.joinCameraClip(scene,item.clipId,item.id);
          else throw Error('请选择已经排入轨道的相邻机位段。');
        }
      })){close();board.focus({preventScroll:true});}
    }
    // Motion is a view of the shot's saved keys. It must never gate an object's visibility.
    let motionCache=null;
    function motionRows(spans){
      const M=scope.JJMotion,T=scope.JJFilmTimeline,segments=[];
      if(!M)return [];
      function add(span,shot,kind,obj,frames,base,trimFrom,trimTo){
        const keys=M.track(shot,kind,obj.id);if(!keys.length)return;
        const first=base+Math.round(keys[0].u*(frames-1)),last=base+Math.round(keys.at(-1).u*(frames-1));
        const from=Math.max(trimFrom,first),to=Math.min(trimTo,last+1);if(to<=from)return;
        const marks=[...new Set(keys.map(k=>base+Math.round(k.u*(frames-1))).filter(f=>f>=from&&f<to))];
        const trackId=JSON.stringify([span.clipId,shot.id,kind,obj.id,base]);
        segments.push({from,to,marks,trackId,name:obj.name||'对象'});
      }
      for(const span of spans){
        const draft=span.draft,source=span.startFrame-span.sourceFrame,end=span.startFrame+span.frames;
        for(const take of T.spans(draft)){
          if(!take.shot.motion)continue;
          for(const kind of ['actors','props','lights'])for(const obj of draft[kind]){
            add(span,take.shot,kind,obj,take.frames,source+take.startFrame,span.startFrame,end);
          }
        }
        for(const run of S.cameraRuns(span)){
          const take=T.bounds(draft,run.ref);
          if(take?.shot.motion)add(span,take.shot,'shots',take.shot,take.frames,span.startFrame+run.from-run.offset,span.startFrame+run.from,span.startFrame+run.to);
        }
      }
      const rows=[];
      for(const item of segments.sort((a,b)=>a.from-b.from||a.to-b.to)){
        const row=rows.find(r=>r.at(-1).to<=item.from);
        if(row)row.push(item);else rows.push([item]);
      }
      return rows;
    }
    function motionMarkup(rows){
      return rows.map((items,i)=>{
        const names=[...new Set(items.map(x=>x.name))].join(' / ');
        const bars=items.map(item=>{
          const left=100*item.from/horizon,width=100*(item.to-item.from)/horizon;
          const label=esc(item.name+' · '+rangeLabel(item.from,item.to));
          return '<span class="mt-motion-span" style="left:'+left+'%;width:'+width+'%" title="'+label+'"></span>'+
            item.marks.map(f=>'<button type="button" data-mt-frame="'+f+'" data-mt-track="'+esc(item.trackId)+'" style="left:'+100*f/horizon+'%" aria-label="'+esc(item.name+' · 跳到第 '+f+' 帧')+'" title="'+esc(item.name+' · '+sec(f)+' 秒')+'">◆</button>').join('');
        }).join('');
        return '<div class="mt-row mt-motion-row" aria-label="动作轨 '+(i+1)+'"><b title="'+esc(names)+'">'+esc(names)+'</b><div class="mt-line" data-mt-motion-row="'+i+'">'+bars+'</div></div>';
      }).join('');
    }
    function paintKeySelection(){
      for(const b of rows.querySelectorAll('[data-mt-frame]'))
        b.setAttribute('aria-pressed',String(!!selectedKey&&selectedKey.track===b.dataset.mtTrack&&selectedKey.frame===Number(b.dataset.mtFrame)));
    }
    function editAt(frame,op,explicit){
      if(state().locked||api.keyBusy?.())return;
      const scene=state().scene,point=S.locate(scene,frame/FPS),span=point.span;
      if(!span||frame<span.startFrame||frame>=span.startFrame+span.frames)return;
      const T=scope.JJFilmTimeline,M=scope.JJMotion;
      let kind=state().kind,id=state().selected,base,take;
      if(explicit){
        const [clipId,shotId,k,ref,origin]=JSON.parse(explicit);
        if(clipId!==span.clipId)return;
        kind=k;id=ref;base=origin;take=T.bounds(span.draft,shotId);
        if(k==='shots'){
          const local=frame-span.startFrame;
          const visible=S.cameraRuns(span).some(r=>r.ref===ref&&r.from<=local&&local<r.to&&span.startFrame+r.from-r.offset===origin);
          if(!visible)return;
        }
      }else if(kind==='shots'){
        const local=frame-span.startFrame,run=S.cameraRuns(span).find(r=>r.from<=local&&r.to>local);
        if(!run)return;
        id=run.ref;base=span.startFrame+run.from-run.offset;take=T.bounds(span.draft,id);
      }else{
        take=T.shotAt(span.draft,point.time);if(!take)return;
        base=span.startFrame-span.sourceFrame+take.startFrame;
      }
      if(!take||frame<base||frame>=base+take.frames)return;
      const shot=take.shot,obj=span.draft[kind]?.find(o=>o.id===id);
      if(!obj)return;
      const u=(frame-base)/Math.max(1,take.frames-1),trackId=JSON.stringify([span.clipId,shot.id,kind,id,base]);
      const existing=M.track(shot,kind,id).find(k=>Math.round(k.u*(take.frames-1))===frame-base);
      if(op==='select'||(op==='add'&&existing)){
        if(!existing)return;
        const oldFrame=playhead();close();selectedKey={track:trackId,frame};
        if(oldFrame!==frame)seek(frame);
        api.pickKey?.(kind,id);paintKeySelection();board.focus({preventScroll:true});return;
      }
      if(span.locked||shot.locked||obj.locked||kind==='lights'&&scope.JJShotLighting.lamp(span.draft,shot,obj)?.locked){
        api.notice('请先解锁场景、镜头和对象。');return;
      }
      if(op==='remove'&&!existing)return;
      const candidate={...shot,motion:{...shot.motion}};
      M.noteFrames(candidate,take.frames);
      const pose=op==='add'?M.pose(span.draft,kind,id,M.timeAt(span.draft,shot,u)):null;
      const ok=op==='add'?pose&&M.set(candidate,kind,id,u,pose):M.remove(candidate,kind,id,existing.u);
      if(!ok){api.notice('此处无法编辑关键帧。');return;}
      api.stop();api.before();
      M.restoreTrack(shot,kind,id,M.track(candidate,kind,id));
      selectedKey=op==='add'?{track:trackId,frame}:null;
      close();api.commit(true);seek(frame);api.pickKey?.(kind,id);paintKeySelection();board.focus({preventScroll:true});
    }
    function stepKey(direction){
      const all=motionCache?.rows.flat()||[],g=state(),frame=playhead(),span=S.locate(g.scene,frame/FPS).span;
      const choice=selectedKey?JSON.parse(selectedKey.track):null;
      const options=all.filter(item=>{
        const [clip,,kind,id]=JSON.parse(item.trackId);
        return choice?clip===choice[0]&&kind===choice[2]&&id===choice[3]:clip===span?.clipId&&kind===g.kind&&id===g.selected;
      }).flatMap(item=>item.marks.map(f=>({f,track:item.trackId}))).filter(o=>direction*(o.f-frame)>0).sort((a,b)=>direction*(a.f-b.f));
      if(options.length)editAt(options[0].f,'select',options[0].track);
    }
    function sync(){
      if(state().playing&&signature){
        board.style.setProperty('--mt-clock',100*clamp(playhead(),0,horizon)/horizon+'%');
        return;
      }
      const {scene}=state();const spans=S.describeFilm(scene);
      const source=sceneKey(scene),local=S.library(scene).find(r=>r.id===source);
      const lines=new Map(),records=[];let max=0;
      const register=(row,item)=>{records.push(item);if(!lines.has(row))lines.set(row,[]);lines.get(row).push(item);};
      const lanes=new Map();
      for(const s of [scene,...spans.map(r=>r.draft)]){
        for(const l of S.lanes(s))if(l.kind!=='shots'){
          const i=S.lanes(s).filter(x=>x.kind===l.kind).findIndex(x=>x.id===l.id);
          const row=l.kind+':'+i;if(!lanes.has(row))lanes.set(row,{name:l.name,kind:l.kind,ordinal:i});
        }
      }
      for(const span of spans){
        const {startFrame:base,clipId}=span,end=base+span.frames;max=Math.max(max,end);
        register('scene',{kind:'scene',id:clipId,clipId,ref:span.id,name:span.name,from:base,to:end,offset:span.sourceFrame,hidden:span.hidden});
        for(const c of S.cameraRuns(span)){
          register('camera',{kind:'camera',id:c.id??'auto-'+c.from,clipId,base,ref:c.ref,name:span.draft.shots.find(x=>x.id===c.ref)?.name||'机位',from:base+c.from,to:base+c.to,offset:c.offset||0,fallback:!c.id,hidden:span.hidden});
        }
        for(const [row,{kind,ordinal}] of lanes){
          const l=S.lanes(span.draft).filter(x=>x.kind===kind)[ordinal];if(!l)continue;
          for(const c of l.clips){
            const from=base+Math.max(0,c.from-span.sourceFrame),to=Math.min(end,base+c.to-span.sourceFrame);
            if(to>from)register(row,{kind:'object',id:c.id,clipId,lane:l.id,ref:c.ref,from,to,name:span.draft[kind].find(o=>o.id===c.ref)?.name||l.name,locked:span.locked||!!span.draft[kind].find(o=>o.id===c.ref)?.locked,hidden:span.hidden});
          }
        }
      }
      if(!gesture){
        horizon=Math.max(6*FPS,max+FPS*2);
        const revision=state().revision;
        if(!Number.isFinite(revision)||motionCache?.scene!==scene||motionCache?.revision!==revision){
          const rows=motionRows(spans);
          motionCache={scene,revision,rows,signature:JSON.stringify(rows)};
        }
        const motion=motionCache.rows,sig=JSON.stringify([source,local?.locked,[...lanes],records,horizon])+motionCache.signature;
        if(signature!==sig){
          signature=sig;items=new Map(records.map(item=>[key(item),item]));
          const out=(row,label,kind,ordinal)=>'<div class="mt-row" data-kind="'+kind+'"><b title="'+esc(label)+'">'+esc(label)+'</b><div class="mt-line" data-mt-lane="'+esc(row)+'" data-mt-kind="'+kind+'" data-ordinal="'+ordinal+'">'+
            (lines.get(row)??[]).map(item=>'<button data-mt-item="'+esc(key(item))+'" '+(item.kind==='scene'?'data-mt-scene="'+esc(item.ref)+'"':item.kind==='camera'&&item.fallback?'data-mt-take="'+esc(item.ref)+'"':'data-mt-clip="'+esc(item.id)+'"')+' style="left:'+100*item.from/horizon+'%;width:'+100*(item.to-item.from)/horizon+'%" class="'+(item.fallback?'mt-default ':'')+(item.hidden?'mt-muted':'')+'" title="'+esc(item.name+' · '+rangeLabel(item.from,item.to)+(item.fallback?' · 场内机位':''))+'"><i data-trim="start"></i>'+esc(item.name)+'<i data-trim="end"></i></button>').join('')+'</div></div>';
          rows.innerHTML=out('scene','场景','scene',0)+out('camera','相机','shots',0)+motionMarkup(motion)+[...lanes].map(([row,l])=>out(row,l.name,l.kind,l.ordinal)).join('');
          if(!spans.length)rows.querySelector('[data-mt-lane="scene"]').dataset.empty='从图层拖入场景';
          const end=sec(horizon),step=[.25,.5,1,2,5,10,15,30,60,120,300,600].find(x=>end/x<=12)||Math.ceil(end/12);
          let ticks='';for(let t=0;t<end;t+=step)ticks+='<span style="left:'+100*t/end+'%">'+t+'</span>';
          $('.mt-ticks').innerHTML=ticks;
          if(selection&&!items.has(selection))close();else markSelection();
          if(selectedKey&&!motion.some(list=>list.some(item=>item.trackId===selectedKey.track&&item.marks.includes(selectedKey.frame))))selectedKey=null;
          paintKeySelection();
        }
      }
      board.style.setProperty('--mt-clock',100*clamp(playhead(),0,horizon)/horizon+'%');
    }
    function addDialog(){
      selection=null;markSelection();const scene=state().scene,library=S.library(scene),from=playhead();
      show('<label>场景<select data-mt-ref>'+library.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'</select></label>'+frameInput('in','起点（秒）',from)+frameInput('out','终点（秒）',from+Math.max(1,Math.round(scene.duration*FPS)))+'<button data-mt="insert">排入场景轨</button>');
      $('[data-mt-ref]').value=sceneKey(scene);
    }
    function settings(){
      selection=null;markSelection();const scene=state().scene,active=S.library(scene).find(r=>r.id===sceneKey(scene));if(!active)return;
      show('<label>场名<input data-mt-name maxlength="80" value="'+esc(active.name)+'"></label><label>素材时长（秒）<input data-mt-length type="number" min=".042" step="any" value="'+sec(Math.round(scene.duration*FPS))+'"></label><label>入场<select data-mt-blend><option value="0">切换</option><option value="6">叠化 0.25 秒</option><option value="12">叠化 0.5 秒</option><option value="24">叠化 1 秒</option></select></label><button data-mt="save-scene">保存场景</button>');
      $('[data-mt-blend]').value=S.current(scene)?.blend||0;
      if(api.segments?.length){
        const label=document.createElement('label'),select=document.createElement('select');label.textContent='对应片段';select.dataset.mtSegment='';
        select.add(new Option('沿用各镜绑定',''));api.segments.forEach((s,i)=>select.add(new Option((i+1)+' · '+s.name,s.id)));
        const bound=scene.shots[0]?.momoSegment;if(bound&&scene.shots.every(s=>s.momoSegment===bound))select.value=bound;
        label.append(select);$('[data-mt="save-scene"]').before(label);
      }
      $('[data-mt="save-scene"]').disabled=!!active.locked;
    }
    on(options,'change',e=>{
      if(!e.target.matches('[data-mt-ref]'))return;const draft=draftFor(state().scene,e.target.value);
      $('[data-mt-out]').value=sec(Math.round(($('[data-mt-in]').valueAsNumber+draft.duration)*FPS));
    });
    on(board,'click',e=>{
      if(state().locked)return;
      const target=e.target.closest('button');
      if(target?.hasAttribute('data-mt-frame')){
        editAt(Number(target.dataset.mtFrame),keyTool==='erase'?'remove':'select',target.dataset.mtTrack);return;
      }
      if(target?.hasAttribute('data-mt-key-step')){stepKey(Number(target.dataset.mtKeyStep));return;}
      const line=e.target.closest('[data-mt-motion-row]');
      if(!target&&line&&keyTool==='add'){
        const f=frameAt(line,e.clientX),here=motionCache.rows[Number(line.dataset.mtMotionRow)];
        const item=here?.find(o=>f>=o.from&&f<o.to);
        // Between or outside spans on this compact row, only use an unambiguous source track.
        if(item)editAt(f,'add',item.trackId);
        else if(here?.length===1)editAt(f,'add',here[0].trackId);
        else api.notice('请选择对象后在时间尺上点按添加。');
        return;
      }
      if(!target)return;
      if(target.hasAttribute('data-mt-item')){
        if(ignoreClick){ignoreClick=false;return;}
        const item=items.get(target.dataset.mtItem);
        if(item){
          const active=sceneKey(state().scene),owner=item.kind==='scene'?item.ref:S.describeFilm(state().scene).find(s=>s.clipId===item.clipId)?.id;
          pick(item,active!==owner||playhead()<item.from||playhead()>=item.to);
        }
        return;
      }
      const a=target.dataset.mt;
      if(a==='collapse'){rows.hidden=!rows.hidden;if(rows.hidden)close();target.setAttribute('aria-expanded',String(!rows.hidden));target.textContent=rows.hidden?'⌃':'⌄';}
      if(a==='close')close();
      if(a==='settings')settings();
      if(a==='add')addDialog();
      if(a==='insert'){
        const from=Math.round($('[data-mt-in]').valueAsNumber*FPS),to=Math.round($('[data-mt-out]').valueAsNumber*FPS),id=$('[data-mt-ref]').value;
        if(edit(s=>S.setSceneClip(s,id,from,to))){close();seek(from);}
      }
      if(a==='layer'){
        selection=null;markSelection();show('<label>轨道类型<select data-mt-kind>'+Object.entries(S.kinds).filter(([k])=>k!=='shots').map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label><button data-mt="create-layer">添加轨道</button>');
      }
      if(a==='create-layer'&&edit(s=>{
        if(S.current(s)?.locked)throw Error('请先解锁场景。');
        const k=options.querySelector('select').value,ls=S.writable(s);ls.push({id:crypto.randomUUID(),kind:k,name:S.kinds[k]+' '+(ls.filter(l=>l.kind===k).length+1),clips:[]});
      },false)){rows.hidden=false;close();}
      if(a==='save-scene'){
        if(edit(s=>{
          if(S.current(s)?.locked)throw Error('请先解锁场景。');
          const name=$('[data-mt-name]').value.trim(),len=$('[data-mt-length]').valueAsNumber;
          if(!name||!scope.JJFilmTimeline.resize(s,len))throw Error('请输入有效场名和素材时长。');
          S.ensure(s);const row=S.current(s);row.name=name;row.blend=+$('[data-mt-blend]').value;
          const seg=$('[data-mt-segment]')?.value;if(seg)for(const shot of s.shots)if(shot.momoSegment!==seg){shot.momoSegment=seg;delete shot.momoShot;}
        },false)){close();}
      }
      if(['split','join','remove-clip','save-clip'].includes(a))action(a);
    });
    on(document,'keydown',e=>{
      if(e.defaultPrevented||e.isComposing||state().locked||document.querySelector('dialog[open]')||e.altKey||e.shiftKey)return;
      if(e.target!==slider&&e.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
      if(board.contains(e.target)&&selection&&((e.ctrlKey||e.metaKey)&&e.code==='KeyB'||!e.ctrlKey&&!e.metaKey&&e.key==='Delete')){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)action(e.code==='KeyB'?'split':'remove-clip');return;
      }
      if(e.ctrlKey||e.metaKey)return;
      if(e.code==='KeyK'||(e.code==='Space'&&e.target===slider)){e.preventDefault();if(!e.repeat)play.click();}
    });
    on(board,'keydown',e=>{
      if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||state().locked||e.target.closest('input:not([type=range]),textarea,select,[contenteditable="true"]'))return;
      const key=e.code||e.key;
      if(key==='Insert'||key==='BracketLeft'||key==='BracketRight'||key==='Escape'&&keyTool!=='select'||key==='Delete'&&selectedKey){
        e.preventDefault();e.stopPropagation();
        if(e.repeat)return;
        if(key==='Delete')editAt(selectedKey.frame,'remove',selectedKey.track);
        if(key==='Insert')editAt(playhead(),'add');
        if(key==='BracketLeft'||key==='BracketRight')stepKey(key==='BracketLeft'?-1:1);
        if(key==='Escape')setTool('select');return;
      }
      if(e.key==='Delete'&&selection&&!state().locked&&!e.target.closest('input,select,textarea,[contenteditable="true"]')){
        e.stopPropagation();e.preventDefault();if(!e.repeat)action('remove-clip');
      }
    });
    const kindMime='application/x-momo-stage-kind-';
    let dropLine=null;
    function clearDrop(){
      if(dropLine){dropLine.classList.remove('mt-drop');dropLine.style.removeProperty('--mt-insert');dropLine=null;}
    }
    function dropTarget(event,kind){
      const hovered=event.target.closest('[data-mt-lane]');
      const line=hovered?.dataset.mtKind===kind?hovered:[...rows.querySelectorAll('[data-mt-lane]')].find(el=>el.dataset.mtKind===kind);
      if(!line)return null;
      const raw=frameAt(line,event.clientX);
      const tolerance=10*horizon/Math.max(1,line.getBoundingClientRect().width);
      const candidates=[playhead(),0];
      for(const el of line.querySelectorAll('[data-mt-item]')){
        const item=items.get(el.dataset.mtItem);
        if(item)candidates.push(item.to,item.from);
      }
      let from=raw,distance=Infinity;
      for(const point of candidates){
        const d=Math.abs(point-raw);
        if(d<=tolerance&&d<distance){from=point;distance=d;}
      }
      return {line,from};
    }
    on(board,'dragover',e=>{
      if(state().locked||!e.dataTransfer.types.includes(MIME))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';
      const kind=e.dataTransfer.types.find(type=>type.startsWith(kindMime))?.slice(kindMime.length);
      const dest=dropTarget(e,kind);clearDrop();
      if(dest){dropLine=dest.line;dropLine.classList.add('mt-drop');dropLine.style.setProperty('--mt-insert',100*dest.from/horizon+'%');}
    });
    on(board,'dragleave',e=>{if(!board.contains(e.relatedTarget))clearDrop();});
    on(root,'dragend',clearDrop);
    on(board,'drop',e=>{
      clearDrop();if(!e.dataTransfer.types.includes(MIME)||state().locked)return;e.preventDefault();
      try{
        const entity=JSON.parse(e.dataTransfer.getData(MIME)),row=entity.kind,s=state().scene;
        const dest=dropTarget(e,row);if(!dest)throw Error('找不到这个对象的时间轨。');
        const {line,from}=dest;
        const span=S.describeFilm(s).find(r=>r.startFrame<=from&&from<r.startFrame+r.frames);
        let result,itemKey;
        if(row==='scene'){
          const draft=draftFor(s,entity.id);if(!draft)throw Error('场景不存在。');
          if(!edit(scene=>{result=S.setSceneClip(scene,entity.id,from,from+Math.max(1,Math.round(draft.duration*FPS)));}))return;
          itemKey=key({kind:'scene',clipId:result.id,id:result.id});
        }else{
          if(!span||span.id!==(entity.sceneId??sceneKey(s)))throw Error('请拖到所属场景段内。');
          const local=from-span.startFrame,draft=span.draft;
          if(row==='shots'){
            const bounds=scope.JJFilmTimeline.bounds(draft,entity.id);if(!bounds)throw Error('该机位不在此场景中。');
            if(!edit(scene=>{result=S.setCameraClip(scene,span.clipId,entity.id,local,Math.min(span.frames,local+bounds.frames));}))return;
            itemKey=key({kind:'camera',clipId:span.clipId,id:result.id});
          }else{
            if(span.locked)throw Error('请先解锁场景。');
            const lane=S.lanes(draft).filter(l=>l.kind===row)[Number(line.dataset.ordinal)];
            if(!lane)throw Error('请先为这个场景添加对应的对象轨。');
            const a=span.sourceFrame+local,to=Math.min(a+48,span.sourceFrame+span.frames,Math.round(draft.duration*FPS));
            if(!edit(()=>{result=S.setClip(draft,lane.id,entity.id,a,to);}))return;
            itemKey=key({kind:'object',clipId:span.clipId,lane:lane.id,id:result.id});
          }
        }
        seek(from);const item=items.get(itemKey);if(item)pick(item,false);
      }catch(err){api.notice(err.message);}
    });
    on(rows,'pointerdown',e=>{
      if(e.button!==0||state().locked)return;const el=e.target.closest('[data-mt-item]'),item=items.get(el?.dataset.mtItem);if(!item)return;
      gesture={id:e.pointerId,el,item,origin:e.clientX,trim:e.target.dataset.trim,from:item.from,to:item.to};el.setPointerCapture(e.pointerId);
    });
    on(rows,'pointermove',e=>{
      const g=gesture;if(!g||g.id!==e.pointerId)return;
      const dx=e.clientX-g.origin;if(!g.moved&&Math.abs(dx)<3)return;g.moved=true;
      const it=g.item,w=g.el.parentElement.clientWidth,base=it.kind==='scene'?0:(S.describeFilm(state().scene).find(x=>x.clipId===it.clipId)?.startFrame??0);
      const span=S.describeFilm(state().scene).find(x=>x.clipId===it.clipId),end=it.kind==='scene'?horizon:base+span.frames,df=Math.round(dx/w*horizon);
      let a=it.from,b=it.to;
      if(g.trim==='start')a=clamp(a+df,base,b-1);
      else if(g.trim==='end')b=clamp(b+df,a+1,end);
      else{const slide=clamp(df,base-a,end-b);a+=slide;b+=slide;}
      g.from=a;g.to=b;g.el.style.left=100*a/horizon+'%';g.el.style.width=100*(b-a)/horizon+'%';g.el.classList.add('mt-dragging');
    });
    function finish(e){
      const g=gesture;if(!g||g.id!==e.pointerId)return;gesture=null;if(!g.moved)return;
      signature='';g.el.classList.remove('mt-dragging');
      if(e.type==='pointerup'&&(g.from!==g.item.from||g.to!==g.item.to)){ignoreClick=true;setTimeout(()=>ignoreClick=false,0);edit(scene=>put(scene,g.item,g.from,g.to));}
      sync();close();
    }
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])on(rows,ev,finish);
    sync();return {sync,close};
  }
  scope.MomoStageTimelineUI={mount};
})(globalThis);
