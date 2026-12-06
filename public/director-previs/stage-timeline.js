/* The open set stays in the legacy scene shape. Other sets keep independent
   state; their ordered entries are the film's scene command track. */
(function(scope){
  'use strict';
  const FPS=24,T=()=>scope.JJFilmTimeline;
  const kinds={shots:'相机',actors:'人物',props:'道具',lights:'灯光'};
  const id=()=>crypto.randomUUID();
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(n,lo));
  const frameCount=s=>Math.max(1,Math.round(T().duration(s)*FPS));
  const bare=s=>{const {stageSequence,momoSegmentNotes,momoEdited,...draft}=s;return draft;};
  const initial='scene-initial', cursor=new WeakMap(), drawing=new WeakMap();
  function current(s){return s.stageSequence?.scenes.find(row=>row.id===s.stageSequence.active);}
  function library(s){
    const rows=s.stageSequence?.scenes??[{id:initial,name:s.shots[0]?.block?.place||'场景 1',blend:0}];
    return rows.map(r=>({...r,draft:r.draft??s,locked:!!r.locked,hidden:!!r.hidden}));
  }
  function ensure(s){
    if(!s.stageSequence)s.stageSequence={v:1,active:initial,scenes:[{id:initial,name:s.shots[0]?.block?.place||'场景 1',blend:0}]};
    return s.stageSequence;
  }
  // Old films keep following their original scene order and changing shot lengths
  // until a command is edited. The first edit takes a snapshot of that arrangement.
  function commands(s){
    if(s.stageSequence?.clips)return s.stageSequence.clips;
    let end=0;
    return library(s).map(row=>{
      const from=end;end+=frameCount(row.draft);
      return {id:row.id,ref:row.id,from,to:end,sourceFrame:0,cameras:[]};
    });
  }
  function writableCommands(s){const list=commands(s);return ensure(s).clips??=list;}
  function describeFilm(s){
    const sources=new Map(library(s).map(row=>[row.id,row]));
    return commands(s).map(c=>{
      const row=sources.get(c.ref);
      return {...row,clipId:c.id,startSeconds:c.from/FPS,endSeconds:c.to/FPS,startFrame:c.from,frames:c.to-c.from,
        sourceFrame:c.sourceFrame,cameras:c.cameras};
    });
  }
  function switchScene(s,target,keepCursor=false){
    const seq=s.stageSequence,row=seq?.scenes.find(o=>o.id===target);
    if(!keepCursor)cursor.delete(seq||s);
    if(!row?.draft)return s;
    current(s).draft=bare(s);
    const next=row.draft;delete row.draft;
    seq.active=row.id;return {...next,stageSequence:seq};
  }
  function addScene(s,{schedule=true}={}){
    const seq=ensure(s),row={id:id(),name:'场景 '+(seq.scenes.length+1),blend:0,draft:structuredClone(bare(s))};
    if(!schedule)writableCommands(s);
    seq.scenes.splice(seq.scenes.indexOf(current(s))+1,0,row);
    if(schedule&&seq.clips){
      const from=seq.clips.at(-1)?.to||0;
      seq.clips.push({id:id(),ref:row.id,from,to:from+frameCount(row.draft),sourceFrame:0,cameras:[]});
    }
    return switchScene(s,row.id);
  }
  function retain(previous,next){if(previous.stageSequence)next.stageSequence=previous.stageSequence;return next;}
  const total=s=>commands(s).at(-1)?.to/FPS||0;
  const snap=n=>Math.floor(n+1e-7);
  function sourceTime(span,local){return clamp(span.sourceFrame+local,0,frameCount(span.draft)-1)/FPS;}
  function locate(s,seconds){
    const spans=describeFilm(s),end=spans.at(-1)?.endSeconds||0,t=clamp(seconds,0,end);
    // The right boundary previews the last frame and never leaks into an adjacent source.
    const f=Math.max(0,Math.min(t*FPS,end*FPS-1)),span=spans.find(o=>f+1e-7>=o.startFrame && f+1e-7<o.startFrame+o.frames);
    return {span:span&&!span.hidden?span:null,time:span?sourceTime(span,f-span.startFrame):0,local:span?f-span.startFrame:0,seconds:t};
  }
  function rememberPoint(s,point){cursor.set(s.stageSequence||s,point);}
  function globalTime(s,time){
    const point=cursor.get(s.stageSequence||s);
    if(point&&Math.abs(point.time-time)<1e-7)return point.seconds;
    const spans=describeFilm(s),key=current(s)?.id??initial;
    const span=spans.find(r=>r.id===key&&r.clipId===point?.span?.clipId)??spans.find(r=>r.id===key);
    return span?clamp(span.startSeconds+time-span.sourceFrame/FPS,span.startSeconds,span.endSeconds):0;
  }
  function activePoint(s,time){
    const point=cursor.get(s.stageSequence||s);
    if(!point||Math.abs(time-point.time)>1e-7)return null;
    return point;
  }
  function forget(s){cursor.delete(s.stageSequence||s);}
  function checkRange(from,to){
    if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<=from)
      throw Error('请设置有效的入点、出点，至少相隔一帧。');
  }
  function checkOffset(offset){if(!Number.isSafeInteger(offset)||offset<0)throw Error('素材起点无效。');}
  function trimCameras(list,start,end){
    return list.filter(c=>c.from<end&&c.to>start).map(c=>({...c,from:Math.max(c.from,start)-start,to:Math.min(c.to,end)-start,
      offset:c.offset+Math.max(0,start-c.from)}));
  }
  function sliceClip(c,from,to,keepId){
    const trim=from-c.from,next={...c,id:keepId?c.id:id(),from,to};
    if('sourceFrame' in c){
      next.sourceFrame=c.sourceFrame+trim;next.cameras=trimCameras(c.cameras,trim,to-c.from);
      // Each occurrence owns its camera cuts, including the two halves of a split.
      if(!keepId)next.cameras.forEach(k=>k.id=id());
    }else if('offset' in c)next.offset=c.offset+trim;
    return next;
  }
  function writeRange(list,next,existing){
    if(existing&&!list.some(c=>c.id===existing))throw Error('这段时间片已移除。');
    const rest=[];
    for(const c of list){
      if(c.id===existing)continue;
      if(c.from>=next.to||c.to<=next.from){rest.push(c);continue;}
      if(existing)throw Error('所选区间与另一时间片重叠。');
      if(c.from<next.from)rest.push(sliceClip(c,c.from,next.from,true));
      if(c.to>next.to)rest.push(sliceClip(c,next.to,c.to,c.from>=next.from));
    }
    rest.push(next);list.splice(0,list.length,...rest.sort((a,b)=>a.from-b.from));return next;
  }
  function setSceneClip(s,ref,from,to,existing,sourceFrame){
    checkRange(from,to);
    if(!library(s).some(row=>row.id===ref))throw Error('场景不在当前工程。');
    const list=writableCommands(s),old=list.find(c=>c.id===existing);
    const start=sourceFrame??old?.sourceFrame??0;checkOffset(start);
    const shift=start-(old?.sourceFrame??start);
    return writeRange(list,{id:existing||id(),ref,from,to,sourceFrame:start,cameras:old?trimCameras(old.cameras,shift,shift+to-from):[]},existing);
  }
  function occurrence(s,key){const c=writableCommands(s).find(r=>r.id===key);if(!c)throw Error('请先选择场景时间片。');return c;}
  function remove(list,key){const i=list.findIndex(c=>c.id===key);if(i<0)throw Error('时间片已移除。');list.splice(i,1);}
  function removeSceneClip(s,key){remove(writableCommands(s),key);}
  function split(list,key,at){
    const index=list.findIndex(c=>c.id===key),c=list[index];
    if(!c||!Number.isSafeInteger(at)||at<=c.from||at>=c.to)throw Error('请把播放头移到时间片内部。');
    const parts=[sliceClip(c,c.from,at,true),sliceClip(c,at,c.to,false)];list.splice(index,1,...parts);return parts[1];
  }
  function join(list,key,field){
    const index=list.findIndex(c=>c.id===key),a=list[index],b=list[index+1];
    if(!a||!b||a.ref!==b.ref||a.to!==b.from||(field&&a[field]+a.to-a.from!==b[field]))
      throw Error('只能拼接相邻、同素材且源时间连续的两段。');
    if(field==='sourceFrame'){
      const shift=a.to-a.from;
      a.cameras.push(...b.cameras.map(c=>({...c,from:c.from+shift,to:c.to+shift})));
    }
    a.to=b.to;list.splice(index+1,1);return a;
  }
  const splitSceneClip=(s,key,at)=>split(writableCommands(s),key,at);
  const joinSceneClip=(s,key)=>join(writableCommands(s),key,'sourceFrame');
  function setCameraClip(s,key,ref,from,to,existing,offset){
    checkRange(from,to);const c=occurrence(s,key),row=library(s).find(r=>r.id===c.ref);
    if(to>c.to-c.from||!row.draft.shots.some(shot=>shot.id===ref))throw Error('机位和入出点都须属于该场景时间片。');
    const old=c.cameras.find(k=>k.id===existing),start=offset??old?.offset??0;checkOffset(start);
    return writeRange(c.cameras,{id:existing||id(),ref,from,to,offset:start},existing);
  }
  const removeCameraClip=(s,key,cam)=>remove(occurrence(s,key).cameras,cam);
  const splitCameraClip=(s,key,cam,at)=>split(occurrence(s,key).cameras,cam,at);
  const joinCameraClip=(s,key,cam)=>join(occurrence(s,key).cameras,cam,'offset');
  const defaultLanes=()=>Object.keys(kinds).map(kind=>({id:kind,kind,name:kinds[kind],clips:[]}));
  function lanes(s){return s.stageTracks?.lanes??defaultLanes();}
  function writable(s){return (s.stageTracks??={v:1,lanes:defaultLanes()}).lanes;}
  function gate(s,kind,ref,time){
    if(!s.stageTracks)return true;
    const f=clamp(Math.floor(time*FPS+1e-7),0,Math.max(0,Math.round(s.duration*FPS)-1));
    let tracked=false;
    for(const lane of s.stageTracks.lanes){
      if(lane.kind!==kind)continue;
      for(const c of lane.clips)if(c.ref===ref){
        tracked=true;if(f>=c.from&&f<c.to)return true;
      }
    }
    return !tracked;
  }
  function trackCameraTime(s,time){
    if(!s.stageTracks)return time;
    const f=clamp(Math.floor(time*FPS+1e-7),0,Math.round(s.duration*FPS)-1);
    for(const lane of s.stageTracks.lanes){
      if(lane.kind!=='shots')continue;
      const clip=lane.clips.find(c=>c.from<=f&&f<c.to);
      const span=clip&&T().bounds(s,clip.ref);
      if(span)return (span.startFrame+Math.min(span.frames-1,f-clip.from))/FPS;
    }
    return time;
  }
  function clean(s){
    const seq=s.stageSequence;
    if(seq?.clips){
      for(const c of seq.clips)if(c.ref===seq.active)c.cameras=c.cameras.filter(k=>s.shots.some(shot=>shot.id===k.ref));
    }
    if(!s.stageTracks)return;
    const count=frameCount(s);
    for(const l of s.stageTracks.lanes){
      l.clips=l.clips.filter(c=>s[l.kind].some(o=>o.id===c.ref)&&c.from<count);
      for(const c of l.clips)c.to=Math.min(count,c.to);
    }
  }
  function setClip(s,laneId,ref,from,to,existing){
    const count=frameCount(s),lane=writable(s).find(r=>r.id===laneId);
    if(!lane||!s[lane.kind].some(o=>o.id===ref))throw Error('这条轨道不能放入该对象。');
    from=Math.round(from);to=Math.round(to);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to>count||to<=from)throw Error('入点与出点须在本场内，至少相隔一帧。');
    if(lane.clips.some(c=>c.id!==existing&&c.from<to&&c.to>from))throw Error('这段时间已占用，请调整入出点或另建图层。');
    const clip=existing&&lane.clips.find(c=>c.id===existing);
    if(existing&&!clip)throw Error('时间片已移除。');
    const next={id:existing||id(),ref,from,to};
    if(clip)Object.assign(clip,next);else lane.clips.push(next);
    lane.clips.sort((a,b)=>a.from-b.from);return next;
  }
  function objectSlice(s,occurrence,laneId,clipId){
    const span=describeFilm(s).find(r=>r.clipId===occurrence);
    const lane=span&&lanes(span.draft).find(l=>l.id===laneId&&l.kind!=='shots');
    const clip=lane?.clips.find(c=>c.id===clipId);
    if(!clip)throw Error('对象时间片已移除。');
    if(span.locked||span.draft[lane.kind].find(o=>o.id===clip.ref)?.locked)throw Error('请先解锁所属场景或当前对象。');
    return {span,lane,clip};
  }
  function splitObjectClip(s,occurrence,laneId,clipId,frame){
    const {span,lane}=objectSlice(s,occurrence,laneId,clipId);
    if(frame<=span.startFrame||frame>=span.startFrame+span.frames)throw Error('请把播放头移到场景时间片内部。');
    return split(lane.clips,clipId,frame-span.startFrame+span.sourceFrame);
  }
  function joinObjectClip(s,occurrence,laneId,clipId){
    const {span,lane,clip}=objectSlice(s,occurrence,laneId,clipId);
    if(clip.to<=span.sourceFrame||clip.to>=span.sourceFrame+span.frames)throw Error('右侧时间片须位于本次场景区间内。');
    return join(lane.clips,clipId);
  }
  function valid(s,validateDraft){
    if(s.stageTracks){
      const tracks=s.stageTracks,ls=tracks.lanes;
      if(tracks.v!==1||!Array.isArray(ls)||!s.shots?.length)return false;
      const ids=new Set(),limit=frameCount(s);
      for(const l of ls){
        if(!l||!Object.hasOwn(kinds,l.kind)||typeof l.id!=='string'||ids.has(l.id)||typeof l.name!=='string'||!Array.isArray(l.clips))return false;
        ids.add(l.id);let end=0;
        for(const c of l.clips){
          if(!c||typeof c.id!=='string'||ids.has(c.id)||!s[l.kind]?.some(o=>o.id===c.ref)||!Number.isInteger(c.from)||!Number.isInteger(c.to)||c.from<end||c.to<=c.from||c.to>limit)return false;
          ids.add(c.id);end=c.to;
        }
      }
    }
    if(!s.stageSequence)return true;
    const seq=s.stageSequence,ids=new Set();
    if(seq.v!==1||!Array.isArray(seq.scenes)||!seq.scenes.length)return false;
    for(const r of seq.scenes){
      if(!r||typeof r.id!=='string'||ids.has(r.id)||typeof r.name!=='string'||!Number.isInteger(r.blend)||r.blend<0||r.blend>48)return false;
      ids.add(r.id);
      if(r.id===seq.active?!!r.draft:(!r.draft||r.draft.stageSequence||!validateDraft(r.draft)))return false;
    }
    if(!ids.has(seq.active))return false;
    if(seq.clips===undefined)return true;
    if(!Array.isArray(seq.clips))return false;
    const used=new Set(),refs=new Map(library(s).map(r=>[r.id,r.draft]));
    function validClip(c,end,limit,offset){
      if(!c||typeof c.id!=='string'||used.has(c.id)||!Number.isSafeInteger(c.from)||!Number.isSafeInteger(c.to)||
        c.from<end||c.to<=c.from||c.to>limit||!Number.isSafeInteger(c[offset])||c[offset]<0)return false;
      used.add(c.id);return true;
    }
    let end=0;
    for(const c of seq.clips){
      if(!validClip(c,end,Number.MAX_SAFE_INTEGER,'sourceFrame')||!refs.has(c.ref)||!Array.isArray(c.cameras))return false;
      end=c.to;let cameraEnd=0;
      for(const k of c.cameras){
        if(!validClip(k,cameraEnd,c.to-c.from,'offset')||!refs.get(c.ref).shots.some(o=>o.id===k.ref))return false;
        cameraEnd=k.to;
      }
    }
    return true;
  }
  function ranges(s,from=0,to=s.duration){
    return lanes(s).flatMap(l=>l.clips.map(c=>({
      kind:l.kind,name:s[l.kind].find(o=>o.id===c.ref)?.name??'',startSeconds:Math.max(from,c.from/FPS),endSeconds:Math.min(to,c.to/FPS)
    }))).filter(r=>r.endSeconds>r.startSeconds);
  }
  function commandCamera(s,span,frame,time){
    const override=span?.cameras.find(c=>c.from<=snap(frame)&&snap(frame)<c.to);
    if(override){
      const take=T().bounds(s,override.ref);
      if(take)return (take.startFrame+clamp(override.offset+frame-override.from,0,take.frames-1))/FPS;
    }
    return trackCameraTime(s,time);
  }
  function cameraTime(s,time){
    const sample=drawing.get(s.shots)||activePoint(s,time);
    return sample?.span?commandCamera(s,sample.span,sample.local,time):trackCameraTime(s,time);
  }
  function cameraRuns(row){
    const draft=row.draft,cuts=new Set([0,row.frames]);
    function mark(frame){if(frame>0&&frame<row.frames)cuts.add(frame);}
    for(const shot of T().spans(draft))mark(shot.startFrame-row.sourceFrame);
    for(const lane of lanes(draft))if(lane.kind==='shots')for(const c of lane.clips){
      mark(c.from-row.sourceFrame);mark(c.to-row.sourceFrame);
    }
    for(const c of row.cameras){mark(c.from);mark(c.to);}
    const points=[...cuts].sort((a,b)=>a-b),runs=[];
    for(let i=1;i<points.length;i++){
      const from=points[i-1],to=points[i],clip=row.cameras.find(c=>c.from<=from&&from<c.to);
      const camera=commandCamera(draft,row,from,sourceTime(row,from)),take=T().shotAt(draft,camera);
      const offset=clip?clip.offset+from-clip.from:snap(camera*FPS)-take.startFrame;
      const ref=take.shot.id,prev=runs.at(-1);
      if(prev&&prev.ref===ref&&prev.id===clip?.id&&prev.offset+prev.to-prev.from===offset){prev.to=to;continue;}
      runs.push({ref,from,to,offset,...(clip?{id:clip.id}:{})});
    }
    return runs;
  }
  function black(canvas){
    const ctx=canvas.getContext('2d');ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.restore();
  }
  function renderRow(renderer,row,local,options){
    const draft=row.draft,time=sourceTime(row,local);
    drawing.set(draft.shots,{span:row,local});
    try{renderer.draw(draft,time,options);}finally{drawing.delete(draft.shots);}
    return time;
  }
  function draw(renderer,canvas,s,time,options,composition){
    const point=activePoint(s,time);
    if(!composition&&(point?!point.span:current(s)?.hidden)){black(canvas);return;}
    const spans=composition?.spans??(s.stageSequence?describeFilm(s):null);
    const key=current(s)?.id??initial;
    const index=composition?.index??spans?.findIndex(row=>point?.span?row.clipId===point.span.clipId:row.id===key);
    const incoming=spans?.[index],local=composition?.local??point?.local??time*FPS-(incoming?.sourceFrame||0);
    if(!incoming || (!point&&!composition&&(local<0||local>=incoming.frames))){
      renderer.draw(s,time,options);return;
    }
    const previous=spans[index-1],blend=Math.min(incoming.blend||0,incoming.frames);
    if(previous&&!previous.hidden&&previous.startFrame+previous.frames===incoming.startFrame && blend>0&&local<blend&&!options.pass){
      const buffer=document.createElement('canvas');buffer.width=canvas.width;buffer.height=canvas.height;
      renderRow(renderer,previous,previous.frames-1,options);
      buffer.getContext('2d').drawImage(canvas,0,0);
      renderRow(renderer,incoming,local,options);const ctx=canvas.getContext('2d');ctx.save();
      const u=clamp(local/blend,0,1);ctx.globalAlpha=1-u*u*(3-2*u);ctx.drawImage(buffer,0,0);ctx.restore();buffer.width=1;
    }else renderRow(renderer,incoming,local,options);
  }
  function exportFrames(s,mode,shot,afterFrame,selectedClip){
    const spans=describeFilm(s),parts=[];let frames=0;
    function append(index,local,count){
      if(count<=0)return;
      parts.push({start:frames,end:frames+count,local,index});frames+=count;
    }
    for(const [i,row] of spans.entries()){
      if(mode!=='shot'&&mode!=='segment'){
        append(-1,0,row.startFrame-frames);append(row.hidden?-1:i,0,row.frames);continue;
      }
      if(row.hidden)continue;
      if(mode==='shot'&&(row.id!==(current(s)?.id??initial)||(selectedClip&&row.clipId!==selectedClip)))continue;
      for(const run of cameraRuns(row)){
        const camera=row.draft.shots.find(k=>k.id===run.ref);
        if(mode==='shot'?camera.id!==shot.id:!shot.momoSegment||camera.momoSegment!==shot.momoSegment)continue;
        append(i,run.from,run.to-run.from);
      }
    }
    return {duration:frames/FPS,draw(renderer,canvas,t){
      if(!frames)return;
      const f=clamp(Math.round(t*FPS),0,frames-1),part=parts.find(p=>f<p.end);
      if(part.index===-1){black(canvas);return;}
      const row=spans[part.index],local=part.local+f-part.start,time=sourceTime(row,local);
      draw(renderer,canvas,row.draft,time,{view:'camera'},{spans,index:part.index,local});
      afterFrame?.(canvas,row.draft,time);
    }};
  }
  scope.MomoStageTimeline={FPS,kinds,current,ensure,library,describeFilm,total,locate,rememberPoint,activePoint,forget,globalTime,switchScene,addScene,retain,
    setSceneClip,removeSceneClip,splitSceneClip,joinSceneClip,setCameraClip,removeCameraClip,splitCameraClip,joinCameraClip,cameraRuns,
    lanes,writable,gate,cameraTime,clean,setClip,splitObjectClip,joinObjectClip,valid,ranges,draw,exportFrames};
})(globalThis);

