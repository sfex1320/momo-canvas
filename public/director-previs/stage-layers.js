/* Scene outliner: one selection shared by the stage, inspector and timeline. */
(function(scope){
  'use strict';
  const groups={actors:'人物与动物',props:'场景与道具',shots:'摄影机',lights:'灯光'};
  const mounts=new WeakMap();
  const fixed=n=>Number(n||0).toFixed(2);
  function dimension(kind,o){
    const actual=scope.MomoNativeModels?.dimensions?.(o.id);
    if(actual?.length===3&&actual.every(Number.isFinite))return actual.map(fixed).join(' × ');
    const sizes=o.stageScale||[1,1,1],native=o.nativeEntity?.scale3||[1,1,1];
    if(kind==='props'||kind==='actors'){
      const h=o.height||1.7;
      const base=kind==='props'?[o.w,o.d,o.h]:[h*.27,h*.18,h];
      return base.map((v,i)=>fixed(v*sizes[[0,2,1][i]]*native[[0,2,1][i]])).join(' × ');
    }
    return kind==='shots'?'机位点':(o.kind==='area'||o.kind==='tube')?'发光面 '+fixed(o.emitterWidth||o.width||1)+' × '+fixed(o.emitterHeight||o.height||1):'光源点';
  }
  function displayName(kind,o,index){
    if(o.name&&(!o.nativeEntity?.preset||o.name!==o.nativeEntity.preset))return o.name;
    return (kind==='actors'?'演员':kind==='props'?'道具':kind==='shots'?'机位':'灯光')+' '+(index+1);
  }
  function markup(){
    return '<div class="stage-layers"><header><strong>场景库</strong><button type="button" data-scene-add title="新建独立场景，拖到时间轴后播放">＋ 新建场景</button></header><div class="stage-layer-list" data-layer-list role="group" aria-label="场景图层"></div></div>';
  }
  function propertiesMarkup(){
    return '<div class="layer-transform"><div class="layer-axes">'+['x','y','z'].map((axis,i)=>'<label><span>'+['左右 X','高度 Y','前后 Z'][i]+'</span><input type="number" min="-40" max="40" step="0.01" data-layer-position="'+axis+'" aria-label="'+['位置 X','高度 Y','位置 Z'][i]+'"></label>').join('')+'</div></div>'+
      '<div data-pair-properties hidden></div><p data-object-empty hidden></p><div data-material-properties></div>';
  }
  function mount(root,api){
    const $=s=>root.querySelector(s),list=$('[data-layer-list]'),rows=new Map();
    let primary='',extra='',third='',structure='',scopeKey='',wasOpen=false,cachedEntries=[],lastRoot=null,lastRevision=-1,lastShot='';
    function pickExtra(id){
      const g=api.get();
      if(g.locked||!id||!g.selected||!scope.JJPrevis.selectObject(g.scene,id))return;
      if(id===g.selected){extra='';third='';}
      else if(id===extra){extra=third;third='';}
      else if(id===third)third='';
      else if(!extra)extra=id;
      else third=id;
      primary=g.selected;
      api.open();api.draw();
    }
    function clearExtra(){if(extra){extra='';third='';api.draw();}}
    mounts.set(root,{pickExtra,clearExtra,inspect:()=>{api.open();api.draw();},extra:()=>extra});
    function rowsFor(g){return Object.keys(groups).flatMap(kind=>(g.scene[kind]||[]).map((obj,i)=>({obj,kind,name:displayName(kind,obj,i)})));}
    const foldState=new Map();
    const button=(text,label)=>{
      const el=document.createElement('button');el.type='button';el.textContent=text;
      if(label){el.title=label;el.setAttribute('aria-label',label);}
      return el;
    };
    function build(scenes,active){
      for(const el of list.querySelectorAll('[data-fold-key]'))foldState.set(el.dataset.foldKey,el.open);
      rows.clear();list.replaceChildren();
      for(const scene of scenes){
        const branch=document.createElement('details'),head=document.createElement('summary');
        branch.className='outliner-scene';branch.dataset.sceneId=scene.id;branch.dataset.foldKey=scene.id;
        branch.open=foldState.get(scene.id)??(scene.id===active);
        branch.dataset.current=String(scene.id===active);
        const label=button(scene.name,'编辑 '+scene.name);label.dataset.sceneEdit=scene.id;
        label.className='outliner-name';label.draggable=true;
        const rename=button('改名','重命名'+scene.name);rename.dataset.sceneRename='';rename.disabled=scene.locked;
        const visibility=button(scene.hidden?'显示':'隐藏',(scene.hidden?'显示':'隐藏')+scene.name);
        visibility.dataset.sceneFlag='hidden';visibility.setAttribute('aria-pressed',String(scene.hidden));
        const lock=button(scene.locked?'解锁':'锁定',(scene.locked?'解锁':'锁定')+scene.name);
        lock.dataset.sceneFlag='locked';lock.setAttribute('aria-pressed',String(scene.locked));
        head.append(label,rename,visibility,lock);branch.append(head);list.append(branch);
        for(const [kind,title] of Object.entries(groups)){
          const items=scene.entries.filter(row=>row.kind===kind);if(!items.length)continue;
          const section=document.createElement('details'),summary=document.createElement('summary');
          section.dataset.kind=kind;section.dataset.foldKey=scene.id+'/'+kind;
          section.open=foldState.get(section.dataset.foldKey)??true;
          summary.textContent=title+' · '+items.length;section.append(summary);
          for(const {obj,name} of items){
            const wrap=document.createElement('div'),pick=button(name),values=document.createElement('small');
            wrap.className='stage-layer-row';pick.draggable=true;pick.dataset.stageLayer=obj.id;pick.dataset.kind=kind;
            pick.append(values);values.hidden=true;wrap.append(pick);
            if(scene.id===active){
              rows.set(obj.id,{button:pick,values});
              const lock=button(obj.locked?'解锁':'锁定',(obj.locked?'解锁':'锁定')+' '+name);
              lock.dataset.lockId=obj.id;lock.className='layer-lock';lock.disabled=scene.locked;
              const hide=button(obj.stageHidden?'显示':'隐藏',(obj.stageHidden?'显示':'隐藏')+' '+name+(kind==='shots'?'的机位标记':''));
              hide.dataset.hideId=obj.id;hide.disabled=scene.locked||!!obj.locked;
              hide.setAttribute('aria-pressed',String(!!obj.stageHidden));
              wrap.append(lock,hide);
            }
            section.append(wrap);
          }
          branch.append(section);
        }
      }
    }
    function sync(){
      const g=api.get(),shot=scope.JJFilmTimeline.shotAt(g.scene,g.clock).shot;
      const sceneKey=scope.MomoStageTimeline.current(api.sceneRoot())?.id||'';
      const changed=primary!==g.selected||scopeKey!==sceneKey;
      if(changed){extra='';third='';primary=g.selected;scopeKey=sceneKey;}
      if(third&&!scope.JJPrevis.selectObject(g.scene,third))third='';
      if(extra&&!scope.JJPrevis.selectObject(g.scene,extra)){extra=third;third='';}
      const ids=[primary,extra,third].filter(Boolean);
      const paired=ids.length>1;
      if(changed)$('#pv-objects').scrollTop=0;
      if(root.hasAttribute('data-stage-pair')!==paired)root.toggleAttribute('data-stage-pair',paired);
      const currentRoot=api.sceneRoot();
      if(lastRoot!==currentRoot||lastRevision!==g.revision||lastShot!==shot.id){
        const scenes=scope.MomoStageTimeline.library(currentRoot).map(row=>({...row,entries:rowsFor({scene:row.id===sceneKey||!sceneKey?g.scene:row.draft})}));
        const active=sceneKey||scenes[0].id;
        cachedEntries=scenes.find(row=>row.id===active).entries;
        const signature=JSON.stringify([active,...scenes.map(row=>[row.id,row.name,row.locked,row.hidden,row.entries.map(({kind,obj,name})=>[kind,obj.id,name,!!obj.locked,!!obj.stageHidden])])]);
        if(structure!==signature){build(scenes,active);structure=signature;}
        lastRoot=currentRoot;lastRevision=g.revision;lastShot=shot.id;
      }
      const entries=cachedEntries;
      const panelOpen=!list.closest('.desk-drawer').hidden&&!list.closest('[data-desk-page]').hidden;
      const objectOpen=!$('.desk-object-window').hidden;
      if(changed||(panelOpen&&!wasOpen)){
        for(const id of ids){const ancestor=rows.get(id)?.button.closest('details');if(ancestor){ancestor.open=true;const branch=ancestor.closest('.outliner-scene');if(branch&&changed)branch.open=true;}}
      }
      wasOpen=panelOpen;
      if(panelOpen||objectOpen){
        const R=scope.JJPrevisRender;
        const lamps=R.lights(g.scene,g.clock);
        for(const {kind,obj,name} of entries){
          const row=rows.get(obj.id),selected=ids.includes(obj.id);row.button.setAttribute('aria-pressed',String(selected));
          row.button.setAttribute('aria-expanded',String(selected));row.values.hidden=!selected;
          if(!selected)continue;
          const o=kind==='actors'?R.actorAt(g.scene,obj,g.clock):kind==='props'?R.propAt(g.scene,obj,g.clock):kind==='lights'?(lamps.find(l=>l.id===obj.id)||obj):R.cameraAt(g.scene,obj.id===shot.id?g.clock:scope.JJFilmTimeline.bounds(g.scene,obj).start);
          if(!o)continue;
          const pos=[o.x,o.y,o.z].map(fixed).join(' / '),size=dimension(kind,{...o,id:obj.id});
          const line='位置 '+pos+'　·　'+size;
          if(row.values.textContent!==line){row.values.textContent=line;row.button.title=name+' · XYZ '+pos+' m · 长×宽×高 '+size+' m';}
          if(obj.id===primary){
            const title=$('[data-object-name]'),type=$('[data-object-kind]');
            const heading=paired?'配对动作':name,category=paired?ids.length+' 个对象':({actors:'人物与动物',props:'道具',shots:'摄影机',lights:'灯光'})[kind];
            if(title.textContent!==heading)title.textContent=heading;
            if(type.textContent!==category)type.textContent=category;
            for(const el of root.querySelectorAll('[data-layer-position]')){
              if(document.activeElement!==el)el.value=fixed(o[el.dataset.layerPosition]);
              el.disabled=!!obj.locked||g.locked||ids.length>1;
            }
          }
        }
      }

      scope.MomoStageAssignments?.sync(root,g.scene,shot,ids);
      const empty=$('[data-object-empty]'),notice=!primary?'请选择一个可调整的对象。':paired&&$('[data-pair-properties]').hidden?'所选对象没有匹配的互动。':'';
      empty.hidden=!notice;if(empty.textContent!==notice)empty.textContent=notice;
      if(!primary){$('[data-object-name]').textContent='对象属性';$('[data-object-kind]').textContent='';}
      const view=root.dataset.view,model=g.kind==='actors'||g.kind==='props',busy=g.locked;
      const base=busy?(g.sceneLocked?'场景已锁定':'正在导出'):ids.length>1?'Ctrl / ⌘ 点选　调整组合':view==='plan'?'拖动　布景　·　滚轮　缩放':view==='camera'?'点选　取景对象':model?'W 移动　E 旋转　R 缩放':'W 移动　·　点选目标瞄准';
      const axis=$('#pd-axis').value,recording=root.querySelector('.mo-editor')?.dataset.moState;
      const hint=recording==='recording'||recording==='armed'?'沿视图平面录制　·　Esc 取消':
        ids.length===1&&!busy?(model?'　·　End 落地':'')+'　·　PgUp / PgDn 升降　·　Del 删除':'';
      const hud=base+(axis!=='free'&&view!=='camera'&&!busy&&recording!=='recording'&&recording!=='armed'?'　·　'+axis.toUpperCase()+' 锁定（F5 自由）':'')+hint;
      const note=$('[data-stage-hint]');if(note.textContent!==hud)note.textContent=hud;
    }
    root.addEventListener('click',e=>{
      const node=e.target.closest('button');if(!node)return;
      if(node.hasAttribute('data-scene-add')){api.sceneAction('add');return;}
      const branch=node.closest('.outliner-scene');if(!branch)return;
      const id=branch.dataset.sceneId;
      if(node.hasAttribute('data-scene-rename')){
        e.preventDefault();if(branch.querySelector('input'))return;
        const label=branch.querySelector('[data-scene-edit]'),input=document.createElement('input');
        input.value=label.textContent;input.maxLength=80;input.setAttribute('aria-label','场景名称');
        label.hidden=true;label.after(input);input.focus();input.select();
        let ended=false;
        const finish=save=>{if(ended)return;ended=true;input.remove();label.hidden=false;if(save)api.sceneAction('rename',id,input.value);};
        input.onclick=event=>{event.preventDefault();event.stopPropagation();};
        input.onkeydown=event=>{if(event.isComposing)return;if(['Enter','Escape'].includes(event.key)){event.preventDefault();finish(event.key==='Enter');}};
        input.onblur=()=>finish(true);return;
      }
      if(node.dataset.sceneFlag){e.preventDefault();api.sceneAction(node.dataset.sceneFlag,id);return;}
      if(node.hasAttribute('data-scene-edit')){e.preventDefault();api.sceneAction('edit',id);const el=[...list.children].find(b=>b.dataset.sceneId===id);if(el)el.open=true;return;}
      if(!node.dataset.stageLayer||api.get().encoding)return;
      const same=branch.dataset.current==='true';
      if(!same)api.sceneAction('edit',id);
      if(same&&(e.ctrlKey||e.metaKey||e.shiftKey))pickExtra(node.dataset.stageLayer);
      else{extra='';third='';api.open();api.select(node.dataset.kind,node.dataset.stageLayer);api.draw();}
    },{signal:api.signal});
    root.addEventListener('dragstart',e=>{
      const node=e.target.closest('[data-stage-layer],[data-scene-edit]');
      if(!node||!e.dataTransfer||api.get().encoding)return;
      const sceneId=node.closest('.outliner-scene').dataset.sceneId;
      const item=node.dataset.stageLayer?{kind:node.dataset.kind,id:node.dataset.stageLayer,sceneId}:{kind:'scene',id:sceneId};
      e.dataTransfer.setData('application/x-momo-stage-kind-'+item.kind,item.kind);e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-momo-stage-entity',JSON.stringify(item));
    },{signal:api.signal});
    function nudge(axis,delta){
      if(extra||api.get().locked)return;api.stop();const edit=api.beginMove();if(!edit)return;
      edit.nudge(axis,delta);edit.finish();
    }
    root.addEventListener('change',e=>{
      const el=e.target.closest('[data-layer-position]');if(!el||!el.validity.valid||!Number.isFinite(el.valueAsNumber)||extra||api.get().locked)return;
      api.stop();const edit=api.beginMove();if(!edit)return;
      const key=el.dataset.layerPosition;
      edit.nudge(key,el.valueAsNumber-edit.base[key]);edit.finish();
      const g=api.get(),pose=scope.JJMotion.pose(g.scene,g.kind,g.selected,g.clock);
      if(pose)el.value=fixed(pose[key]);
    },{signal:api.signal});
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.target?.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"],.desk-time')||root.querySelector('.pd-library')||api.get().locked)return;
      const key=e.key.toLowerCase();
      if(key==='delete'&&!extra&&api.get().selected){
        if(!e.repeat){api.remove();}e.preventDefault();
      }else if(!extra&&['pageup','pagedown'].includes(key)){
        nudge('y',(key==='pageup'?1:-1)*(e.shiftKey?.01:.1));e.preventDefault();
      }else if(!extra&&root.dataset.view==='room'){
        const mode=({w:'move',e:'rotate',r:'scale'})[key],b=mode&&root.querySelector('[data-room-mode="'+mode+'"]');
        if(b&&!b.disabled){b.click();e.preventDefault();}
      }
    },{signal:api.signal});
    api.signal.addEventListener('abort',()=>mounts.delete(root),{once:true});
    return {sync};
  }
  scope.MomoStageLayers={markup,propertiesMarkup,mount,extend:(root,id)=>mounts.get(root)?.pickExtra(id),clear:root=>mounts.get(root)?.clearExtra(),inspect:root=>mounts.get(root)?.inspect(),secondary:root=>mounts.get(root)?.extra()};
})(window);
