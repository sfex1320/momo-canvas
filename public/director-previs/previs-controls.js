/* 用舞台对象生成表单，数值直接进入同一份时间线与提示词。 */
(() => {
  'use strict';
  const P=window.JJPrevis;
  const S=window.JJStageTools,T=window.JJFilmTimeline;
  const groupNames={actors:'人物',props:'布景',lights:'灯光',shots:'镜头'};
  const field=(key,label,input)=>'<label class="pv-field"><span>'+label+'</span>'+input+'</label>';
  function choice(U,options,selected){return Object.entries(options).map(([k,v])=>'<option value="'+U.esc(k)+'"'+(k===selected?' selected':'')+'>'+U.esc(v)+'</option>').join('');}
  function select(U,k,label,options,v){return field(k,label,'<select data-pv-field="'+k+'">'+choice(U,options,v)+'</select>');}
  function number(U,k,label,obj,lo,hi,step=.1){
    return field(k,label,'<input data-pv-field="'+k+'" type="number" inputmode="decimal" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+U.esc(obj[k])+'">');
  }
  function text(U,key,name,obj){return field(key,name,'<input type="text" data-pv-field="'+key+'" maxlength="48" value="'+U.esc(obj[key])+'">');}
  function command(act,label,more=''){return '<button type="button" class="pv-button" data-pv="'+act+'" '+more+'>'+label+'</button>';}
  function grid(items){return '<div class="pv-fields">'+items.join('')+'</div>';}
  function section(title,html){return '<fieldset class="pv-set"><legend>'+title+'</legend>'+html+'</fieldset>';}
  function coords(U,o,xyz,lo=-40,hi=40){const ys=['y','h'];return grid(xyz.map(([k,txt])=>number(U,k,txt,o,ys.includes(k)?0:lo,hi)));}
  function range(U,key,label,val,lo,hi,step,attr='data-pv-field'){
    return '<label class="pv-field pv-slider"><span>'+label+' <output>'+U.esc(val)+'</output></span><input type="range" '+attr+'="'+key+'" value="'+U.esc(val)+'" min="'+lo+'" max="'+hi+'" step="'+step+'"></label>';
  }
  function segmentPanel(U,scene,shot){
    const b=T.bounds(scene,shot),block=shot.block||{};
    const edge=(id,label,t)=>'<label class="pv-field"><span>'+label+'（秒）</span><input type="number" id="'+id+'" min="0" max="'+scene.duration+'" step="any" value="'+P.num(t)+'"></label>';
    const free=(key,label,placeholder)=>'<label class="pv-field"><span>'+label+'</span><textarea rows="2" data-block="'+key+'" maxlength="900" placeholder="'+U.esc(placeholder)+'">'+U.esc(block[key]||'')+'</textarea></label>';
    const total=scene.shots.length,n=b.index+1;
    const boundaries=[...(n>1?[edge('pv-in','与上一镜的切点',b.start)]:[]),...(n<total?[edge('pv-out','与下一镜的切点',b.end)]:[])];
    const extraTime=boundaries.length?grid(boundaries)+'<small>移动切点会同时调整相邻两镜，全片总长保持一致。</small>':'';
    return '<div class="kd-shotbar"><div><b>第 '+n+' / '+total+' 镜</b><span>'+P.num(b.start)+' – '+P.num(b.end)+' 秒</span></div><div class="kd-step">'+
      command('prev-shot','上一镜',n===1?'disabled':'')+command('next-shot','下一镜',n===total?'disabled':'')+'</div></div>'+
      '<div class="kd-shot-fields">'+field('shot-name','镜头名','<input id="pv-shot-name" data-shot-field="name" maxlength="48" value="'+U.esc(shot.name)+'">')+
      field('shot-duration','镜长（秒）','<input id="pv-shot-duration" data-shot-field="duration" type="number" min="'+(1/24)+'" max="60" step="any" inputmode="decimal" value="'+P.num(shot.duration)+'">')+'</div>'+
      (U.openScript?command('open-script','编辑本段剧本'):'')+
      '<details class="kd-disclosure" data-story-fold="words"><summary>本镜表演与声音备注</summary>'+free('action','动作','')+free('line','对白','')+free('sound','声音','')+'</details>'+
      '<details class="kd-disclosure" data-story-fold="place"><summary>场景与布景</summary>'+free('place','场景','例如，站台内侧，栏杆在画左。')+
      '<div class="pv-addline"><label>换布景 <select id="pv-set-preset">'+choice(U,S.setNames,'station')+'</select></label>'+command('arrange-set','用于这一镜')+'</div></details>'+
      shotEffects(U,shot,free)+
      '<details class="kd-disclosure" data-story-fold="prompt"><summary>本镜调度提示词</summary><pre id="shot-prompt"></pre>'+command('copy-shot','复制提示词')+'</details>'+
      '<details class="kd-disclosure" data-story-fold="cut"><summary>拆镜、复制与切点</summary><div class="pv-actions">'+command('split','在播放头拆镜')+command('duplicate','复制本镜')+'</div>'+extraTime+'</details>';
  }
  function shotEffects(U,shot,free){
    const v=shot.block?.vfx||{},d=shot.duration,n=(x)=>Number(x.toFixed(3));
    return '<details class="kd-disclosure pj-fx" data-story-fold="fx"><summary>画面特效与补充表演</summary>'+free('expression','补充白模演不出的细节','例如，她捏紧车票，话到嘴边又咽了回去。')+
      free('effect','特效或声音说明','例如，窗外反光沿玻璃掠过。')+field('fx','可预演的画面处理','<select id="pv-fx-kind">'+choice(U,{'':'原始画面',...window.JJStageFX.kinds},v.kind||'')+'</select>')+
      (v.kind?range(U,'strength','强度',v.strength??.65,0,1,.05,'data-pv-fx')+grid(['from','to'].map((key,i)=>field(key,i?'效果结束（镜内秒）':'效果开始（镜内秒）','<input type="number" data-pv-fx="'+key+'" min="0" max="'+d+'" step="any" value="'+n((v[key]??i)*d)+'">'))):'')+'</details>';
  }
  function timeline(){
    return '<section id="pv-storyboard" class="pv-timeline"><div class="pv-subhead"><div><h2>镜头编排</h2><span id="pv-runtime" class="kd-minor"></span></div>'+
      '<div class="si-book-tools">'+command('new-take','＋ 添加下一镜')+'</div></div><div id="pv-segment"></div>'+
      '<details class="kd-disclosure kd-film"><summary>调整总时长或录入简易时间表</summary><label class="pv-total">按比例调整全片到 <input id="pv-total" type="number" min=".0416666" max="'+T.maxSeconds+'" step="any" aria-label="全片时长（秒）"> 秒</label>'+
      '<label class="pv-field"><span>按时间逐行排镜</span><textarea id="pv-score-input" rows="3" maxlength="8000" placeholder="0–4秒｜站台｜孩子等车&#10;4–10秒｜同一站台｜列车驶近&#10;10–15秒｜站台内侧｜孩子回头"></textarea></label>'+
      '<label class="pv-toggle"><input type="checkbox" id="pv-score-sets" checked>按场景名称摆出布景</label>'+command('apply-score','载入分镜')+'<p id="pv-score-status" role="status"></p></details></section>';
  }
  const objectLabels={shots:'相机',lights:'灯光',actors:'人物',props:'道具'};
  function inspector(U,scene,ctx){
    const {kind,selected}=ctx,obj=scene[kind].find(item=>item.id===selected),span=T.shotAt(scene,ctx.time);
    const picker=window.JJProductionUI.picker(U,scene,selected,ctx);
    if(!obj)return picker;
    const o={...S.viewObject(scene,kind,obj,ctx.time,ctx.local)},entity=kind==='actors'||kind==='props',names=S.targets(scene);
    const open=k=>ctx.folds?.has(k)?' open':'';
    const fold=(k,title,content)=>'<details class="kd-disclosure" data-object-fold="'+k+'"'+open(k)+'><summary>'+title+'</summary>'+content+'</details>';
    const motion=window.JJMotion?.track(span.shot,kind,obj.id)||[];
    if(motion.length&&(!entity||ctx.local)){
      const M=window.JJMotion,start=M.pose(scene,kind,obj.id,entity?M.timeAt(scene,span.shot,0):ctx.time);
      const end=entity?M.pose(scene,kind,obj.id,M.timeAt(scene,span.shot,1)):null;
      for(const key of ['x','y','z','yaw','roll','fov']){
        if(!motion.some(k=>Number.isFinite(k[key]))||!Number.isFinite(start?.[key]))continue;
        o[key]=Math.round(start[key]*1000)/1000;
        if(end&&['x','z','yaw'].includes(key))o['end'+key[0].toUpperCase()+key.slice(1)]=Math.round(end[key]*1000)/1000;
      }
    }
    const xy=[['x','左右 X'],['z','前后 Z']],xyz=[['x','左右 X'],['y','高度 Y'],['z','前后 Z']];
    let basic='',more='';
    if(kind==='shots'){
      const quick=['locked','push','pull','follow','orbitL','truckR'],moves=P.labels.moves;
      const moveMenu=field('move','运镜','<select data-pv-field="move">'+quick.map(k=>choice(U,{[k]:moves[k]},o.move)).join('')+'<optgroup label="更多运镜">'+choice(U,Object.fromEntries(Object.entries(moves).filter(([k])=>!quick.includes(k))),o.move)+'</optgroup></select>');
      const focusActive=o.focusMode==='target'&&(o.focusTarget||o.target)===o.target&&!o.focusEndTarget&&!Number.isFinite(o.focusEndDistance)&&!o.focusPoint;
      basic=select(U,'target','取景主体',{'':'固定在舞台一点',...names},o.target)+
        field('station','机位','<select data-camera-station aria-label="应用机位"><option value="">选择机位…</option>'+choice(U,{eyes:'平视主体',side:'侧面中景',high:'高位俯拍',low:'低位仰拍',two:'双人同框',reverse:'过肩反打'},'')+'</select>')+
        grid([window.JJOptics.lensMenu(U,scene,obj,ctx.time),field('scale','景别','<select id="pv-framing"><option value="">当前构图</option>'+choice(U,P.labels.scale,'')+'</select>')])+
        moveMenu+command('subject-focus','跟焦主体','aria-pressed="'+focusActive+'" title="跟随取景主体对焦，再点恢复全景深"');
      const travel=/^(locked|follow)$/.test(o.move)?'':number(U,'travel',/^(pan|orbit|tilt|zoom)/.test(o.move)?'转动幅度（°）':'移动距离（米）',o,0,/^(pan|orbit|tilt|zoom)/.test(o.move)?175:8,.1);
      more=section('镜头与景深',window.JJOptics.cameraForm(U,scene,obj,ctx.time,names))+travel+
        section('机位与取景中心（米）',coords(U,o,xyz)+coords(U,o,[['aimX','目标 X'],['aimY','目标高度'],['aimZ','目标 Z']]))+
        grid([number(U,'fov','基础垂直视角（°）',o,1,160,.1),number(U,'roll','荷兰角（°）',o,-65,65,1)])+
        (o.target?grid([number(U,'aimOffsetX','中心左右偏移',{aimOffsetX:o.aimOffsetX||0},-6,6),number(U,'aimOffsetZ','中心前后偏移',{aimOffsetZ:o.aimOffsetZ||0},-6,6)]):'')+
        '<details class="pv-ref"><summary>查看移焦示意</summary><img loading="lazy" alt="孩子和车窗之间移焦的清晰度变化" src="'+U.esc(U.asset('assets/stage2-focus.webp'))+'"></details>';
    }else if(kind==='lights'){
      basic=(span.shot.lighting?'<p class="pv-hint">这盏灯的调整作用于当前镜头。</p>':'')+grid([number(U,'power','亮度',o,0,3,.05),field('color','光色','<input data-pv-field="color" type="color" value="'+U.esc(o.color)+'">')]);
      more=select(U,'kind','灯型',P.labels.lights,o.kind)+window.JJOptics.emitterForm(U,o)+section('灯位（米）',coords(U,o,xyz))+
        (o.kind==='point'?'':section('光束方向',field('target','光束照向谁','<select id="pv-light-actor">'+choice(U,{'':'固定在舞台一点',...names},o.aimTarget||'')+'</select>')+
          coords(U,o,[['aimX','目标 X'],['aimY','目标高度'],['aimZ','目标 Z']])+(['sun','area'].includes(o.kind)?'':range(U,'angle','光束张角（°）',o.angle??60,12,128,1)+range(U,'softness','羽化',o.softness??.5,0,1,.05))))+
        range(U,'ambient','环境光',scene.ambient??.3,0,1,.05,'data-light-global')+command('solo',ctx.solo===o.id?'看全场灯光':'单独看这盏灯')+
        section('布光预设',['portrait','dusk','window'].map((k,i)=>command('lightset',['侧前柔光','黄昏逆光','单侧窗光'][i],'data-preset="'+k+'"')).join(''));
    }else{
      if(kind==='actors')basic=grid([select(U,'model','形象',S.models,o.model||'adult'),select(U,'pose','姿态',window.JJSets.isAnimal(o.model)?Object.fromEntries(Object.entries(P.labels.pose).filter(([id])=>!window.JJSets.poseStyles[id])):P.labels.pose,o.pose)]);
      else basic=field('role','剧情用途','<input data-pv-field="role" maxlength="160" placeholder="例如，方箱代表售票亭" value="'+U.esc(o.role||'')+'">');
      more=field('scope','基础走位的生效范围','<select id="pv-scope">'+choice(U,{local:'本镜',base:'整片'},ctx.local?'local':'base')+'</select>')+
        (ctx.local?'<label class="pv-toggle"><input type="checkbox" id="pv-visible" '+(o.visible!==false?'checked':'')+'>本镜出镜</label>':'')+
        section('起点（米）',coords(U,o,xy))+(kind==='actors'||ctx.local?section('落点（米）',coords(U,o,[['endX','左右 X'],['endZ','前后 Z']])):'')+
        grid([number(U,'yaw','起始朝向（°）',o,-180,180,1),...(ctx.local?[number(U,'endYaw','结束朝向（°）',o,-180,180,1)]:[])]);
      if(kind==='actors'&&!window.JJSets.isAnimal(o.model))basic+=command('performance','动作套装','data-performance-open');
      if(U.showObjectColors)basic+=field('color','对象颜色','<input aria-label="对象颜色" data-pv-field="color" type="color" value="'+U.esc(/^#[a-f\d]{6}$/i.test(o.color)?o.color:'#e9e9e9')+'">');
      if(kind==='props'){
        basic='<div class="object-dimensions">'+grid([number(U,'w','宽 · 米',o,.05,40),number(U,'h','高 · 米',o,.05,40),number(U,'d','深 · 米',o,.05,40)])+'</div>'+basic;
        more+=select(U,'kind','几何形体',P.labels.props,o.kind);
      }
      if(kind==='actors')more+=section('骨架姿态','<label class="pv-toggle"><input type="checkbox" id="pv-bones" '+(ctx.bones?'checked':'')+'>取景里显示关节</label>'+
        (ctx.local?'<label class="pv-field"><span>编辑哪一端</span><select id="pv-rig-end">'+choice(U,{start:'起势',end:'收势'},ctx.rigEnd?'end':'start')+'</select></label>':'')+
        Object.entries(S.joints).map(([k,[name,lo,hi]])=>range(U,k,name+'（°）',Math.round((ctx.local&&ctx.rigEnd?o.endRig:o.rig)?.[k]||0),lo,hi,1,'data-rig')).join('')+
        command('rig-reset','关节归零')+'<details class="pv-ref"><summary>查看关节示意</summary><img loading="lazy" src="'+U.esc(U.asset('assets/stage2-joints.webp'))+'" alt="儿童和犬的关节示意"></details>');
      if(span.shot.block?.[kind==='actors'?'cast':'props']?.[o.id])more+=command('reset-block','清除本镜基础走位');
    }
    const n=scene.shots.indexOf(obj),manage=kind==='shots'?'<div class="pv-actions">'+command('earlier','镜头提前',n<=0?'disabled':'')+command('later','镜头延后',n===scene.shots.length-1?'disabled':'')+'</div>':'';
    const remove='<div class="pv-remove">'+command('remove',kind==='lights'&&span.shot.lighting?'从本镜移除灯具':'移除'+objectLabels[kind],kind==='shots'&&scene.shots.length===1?'disabled':'')+'</div>';
    
    const subjectLock='<button type="button" class="pv-inline pd-current-lock" data-lock-id="'+U.esc(obj.id)+'">锁定</button><button type="button" class="pv-inline" data-hide-id="'+U.esc(obj.id)+'" aria-pressed="'+!!obj.stageHidden+'" title="'+(kind==='shots'?'隐藏或显示机位标记，保留剪辑':'在整个场景中隐藏或显示')+'">'+(obj.stageHidden?'显示':'隐藏')+'</button>';
    return picker+'<div class="object-state">'+subjectLock+'</div><div class="kd-motion-cta"><button type="button" class="pv-button" data-stage-set-key title="在播放头为此对象设关键帧">设关键帧</button><button type="button" class="pv-button" data-stage-auto-key aria-pressed="false">自动K帧</button><button type="button" class="pv-button" data-motion-open="record"><i aria-hidden="true"></i>录移动</button></div>'+
      (motion.length?'<p class="kd-key-count">第 '+(span.index+1)+' 镜已设置 '+motion.length+' 个关键帧</p>':'')+
      '<div class="kd-basic">'+basic+'</div>'+
      fold('detail',kind==='shots'?'高级镜头设置':kind==='lights'?'灯位与光束':kind==='actors'?'走位与关节':'形体与走位',(kind==='shots'?'':text(U,'name','对象名',o))+more+manage+remove);
  }
  function page(U){return '<div class="pv-desk" id="pv-desk">'+
    window.JJProductionUI.setup(U)+
    '<div class="pv-layout kd-layout"><article class="pv-monitors"><div class="pv-monitor"><div class="pv-slate"><span class="pv-record"></span><strong id="pv-title"></strong><span id="pv-format"></span></div><div class="pv-screen"><canvas id="pv-camera" tabindex="0" width="960" height="540" aria-label="当前摄影机的白模取景"></canvas><p id="pv-render-error" hidden role="status"></p></div>'+
    '<div class="pv-transport"><button type="button" data-pv="play" aria-label="播放预演">▶</button><input id="pv-time" type="range" min="0" step="0.0416667" aria-label="预演时间"><output id="pv-clock"></output></div></div>'+
    window.JJStageMonitor.markup()+'<div class="pv-camera-tools">'+command('frame-back','−1 帧')+command('frame-next','＋1 帧')+command('aim-pick','在取景里点选起幅中心','aria-pressed="false"')+
      '<label><input type="checkbox" id="pv-onair" checked> 播放中实时调节</label><small id="pv-viewport-note" role="status"></small></div><div class="kd-cut-head"><b>镜头</b><label class="si-jump" id="pv-jump-wrap" hidden>跳到 <select id="pv-jump-shot" aria-label="跳到分镜"></select></label></div><div id="pv-cuts" class="pv-cuts" aria-label="镜头时间线"></div>'+
    '<section class="pv-plan"><div><h3>舞台布置</h3><button type="button" class="pv-inline kd-jump" data-pv-jump="pv-objects">选对象</button></div>'+window.JJRehearsalSpace.viewbar()+window.JJStagePlacement.controls()+(window.JJMotionEditor?.markup()||'')+window.JJStageCanvas.toolbar()+'<div id="pv-dock-stage"></div><canvas id="pv-plan" tabindex="0"  width="850" height="370" aria-label="可拖拽的摄影棚俯视图"></canvas><div class="pv-palette">'+Object.entries({actors:'人物',props:'方箱',lights:'主光',shots:'摄影机'}).map(([k,n])=>'<button type="button" class="pv-button" draggable="true" data-pv="place" data-key="'+k+'" title="拖到布置图或点按添加">＋ '+n+'</button>').join('')+'</div>'+window.JJRehearsalSpace.markup()+'</section></article>'+
    '<aside class="pv-inspect" id="pv-objects"><div class="pv-subhead"><h2>对象调度</h2><button type="button" data-pv="undo" id="pv-undo" class="pv-inline">撤销</button></div><div id="pv-inspector"></div><div id="pv-dock-aside"></div></aside>'+timeline()+'<details class="pv-guide kd-checks"><summary>检查取景和连续性</summary><div id="pv-checks"></div></details>'+
    '</div><section class="pv-deliver"><label class="op-format"><span>画幅</span><select id="pv-aspect">'+window.JJOptics.aspects()+'</select><output></output></label><label>导出范围 <select id="export-range"><option value="film">整片</option><option value="shot">时间线当前镜头</option><option value="segment">当前项目片段</option></select></label><button type="button" data-pv="export" id="pv-export" class="btn primary">导出 MP4</button><button type="button" data-pv="cancel" id="pv-cancel" hidden class="pv-button">取消</button><output id="pv-export-status" role="status"></output><button type="button" id="pv-save" class="btn" hidden>另存 MP4</button></section></div>';}
  window.JJPrevisControls={groupNames,choice,command,inspector,segmentPanel,timeline,page};
})();
