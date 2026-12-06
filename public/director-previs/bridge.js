/* Local adapter between the director project and the studio's shot timeline. */
(() => {
  const P = window.JJPrevis, T = window.JJFilmTimeline;
  const desk = window.JJPrevisDesk;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  let context;
  let timer;
  let source;
  function toast(message) {
    const notice = document.querySelector('#notice');
    notice.textContent = message; clearTimeout(timer);
    timer = setTimeout(() => { notice.textContent = ''; }, 4500);
  }
  function build(project) {
    const rows = project.rows;
    if (rows.length > T.maxShots) throw Error('台本有 '+rows.length+' 镜，单个预演工程最多 '+T.maxShots+' 镜。');
    if (rows.some(r => !Number.isFinite(r.duration) || r.duration <= 0 || r.duration > T.maxShotSeconds))
      throw Error('台本包含无效镜长，或单镜超过 60 秒。请在台本调整切点。');
    if (rows.reduce((sum, r) => sum + Math.max(1, Math.round(r.duration * 24)), 0) > T.maxSeconds * 24)
      throw Error('整片超过 600 秒，超出此预演工程的时长范围。');
    let currentSegment;
    let endFrame = 0;
    rows.forEach((r,i) => {
      if (r.segment !== currentSegment) {currentSegment = r.segment; endFrame = 0;}
      if (Math.round(r.start*24) !== endFrame || Math.round(r.end*24) <= endFrame)
        throw Error('第 '+(i+1)+' 镜的切点有空档、重叠或不足一帧，请在分镜台本调整。');
      endFrame = Math.round(r.end*24);
      if (rows[i+1]?.segment !== currentSegment && endFrame !== Math.round(r.segmentDuration*24))
        throw Error('第 '+(i+1)+' 镜的结束时间与片段时长不一致，请在分镜台本调整。');
    });
    const first = rows[0];
    const scene = first ? P.fromWords([first.place, first.action].join('，')) : window.JJSets.build('客厅，沙发前两位演员交谈，一盏窗光，双人中景，4秒。').scene;
    scene.title = project.name;scene.momoSource=project.signature;
    if (!JJOptics.supportedAspect(project.aspect)) throw Error('白模预演不支持项目画幅 '+project.aspect+'。');
    scene.aspect = project.aspect;
    if(Number.isFinite(project.shortEdge))scene.frameOptions={shortEdge:project.shortEdge,captions:'preview'};
    if (!rows.length) return scene;
    scene.shots = rows.map((row, i) => {
      const shot = P.shot(i);
      shot.momoSegment = row.segment; shot.momoShot = row.shot;
      shot.name = (row.place || '分镜')+' · '+(i+1);
      shot.duration = (Math.round(row.end*24)-Math.round(row.start*24))/24;
      shot.block = {place: row.place, action: row.action, line: row.line, sound: row.sound};
      return shot;
    });
    const allIds = [...new Set(rows.flatMap(r => r.cast || []))];
    if (allIds.length > JJSets.maxActors) throw Error('台本选用了 '+allIds.length+' 位角色，每个白模工程最多 '+JJSets.maxActors+' 位，可仅打开选中片段。');

    const cast = allIds.map((id,i) => {
      const character = project.characters.find(c=>c.id===id);
      if (!character) throw Error('片段选用的角色已不在项目角色库，请检查分镜出场角色。');
      const model=JJSets.peopleIn(character.description || character.name,1)?.[0] || 'adult';
      const actor=P.actor(i,model);actor.name=character.name;return actor;
    });
    if (allIds.length || rows.every(r=>Array.isArray(r.cast))) scene.actors = cast;
    scene.duration = T.duration(scene);
    rows.forEach((row,i) => {
      const s = scene.shots[i];
      const key = JJSets.knownSet(row.place);
      if (key && !JJStageTools.arrangeSet(scene, s, key)) throw Error('全片布景超出道具容量，请缩减台本或按片段预演。');
      if (row.camera) {
        const reference = P.legacyWords(row.camera);
        if (reference.shots[0]) P.useMove(s, reference.shots[0].move);
      }
      const framing = /大.*全景/.test(row.size)?'wide':/特写/.test(row.size)?'detail':/近景/.test(row.size)?'close':/中景/.test(row.size)?'medium':/全景/.test(row.size)?'full':null;
      if (Array.isArray(row.cast)) {
        scene.actors.forEach((a,idx)=>{JJStageTools.stageRecord(s,'actors',a.id).visible=row.cast.includes(allIds[idx]);});
        if (row.cast.length) s.target=cast[allIds.indexOf(row.cast[0])].id;
      }
      if (framing) P.frameScene(scene, s, framing);
    });
    if (!P.valid(scene)) throw Error('台本生成的镜头参数超出白模支持范围，请检查分镜字段。');
    return scene;
  }
  function seekSegment(id) {
    if(!id||!context)return;
    const scene=context.s.previs;
    const rows=MomoStageTimeline.describeFilm(scene);
    const scheduled=rows.filter(r=>!r.hidden);
    for(const row of [...scheduled.filter(r=>r.draft===scene),...scheduled.filter(r=>r.draft!==scene)]){
      const cut=MomoStageTimeline.cameraRuns(row).find(k=>row.draft.shots.find(s=>s.id===k.ref)?.momoSegment===id);
      if(cut){desk.openShot(cut.ref,row.id,(row.startFrame+cut.from)/24);return;}
    }
    // An unplaced set remains editable from its project segment.
    const row=MomoStageTimeline.library(scene).find(r=>!r.hidden&&r.draft.shots.some(s=>s.momoSegment===id));
    if(row)desk.openShot(row.draft.shots.find(s=>s.momoSegment===id).id,row.id);
  }
  function mount(project, host) {
    desk.unmount();
    const saved = project.saved ? JSON.parse(JSON.stringify(project.saved)) : null;
    if (saved && !P.valid(saved)) throw Error('此项目的白模草稿无法读取，请先保留原工程。');
    const scene = saved || build(project);
    window.MomoNativeModels=host.native;
    const imported=window.MomoNativeStage.merge(scene,project,!!saved);
    source=project.saved?.momoSource || project.signature;
    const s = {previs: scene, practice: {}, target: 'sd25'};
    context = {s, esc, asset: p => p, icon: () => '', toast, account:{user:{id:project.id}},
      persist: () => host.saveScene({...JSON.parse(JSON.stringify(s.previs)),momoSource:s.previs.momoSource || source,
        momoSegmentNotes:MomoStageAssignments.segmentNotes(s.previs),momoEdited:Date.now()}),
      saveMovie:host.saveMovie,collectMovie:host.collectMovie,collectStill:host.collectStill,rebuild:host.rebuild,plan:host.plan,advise:host.advise,openScript:host.openScript};
    context.subtitleTrack=project.subtitleTrack;
    context.showObjectColors=host.showObjectColors===true;
    context.segments=[...new Map(project.rows.map(r=>[r.segment,{id:r.segment,name:r.place||'分镜'}])).values()];
    document.querySelector('#main').innerHTML = desk.page(context);
    desk.mount(context);
    seekSegment(project.segment);
    if(imported&&scene.nativeCameraNote)toast(scene.nativeCameraNote);
    if (imported || !project.saved && project.rows.length) context.persist();
  }
  function reset(project) {
    // Build and validate before touching the active timeline. Allow undo back to the edited scene.
    const scene = build(project);
    window.MomoNativeStage.merge(scene,project);
    if (desk.busy()) throw Error('请先暂停播放或结束录制。');
    desk.unmount(); desk.remember(context.s.previs, context);
    source=project.signature;scene.momoSource=source;
    context.s.previs = window.MomoStageTimeline.retain(context.s.previs,scene);
    document.querySelector('#main').innerHTML = desk.page(context);
    desk.mount(context);seekSegment(project.segment);context.persist();
  }
  window.momoPreviz = {mount, reset, seekSegment, setSubtitles(track){if(context){context.subtitleTrack=track;desk.recaption();}}, close: () => {desk.unmount(); context = null;}};
})();
