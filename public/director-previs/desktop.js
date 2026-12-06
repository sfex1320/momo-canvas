/* A single working stage. Inspector pages contain controls only; every view uses the same scene and playhead. */
(() => {
  const panels={objects:'图层',sets:'布景',motion:'动画',story:'分镜',output:'导出'};
  const icon=name=>'<svg class="desk-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><use href="stage-icons.svg#'+name+'"></use></svg>';
  function page(U) {
    const fragments=document.createElement('div');
    fragments.innerHTML=JJPrevisControls.page(U);
    const root=document.createElement('main');
    root.id='pv-desk';root.className='stage-desktop';root.dataset.view='room';
    root.innerHTML=`<header class="desk-head"><div class="desk-title">${icon("FilmFrame")}<strong id="pv-title"></strong><small id="pv-format"></small></div>
      <div class="desk-views" role="group" aria-label="视口"><button data-stage-view="room">立体视图</button><button data-stage-view="plan"><svg class="desk-grid-icon" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.5" y="1.5" width="13" height="13" rx="1.6"/><path d="M6 2v12m4-12v12M2 6h12M2 10h12"/></svg>顶视布景</button><button data-stage-view="camera">机位取景</button></div>
      <div class="desk-utilities"><button type="button" data-frame-guides aria-pressed="false" title="外框为动作安全区（90%），内框为标题安全区（80%），亮边标出字幕位置">辅助线</button><button type="button" data-plan-monitor aria-pressed="false" title="在舞台旁显示机位画面">实时取景</button><button data-pv="undo" id="pv-undo" title="撤销场景修改" aria-label="撤销">${icon("Undo")}<span>撤销</span></button><button data-desk-panel="output" aria-label="导出">${icon("Download")}<span>导出</span></button></div></header>
      <div class="desk-body"><nav class="desk-rail" aria-label="舞台工具"><button data-library-add title="添加演员、道具、机位或灯光">${icon("Plus")}添加</button>
      <button data-desk-panel="objects">${icon("Layers")}图层</button><button type="button" data-object-panel aria-pressed="false" title="对象属性（I）"><svg class="desk-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z M4 7.5l8 4.5 8-4.5 M12 12v9"/></svg>对象</button><button data-desk-panel="sets">${icon("Image")}布景</button><button data-desk-panel="motion">${icon("Move")}动画</button><button data-desk-panel="story">${icon("Clapper")}分镜</button></nav>
      <section class="pv-plan desk-stage" aria-label="三维视口"><div class="desk-planbar" role="group" aria-label="顶视布景工具" hidden>
        <select data-plan-object aria-label="定位场景对象"></select>
        <button type="button" data-sc-tool="move" aria-pressed="true">移动</button><button type="button" data-sc-tool="pan" aria-pressed="false">平移视图</button>
        <button type="button" data-sc-view="fit">看全场</button><details class="desk-plan-more"><summary>更多工具</summary></details>
      </div><div class="desk-film"><span role="separator" tabindex="0" aria-label="调整机位预览大小" aria-orientation="vertical" class="desk-monitor-resize" data-edge="left"></span><span role="separator" tabindex="0" aria-label="调整机位预览高度" class="desk-monitor-resize" data-edge="top"></span></div><aside class="desk-object-window" aria-label="对象属性" hidden><header><span data-object-handle tabindex="0" aria-label="移动对象属性窗口，可使用方向键"><strong data-object-name>对象属性</strong><small data-object-kind></small></span><button type="button" aria-label="关闭对象属性" data-object-close>${icon("Close")}</button></header><div class="desk-pages" id="pv-objects">${MomoStageLayers.propertiesMarkup()}<div id="pv-inspector"></div><div id="native-fields"></div></div></aside><div data-stage-hotkeys aria-label="当前操作快捷键"><span data-stage-hint></span> ${JJStagePlacement.buttons(true)}</div></section>
      <aside class="desk-drawer" hidden><header><strong></strong><button aria-label="收起面板" data-desk-close>${icon("Close")}</button></header>
      <div class="desk-pages"><section data-desk-page="objects">${MomoStageLayers.markup()}</section><section data-desk-page="sets"></section><section data-desk-page="motion"><button type="button" class="pv-button stage-performance-entry" data-performance-open>动作套装</button></section><section data-desk-page="story"></section><section data-desk-page="output"></section></div></aside></div>
      <footer class="desk-time"><div class="desk-transport"></div><div class="desk-strip"><label class="si-jump" id="pv-jump-wrap" hidden><select id="pv-jump-shot" aria-label="跳到分镜"></select></label><div id="pv-cuts" aria-label="镜头时间线"></div></div></footer>`;
    function move(sel,destination){const node=fragments.querySelector(sel);if(node)root.querySelector(destination).append(node);}
    move('#pd-room','.desk-stage');move('#pv-plan','.desk-stage');move('.pv-screen','.desk-film');
    const scope=document.createElement('select');scope.dataset.stageScope='';scope.setAttribute('aria-label','对象调整范围');
    scope.innerHTML='<option value="base">整片共用</option><option value="local">仅本镜</option>';
    root.querySelector('.pd-roomtools').append(scope);
    move('.pd-precision' ,'#pv-objects');move('.sc-tools','.desk-plan-more');
    const tools=root.querySelector('.pd-roomtools [role=group]');tools.setAttribute('aria-label','三维变换');
    for(const [mode,title] of [['rotate','旋转'],['scale','缩放物体']]){
      const b=document.createElement('button');b.type='button';b.dataset.roomMode=mode;b.textContent=title;
      tools.insertBefore(b,tools.querySelector('[data-room-mode=aim]'));
    }
    move('.pd-setup','[data-desk-page=sets]');
    MomoSceneDescription.controls(root.querySelector('#pv-build'));
    move('.mo-editor','[data-desk-page=motion]');move('#pv-storyboard','[data-desk-page=story]');
    move('.kd-checks','[data-desk-page=story]');move('.pv-deliver','[data-desk-page=output]');move('.pv-transport','.desk-transport');
    const shotTools=document.createElement('details');
    shotTools.className='kd-disclosure desk-shot-tools';shotTools.innerHTML='<summary>机位取景工具</summary>';
    root.querySelector('[data-desk-page=story]').append(shotTools);
    move('.pv-camera-tools','.desk-shot-tools');
    const transport=root.querySelector('.pv-transport');
    for(const action of ['frame-back','frame-next']){
      const button=shotTools.querySelector('[data-pv="'+action+'"]');
      transport.append(button);
    }
    const bounds=root.querySelector('.pd-fine fieldset');
    const roomBounds=document.createElement('details');roomBounds.className='kd-disclosure';
    roomBounds.innerHTML='<summary>排练区范围</summary>';roomBounds.append(bounds);
    root.querySelector('[data-desk-page=sets]').append(roomBounds);
    const frameControls=document.createElement('div');frameControls.className='desk-frame-options';
    frameControls.innerHTML='<label>输出短边<select data-frame-size><option value="720">720 px</option><option value="1080">1080 px</option></select></label><small data-aspect-use hidden></small><label title="在初剪交付中编辑字幕文字、大小和位置">对白字幕<select data-frame-captions><option value="preview">仅预览</option><option value="burn">预览并写入 MP4</option><option value="off">关闭</option></select></label><small data-caption-note hidden></small>';
    root.querySelector('.op-format').after(frameControls);
    const importModel=document.createElement('label');importModel.className='native-import';importModel.textContent='导入本地三维模型';
    const file=document.createElement('input');file.type='file';file.accept='.glb,.gltf';file.dataset.nativeFile='';file.setAttribute('aria-label','导入 GLB 或 glTF');importModel.append(file);
    root.querySelector('[data-desk-page=sets]').append(importModel);
    const restore=document.createElement('button');restore.type='button';restore.dataset.restoreScript='';
    restore.textContent='从台本重新布景';restore.title='可撤销到当前布景';root.querySelector('[data-desk-page=sets]').append(restore);
    const still=document.createElement('fieldset');still.className='desk-still';
    still.innerHTML='<legend>当前机位图片</legend><label>画面<select data-still-pass><option value="image">站位图</option><option value="depth">深度图</option><option value="labels">实体分区图</option></select></label><label>格式<select data-still-format><option value="png">PNG</option><option value="jpeg">JPG</option></select></label><label>发送至<select data-still-destination><option value="file">保存为文件</option><option value="assets">项目资产库</option><option value="canvas">画布</option><option value="shot">关联片段</option></select></label><button type="button" data-still-export>导出图片</button><button type="button" data-still-generate title="把当前机位的站位图连到画布上的生图节点">用姿势生图</button>';
    root.querySelector('[data-desk-page=output]').append(still);
    return root.outerHTML;
  }
  function mount(root,api){
    let panel='',view='room';const $=sel=>root.querySelector(sel);
    const show=(name)=>{
      if(panel==='sets'&&name!=='sets')api.description.cancel();
      panel=name;const drawer=$('.desk-drawer');drawer.hidden=!name;
      drawer.querySelector('header strong').textContent=panels[name]||'';
      root.querySelectorAll('[data-desk-page]').forEach(s=>{s.hidden=s.dataset.deskPage!==name;});
      root.querySelectorAll('[data-desk-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.deskPanel===name)));
    };
    const popup=$('.desk-object-window'),handle=$('[data-object-handle]'),objectButton=$('[data-object-panel]');
    let position=null,drag=null;
    function movePopup(left,top){
      const area=popup.parentElement;
      position={x:Math.max(0,Math.min(left,area.clientWidth-popup.offsetWidth)),y:Math.max(0,Math.min(top,area.clientHeight-popup.offsetHeight))};
      popup.style.inset=position.y+'px auto auto '+position.x+'px';
    }
    function openObject(open=true){
      popup.hidden=!open;objectButton.setAttribute('aria-pressed',String(open));
      if(open&&position)movePopup(position.x,position.y);
    }
    function toggleObject(){openObject(popup.hidden);api.draw();}
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      drag={id:e.pointerId,x:e.clientX-popup.offsetLeft,y:e.clientY-popup.offsetTop};
      handle.setPointerCapture(e.pointerId);e.preventDefault();
    },{signal:api.signal});
    handle.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)movePopup(e.clientX-drag.x,e.clientY-drag.y);},{signal:api.signal});
    handle.addEventListener('lostpointercapture',()=>{drag=null;},{signal:api.signal});
    handle.addEventListener('keydown',e=>{
      const delta={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[e.key];
      if(delta){e.preventDefault();e.stopPropagation();movePopup(popup.offsetLeft+delta[0],popup.offsetTop+delta[1]);}
    },{signal:api.signal});
    objectButton.addEventListener('click',toggleObject,{signal:api.signal});
    $('[data-object-close]').addEventListener('click',()=>{openObject(false);objectButton.focus();},{signal:api.signal});
    const shortcuts={
      i:'[data-object-panel]',l:'[data-desk-panel=objects]',a:'[data-library-add]',
      '1':'[data-stage-view=room]','2':'[data-stage-view=plan]','3':'[data-stage-view=camera]',
      m:'[data-plan-monitor]',f:'[data-room-focus]', 'shift+r':'[data-mo=record]',
      'shift+o':'[data-mo=optimize]', 'shift+k':'[data-mo=add]', 'shift+e':'[data-desk-panel=output]'
    };
    for(const [key,selector] of Object.entries(shortcuts)){
      const button=$(selector);
      if(button){button.title=(button.title||button.textContent.trim()).replace(/（I）$/,'')+'（'+key.toUpperCase()+'）';}
    }
    document.addEventListener('keydown',e=>{
      if(e.repeat||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||api.get().locked||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,select,[contenteditable="true"],[role=dialog]'))return;
      const key=(e.shiftKey?'shift+':'')+e.key.toLowerCase(),selector=shortcuts[key];if(!selector)return;
      if(['shift+o','shift+k'].includes(key)&&!api.motion.active()){
        show('motion');viewport('plan');api.motion.open();api.draw();
      }
      const button=$(selector);
      if(button&&!button.disabled&&(button.getClientRects().length||key==='shift+r')){
        e.preventDefault();button.click();
      }
    },{signal:api.signal});
    const layers=MomoStageLayers.mount(root,{...api,open:openObject});
    const preview=root.querySelector('[data-plan-monitor]');
    let preferredMonitor=null;
    function syncMonitor(){
      const enabled=preferredMonitor??root.querySelector('.desk-stage').clientWidth>=680;
      const ratio=Number($('.pv-screen').style.getPropertyValue('--pv-gate-ratio'))||16/9;
      $('.desk-film').style.setProperty('--monitor-ratio',String(ratio));
      const value=enabled&&view!=='camera'?'on':'off';preview.hidden=view==='camera';
      const changed=root.dataset.planMonitor!==value;
      root.dataset.planMonitor=value;
      preview.setAttribute('aria-pressed',String(enabled));
      return changed;
    }
    const viewport=next=>{
      view=next;root.dataset.view=next;root.querySelector('.desk-planbar').hidden=next!=='plan';syncMonitor();
      if(next!=='plan')api.motion.close();
      api.room.active(next==='room');api.resizeGate?.();api.draw();
      root.querySelectorAll('[data-stage-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.stageView===next)));
    };
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.dataset.stageView)viewport(b.dataset.stageView);
      if(b===preview){preferredMonitor=root.dataset.planMonitor!=='on';syncMonitor();api.draw();}
      if(b.hasAttribute('data-desk-close'))show('');
      if(b.dataset.deskPanel){const next=b.dataset.deskPanel;show(next===panel?'':next);layers.sync();}
      if(b.matches('[data-motion-open],[data-mo=open],[data-mo=record]')){
        if(!b.matches('[data-mo=open]')||api.motion.active()){show('motion');viewport('plan');}
      }
    },{signal:api.signal});
    const film=$('.desk-film'),stage=$('.desk-stage');let resizeStart=null,idealWidth=null;
    function applyWidth(width){
      const box=stage.getBoundingClientRect();
      const ratio=Number($('.pv-screen').style.getPropertyValue('--pv-gate-ratio'))||16/9;
      const max=Math.max(94,Math.min(box.width*.76,(box.height-90)*ratio));
      const px=Math.min(max,Math.max(Math.min(140,max),width));
      film.style.setProperty('--monitor-width',px+'px');
      for(const handle of film.querySelectorAll('[role=separator]')){
        handle.setAttribute('aria-valuemin',Math.round(Math.min(140,max)));handle.setAttribute('aria-valuemax',Math.round(max));handle.setAttribute('aria-valuenow',Math.round(px));
      }
    }
    for(const edge of film.querySelectorAll('[data-edge]')){
      edge.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();edge.setPointerCapture(e.pointerId);
        resizeStart={id:e.pointerId,x:e.clientX,y:e.clientY,width:film.clientWidth,ratio:film.clientWidth/Math.max(1,film.clientHeight)};},{signal:api.signal});
      edge.addEventListener('pointermove',e=>{
        if(resizeStart?.id!==e.pointerId)return;
        idealWidth=resizeStart.width+(edge.dataset.edge==='left'?resizeStart.x-e.clientX:(resizeStart.y-e.clientY)*resizeStart.ratio);
        applyWidth(idealWidth);
      },{signal:api.signal});
      edge.addEventListener('lostpointercapture',()=>{resizeStart=null;},{signal:api.signal});
      edge.addEventListener('keydown',e=>{
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();
        idealWidth=film.clientWidth+(['ArrowLeft','ArrowUp'].includes(e.key)?16:-16);applyWidth(idealWidth);
      },{signal:api.signal});
    }
    const resize=new ResizeObserver(()=>{
      if(position&&!popup.hidden)movePopup(position.x,position.y);
      syncMonitor();if(idealWidth!==null)applyWidth(idealWidth);api.resizeGate?.();api.draw();
    });resize.observe(stage);resize.observe(film);
    api.signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
    show(root.clientWidth>=1000?'objects':'');viewport('room');
    return {panel:show,view:()=>view,sync:layers.sync};
  }
  window.MomoStageDesktop={page,mount};
})();
