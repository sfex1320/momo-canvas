/* 舞台和制作台本使用同一份场景和对象 ID。 */
(function(scope){
  'use strict';
  const groups={shots:'摄影机',actors:'人物与动物',props:'布景与道具',lights:'灯光'};
  const label=(scene,id)=>id==='scene'?'全片场景':scope.JJPrevis.selectObject(scene,id)?.obj?.name||'对象';
  const isLocked=(scene,id)=>!!scope.JJPrevis.selectObject(scene,id)?.obj?.locked;
  function protect(scene,op,id){
    if(isLocked(scene,id))return '先在对象列表解锁「'+label(scene,id)+'」。';
    if(op==='remove'&&id){
      const localLights=scene.shots.flatMap(s=>s.lighting?scope.JJShotLighting.list(scene,s):[]);
      const depend=[...scene.shots,...scene.lights,...localLights].find(o=>o.locked&&[o.target,o.focusTarget,o.focusEndTarget,o.aimTarget].includes(id));
      if(depend)return '锁定的「'+depend.name+'」正在使用此对象。先解锁或保留这个对象。';
    }
    return '';
  }
  function route(section='overview',id=''){return '#production/'+section+(id?'/'+encodeURIComponent(id):'');}
  function picker(U,s,selected,ctx){
    const esc=U.esc,opened=ctx.folds?.has('layers'),keys=Object.keys(groups);
    const opts=keys.map(k=>'<optgroup label="'+groups[k]+'">'+s[k].map((o,i)=>'<option value="'+esc(o.id)+'" '+(o.locked?'disabled':'')+(o.id===selected?' selected':'')+'>'+esc((k==='shots'?(i+1)+' · ':'')+o.name+(o.locked?'（已锁）':''))+'</option>').join('')+'</optgroup>').join('');
    const rows=keys.map(k=>s[k].length?'<div class="pd-layer-group"><b>'+groups[k]+'</b>'+s[k].map(o=>'<div class="pd-layer"><button type="button" data-layer-select="'+esc(o.id)+'" '+(o.locked?'disabled':'')+' aria-pressed="'+(o.id===selected)+'">'+esc(o.name)+'</button><button type="button" class="pd-lock" aria-label="'+esc((o.locked?'解锁':'锁定')+' '+o.name)+'" data-lock-id="'+esc(o.id)+'" aria-pressed="'+!!o.locked+'">'+(o.locked?'解锁':'锁定')+'</button></div>').join('')+'</div>':'').join('');
    return '<div class="pd-pick"><label class="pv-field"><span>当前对象</span><select id="pv-object">'+(!selected?'<option value="">选择可编辑对象</option>':'')+opts+'</select></label><button type="button" class="pv-button" data-library-add>＋ 添加</button></div>'+
      '<details class="pd-layers" data-object-fold="layers" '+(opened?'open':'')+'><summary>对象列表与锁定 <small>'+keys.reduce((n,k)=>n+s[k].length,0)+' 项</small></summary>'+rows+'</details>';
  }
  function takeCard(U,s,shot){
    const b=scope.JJFilmTimeline.bounds(s,shot),block=shot.block||{},stage=shot.locked?' · 机位已锁定':'';
    return '<div class="pd-takecard"><div><small>第 '+(b.index+1)+' 镜　'+scope.JJPrevis.num(b.start)+'–'+scope.JJPrevis.num(b.end)+' 秒'+stage+'</small><h3>'+U.esc(shot.name)+'</h3>'+(block.action?'<p>'+U.esc(block.action)+'</p>':'')+'</div><a class="textbtn" href="'+route('shots',shot.id)+'"></a></div>';
  }
  function setup(U){
    const esc=U.esc,options=Object.entries(scope.JJSets?.scenes||{}).map(([id,s])=>'<option value="'+esc(id)+'">'+esc(s.label||s)+'</option>').join('');
    return '<section class="pd-setup"><div class="si-setup-head"><h2>一键布景</h2>'+'</div><form id="pv-build"><label for="pv-keywords">一句话布景</label><div><textarea id="pv-keywords" rows="2" placeholder="例如：傍晚的客厅，孩子在沙发左边蹲下摸狗，右侧窗光，8 秒。"></textarea><button class="btn primary" type="submit" title="重新搭建整片场景，可撤销回当前布景">整片重新布景</button></div></form>'+
     '<div class="pd-scenes"><label>场景库 <select id="pd-set"><option value="">选择场景</option>'+options+'</select></label><button type="button" data-pv="library-set" class="pv-button">布置本镜</button><button type="button" data-library-add class="pv-button">＋ 选道具或演员</button></div>'+
     '<p id="pv-built" role="status" hidden></p></section>';
  }
  function openLibrary(U,{add,filter}){
    const dialog=document.createElement('dialog');dialog.className='pj-dialog pd-library pd-catalog';
    const library=scope.JJSets,P=scope.JJPrevis;
    const data={actors:library.people,props:library.props,lights:P.labels.lights,shots:{camera:'摄影机与镜头'}};
    const poses=new Map(Object.entries(P.labels.pose));
    const entries=[];
    for(const [kind,table] of Object.entries(data)){
      for(const [id,raw] of Object.entries(table))entries.push({kind,id,label:raw.label||raw,group:raw.group||groups[kind],thumb:id==='camera'?'tripodCamera':id});
    }
    for(const [id,label] of poses)entries.push({kind:'actors',id:'pose-'+id,label,group:'人物姿势',thumb:'pose-'+id,pose:id});
    let kind=filter||'props',group='';
    dialog.setAttribute('aria-label','添加到舞台');
    dialog.innerHTML='<header><h2>添加到舞台</h2><button type="button" class="textbtn" data-close aria-label="关闭">关闭</button></header><div class="pd-catalog-body"><nav aria-label="物品分类"></nav><div class="pd-catalog-content"><input type="search" aria-label="查找对象" placeholder="搜索全部物品"><div class="pd-lib-results"></div></div></div>';
    const nav=dialog.querySelector('nav'),input=dialog.querySelector('input'),results=dialog.querySelector('.pd-lib-results');
    function update(){
      const term=input.value.trim().toLowerCase();
      nav.innerHTML=['actors','props','lights','shots'].map(k=>{
        const subs=[...new Set(entries.filter(o=>o.kind===k).map(o=>o.group))];
        return '<button type="button" data-lib-kind="'+k+'" aria-pressed="'+(!term&&kind===k&&!group)+'">'+groups[k]+'</button>'+
          (k===kind&&subs.length>1?subs.map(g=>'<button type="button" data-lib-group="'+U.esc(g)+'" aria-pressed="'+(!term&&g===group)+'">'+U.esc(g)+'</button>').join(''):'');
      }).join('');
      const found=entries.filter(o=>term?[o.label,o.group,o.id].some(v=>v.toLowerCase().includes(term)):o.kind===kind&&(!group||o.group===group));
      results.innerHTML=found.length?found.map(o=>'<button type="button" class="pd-catalog-card" data-lib-item="'+U.esc(o.id)+'" data-owner="'+o.kind+'"><img loading="lazy" decoding="async" src="assets/thumbs/'+o.thumb+(o.thumb==='mechanical'?'.svg':'.webp')+'" alt=""><span>'+U.esc(o.label)+'</span></button>').join(''):'<p role="status">没有找到匹配物品。</p>';
      results.scrollTop=0;
    }
    dialog.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-close'))dialog.close();
      else if(b.hasAttribute('data-lib-kind')||b.hasAttribute('data-lib-group')){
        kind=b.dataset.libKind||kind;group=b.dataset.libGroup||'';input.value='';update();
      }else if(b.dataset.libItem){
        const o=entries.find(row=>row.id===b.dataset.libItem&&row.kind===b.dataset.owner);
        if(o&&add(o.kind,o.pose?'adult':o.id,o.pose)!==false)dialog.close();
      }
    });
    input.addEventListener('input',update);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);update();dialog.showModal();return dialog;
  }
  const bounds=s=>s.rehearsal||{width:16,depth:12,x:0,z:0};
  function guide(ctx,scene,project,color='#83aba1'){
    if(!scene.rehearsal)return;
    const b=bounds(scene),pts=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,z])=>project({x:b.x+x*b.width/2,z:b.z+z*b.depth/2,y:scene.groundY||0}));
    if(pts.some(p=>!p||p.depth!==undefined&&p.depth<.05))return;
    ctx.save();ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=1.25;ctx.setLineDash([7,6]);ctx.stroke();ctx.restore();
  }
  scope.JJProductionUI={groups,label,isLocked,protect,route,picker,takeCard,setup,openLibrary,bounds,guide};
})(globalThis);
