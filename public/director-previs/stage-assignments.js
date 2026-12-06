/* Object assignments are part of the film draft. The viewport stays in its
   neutral modelling material while shot prompts use the production materials. */
(() => {
  'use strict';
  const selections=new WeakMap();
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cast=scene=>[...scene.actors,...scene.props];
  function materialLines(scene,shot,english=false,from=0,to=1){
    const span=JJFilmTimeline.bounds(scene,shot);
    return cast(scene).filter(o=>o.stageMaterial&&JJFilmTimeline.endpoints(scene,shot,o)?.start.visible!==false&&JJStagePairs.exposure(scene,span,[o],from,to).length)
      .map(o=>english?o.name+' — material: '+o.stageMaterial+'.':o.name+'的材质为'+o.stageMaterial+'。');
  }
  const materialText=(scene,shot,english=false)=>materialLines(scene,shot,english).join(english?' ':'');
  function orderedScenes(scene){
    if(window.MomoStageTimeline)return MomoStageTimeline.describeFilm(scene);
    const seq=scene.stageSequence;
    if(!Array.isArray(seq?.scenes)||!seq.scenes.length)return [{name:scene.title,draft:scene}];
    return seq.scenes.map(row=>({name:row.name,draft:row.id===seq.active?scene:row.draft})).filter(row=>row.draft?.shots);
  }
  function trackLine(row){
    const labels={shots:'使用机位',actors:'出场',props:'显示道具',lights:'启用灯光'};
    return Number(row.startSeconds.toFixed(2))+'–'+Number(row.endSeconds.toFixed(2))+' 秒，'+labels[row.kind]+'「'+row.name+'」。';
  }
  const trackNotes=scene=>(window.MomoStageTimeline?.ranges(scene)||[]).map(trackLine).join('\n');
  // An occurrence can reference a different camera while the actors keep playing
  // their original scene animation. Map the two time domains independently.
  function scheduledNotes(scene){
    const frames=n=>Number((n/24).toFixed(2)),results=new Map(),film=[];
    for(const row of orderedScenes(scene)){
      if(row.hidden)continue;
      const {draft}=row,sourceShots=JJFilmTimeline.spans(draft),last=sourceShots.at(-1);
      const text=[row.name+' · '+frames(row.startFrame)+'–'+frames(row.startFrame+row.frames)+' 秒'];
      for(const run of MomoStageTimeline.cameraRuns(row)){
        const cam=draft.shots.find(s=>s.id===run.ref),key=cam.momoSegment;
        const item=results.get(key)??{frames:0,lines:[]};
        const start=row.sourceFrame+run.from,finish=row.sourceFrame+run.to;
        const filmStart=row.startFrame+run.from;
        const focal=window.JJOptics && Number.isFinite(cam.fov)?Math.round(JJOptics.focal(cam.fov,JJOptics.gate(cam))):0;
        const props=[focal?focal+' mm':'',window.JJPrevis?.labels?.moves?.[cam.move],cam.block?.framing].filter(Boolean).join('，');
        function note(at,to,body){
          const line=origin=>frames(origin+at)+'–'+frames(origin+to)+' 秒，'+body;
          text.push(line(filmStart));item.lines.push(line(item.frames));
        }
        note(0,run.to-run.from,'使用机位「'+cam.name+'」'+(props?'，'+props:'')+'。');
        const materials=new Set();
        for(const shot of sourceShots){
          const a=Math.max(start,shot.startFrame),b=Math.min(finish,shot===last?finish:shot.endFrame);
          if(a>=b)continue;
          const lo=clamp01((a-shot.startFrame)/shot.frames),hi=clamp01((b-shot.startFrame)/shot.frames);
          const block=shot.shot.block||{},content=[block.place,block.action,block.line,block.sound].filter(Boolean).join('；');
          if(content)note(a-start,b-start,content);
          const ranges=MomoStageTimeline.ranges(draft,a/24,b/24).filter(r=>r.kind!=='shots');
          for(const r of ranges)note(r.startSeconds*24-start,r.endSeconds*24-start,
            ({actors:'出场',props:'显示道具',lights:'启用灯光'})[r.kind]+'「'+r.name+'」。');
          for(const mat of materialLines(draft,shot.shot,false,Math.min(lo,1-1/shot.frames),hi))materials.add(mat);
          const cropped=(shot.shot.interactions||[]).map(e=>({...e,from:Math.max(e.from,lo),to:Math.min(e.to,hi)})).filter(e=>e.to>e.from);
          if(cropped.length){
            const sliced={...shot.shot,interactions:cropped};
            const action=origin=>JJStagePairs.describe(draft,sliced,false,undefined,start-origin);
            const f=action(filmStart),g=action(item.frames);
            if(f)text.push(f);if(g)item.lines.push(g);
          }
        }
        for(const mat of materials){if(!item.lines.includes(mat))item.lines.push(mat);if(!text.includes(mat))text.push(mat);}
        item.frames+=run.to-run.from;if(key)results.set(key,item);
      }
      film.push(text.join('\n'));
    }
    return {film:film.join('\n\n'),segments:Object.fromEntries([...results].map(([key,v])=>[key,v.lines.join('\n')]))};
  }
  const clamp01=v=>Math.max(0,Math.min(1,v));
  function segmentNotes(scene){
    if(scene.stageSequence?.clips || scene.stageSequence?.scenes.some(r=>r.hidden))return scheduledNotes(scene).segments;
    const result=new Map();
    for(const {draft} of orderedScenes(scene)){
      for(const span of JJFilmTimeline.spans(draft)){
        const id=span.shot.momoSegment;
        if(!id)continue;
        const item=result.get(id)||{frames:0,materials:new Set(),actions:[],tracks:[]};
        const origin=span.startFrame-item.frames;
        for(const line of materialLines(draft,span.shot))item.materials.add(line);
        const action=JJStagePairs.describe(draft,span.shot,false,undefined,origin);
        if(action)item.actions.push(action);
        for(const range of window.MomoStageTimeline?.ranges(draft,span.start,span.end)||[]){
          const start=range.startSeconds-origin/24,end=range.endSeconds-origin/24;
          const previous=item.tracks.find(r=>r.kind===range.kind&&r.name===range.name&&Math.abs(r.endSeconds-start)<.00001);
          if(previous)previous.endSeconds=end;else item.tracks.push({...range,startSeconds:start,endSeconds:end});
        }
        item.frames+=span.frames;
        result.set(id,item);
      }
    }
    return Object.fromEntries([...result].map(([id,item])=>[id,[...item.materials,...item.actions,...item.tracks.map(trackLine)].join('\n')]));
  }
  function filmText(scene){
    if(scene.stageSequence?.clips || scene.stageSequence?.scenes.some(r=>r.hidden))return scheduledNotes(scene).film;
    let offset=0;
    return orderedScenes(scene).map(({name,draft,blend})=>{
      const end=offset+JJFilmTimeline.duration(draft),range=Number(offset.toFixed(2))+'–'+Number(end.toFixed(2))+' 秒';
      offset=end;
      return [name+' · '+range+(blend?' · 入场叠化 '+blend/24+' 秒':''),JJPrevis.text(draft),trackNotes(draft)].filter(Boolean).join('\n');
    }).join('\n\n');
  }
  function sync(root,scene,shot,ids){
    const pair=root.querySelector('[data-pair-properties]'),material=root.querySelector('[data-material-properties]');
    if(!pair||!material||!shot)return;
    const objects=cast(scene);
    const selected=ids.map(id=>objects.find(o=>o.id===id)).filter(Boolean);
    selections.set(root,{ids:[...ids],shot:shot.id});
    const single=ids.length===1?selected[0]:null;
    const options=[...new Set(objects.map(o=>o.stageMaterial).filter(Boolean))];
    const materialSig=JSON.stringify(single?[single.id,single.stageMaterial,single.locked,options]:[]);
    if(material.dataset.sig!==materialSig){
      material.dataset.sig=materialSig;material.hidden=!single;
      material.innerHTML=single?'<fieldset class="object-material"><label>成片材质<input data-stage-material maxlength="240" list="stage-materials" placeholder="例如：藏蓝色粗麻布" value="'+esc(single.stageMaterial)+'" '+(single.locked?'disabled':'')+'></label><datalist id="stage-materials">'+options.map(v=>'<option value="'+esc(v)+'"></option>').join('')+'</datalist></fieldset>':'';
    }
    const [a,b,c]=selected,compatible=ids.length>=2&&selected.length===ids.length?Object.entries(JJStagePairs.actions).filter(([k])=>JJStagePairs.fits(k,a,b,c)):[];
    const entries=compatible.length?(shot.interactions||[]).filter(e=>ids.includes(e.actor)&&ids.includes(e.target)&&(c?ids.includes(e.third):!e.third)):[];
    const duration=JJFilmTimeline.bounds(scene,shot).frames/24;
    const sig=JSON.stringify([shot.id,ids,selected.map(o=>[o.name,o.locked]),shot.locked,duration,entries,compatible.map(([k])=>k)]);
    if(pair.dataset.sig===sig)return;
    pair.dataset.sig=sig;pair.hidden=!compatible.length;
    if(!compatible.length){pair.replaceChildren();return;}
    const time=n=>Number(n.toFixed(3));
    function row(e){
      const last=entries.at(-1);
      const from=e?e.from:last&&last.to<1?last.to:0,to=e?e.to:1;
      return '<div class="stage-pair-row" data-assigned-pair="'+esc(e?.id)+'"><label>动作<select data-action>'+compatible.map(([k,v])=>'<option value="'+k+'" '+(k===e?.kind?'selected':'')+'>'+esc(v.label)+'</option>').join('')+'</select></label>'+
        '<div class="stage-pair-time">'+[['from','开始',from],['to','结束',to]].map(([k,n,v])=>'<label>'+n+'（秒）<input data-'+k+' type="number" min="0" max="'+time(duration)+'" step="any" value="'+time(v*duration)+'"></label>').join('')+'</div>'+
        '<button type="button" data-assign-action>'+ (e?'更新动作':'加入本镜')+'</button>'+ (e?' <button type="button" data-unassign-action>移除动作</button>':'')+'</div>';
    }
    pair.innerHTML='<fieldset '+(shot.locked||selected.some(o=>o.locked)?'disabled':'')+'><legend>'+selected.map(o=>esc(o.name)).join(' × ')+'</legend>'+
      entries.map(row).join('')+(entries.length?'<details><summary>追加动作</summary>'+row(null)+'</details>':row(null))+'</fieldset>';
  }
  function mount(root,api){
    const output=root.querySelector('[data-desk-page="output"]');
    if(output){
      const details=document.createElement('details');
      details.className='kd-disclosure';
      details.innerHTML='<summary>全片调度提示词</summary><textarea readonly rows="6" aria-label="全片调度提示词"></textarea><button type="button">复制全片提示词</button>';
      output.append(details);
      const field=details.querySelector('textarea');
      details.addEventListener('toggle',()=>{if(details.open)field.value=filmText(api.get().scene);},{signal:api.signal});
      details.querySelector('button').addEventListener('click',async()=>{
        field.value=filmText(api.get().scene);
        try{await navigator.clipboard.writeText(field.value);api.notice('全片调度提示词已复制');}
        catch{field.focus();field.select();api.notice('已选中全片提示词，可按 Ctrl+C 复制');}
      },{signal:api.signal});
    }
    root.addEventListener('change',event=>{
      if(!event.target.matches('[data-stage-material]'))return;
      const state=api.get(),selection=selections.get(root);
      const obj=selection?.ids.length===1&&cast(state.scene).find(o=>o.id===selection.ids[0]);
      if(!obj||obj.locked||state.locked)return;
      const value=event.target.value.trim().slice(0,240);
      if(value===(obj.stageMaterial||''))return;
      api.before();if(value)obj.stageMaterial=value;else delete obj.stageMaterial;
      api.commit(true);
    },{signal:api.signal});
    root.addEventListener('click',event=>{
      const button=event.target.closest('[data-assign-action],[data-unassign-action]');
      if(!button)return;
      const selection=selections.get(root),state=api.get();
      const shot=JJFilmTimeline.shotAt(state.scene,state.clock).shot;
      if(state.locked||shot.id!==selection?.shot||selection.ids.length<2||selection.ids.length>3)return;
      const row=button.closest('[data-assigned-pair]'),id=row.dataset.assignedPair;
      api.before();
      const result=button.hasAttribute('data-unassign-action')?JJStagePairs.removeInteraction(state.scene,shot,id):
        JJStagePairs.setInteraction(state.scene,shot,{id,actor:selection.ids[0],target:selection.ids[1],third:selection.ids[2],kind:row.querySelector('[data-action]').value,
          from:row.querySelector('[data-from]').valueAsNumber,to:row.querySelector('[data-to]').valueAsNumber,arrange:true});
      if(result.ok){if(Number.isFinite(result.time))api.seek(result.time);api.commit(true);}
      api.notice(result.message);
    },{signal:api.signal});
  }
  window.MomoStageAssignments={sync,mount,materialText,segmentNotes,filmText};
})();
