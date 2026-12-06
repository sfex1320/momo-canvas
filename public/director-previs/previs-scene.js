/* 白模舞台的输入、镜头选择和提示词共用同一份场景。坐标单位为米。 */
(() => {
  'use strict';
  const T=window.JJFilmTimeline;
  const labels={
    pose:{stand:'站立',listen:'侧耳听',walk:'行走',sit:'坐姿',gesture:'抬手示意',...Object.fromEntries(Object.entries(window.JJSets.poseStyles).map(([id,p])=>[id,p.label]))},
    models:window.JJSets.actorsNames,
    rig:{headYaw:'转头',headPitch:'低头',armL:'左上臂前举',armR:'右上臂前举',elbowL:'左肘屈曲',elbowR:'右肘屈曲',kneeL:'左膝屈曲',kneeR:'右膝屈曲',lean:'身体前倾',hipBend:'屈髋下蹲'},
    props:window.JJSets.propNames,
    lights:{key:'主光',fill:'补光',rim:'轮廓光',spot:'聚光灯',point:'点光源',...window.JJOptics.lampNames},
    moves:{locked:'固定机位',push:'推轨',pull:'拉轨',truckL:'向左横移',truckR:'向右横移',panL:'向左摇摄',panR:'向右摇摄',orbitL:'向左环绕',orbitR:'向右环绕',follow:'等距跟拍',craneUp:'升降臂上升',craneDown:'升降臂下降',tiltUp:'原地上仰',tiltDown:'原地下俯',zoomIn:'光学变焦推近',zoomOut:'光学变焦拉远',dollyZoom:'推轨反向变焦'},
    scale:{wide:'远景',full:'全景',medium:'中景',close:'近景',detail:'特写'},
    gates:{start:'起位',end:'落位'}
  };
  const rnd=n=>Math.round(n*100)/100;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const value=(v,min,max,fallback)=>Number.isFinite(Number(v))?clamp(Number(v),min,max):fallback;
  const num=n=>String(rnd(n));
  const copy=x=>JSON.parse(JSON.stringify(x));
  const uid=p=>p+'-'+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2,12));
  const names=['甲','乙','丙','丁','戊','己'];
  const shape=window.JJSets.propDims;
  const storeys={
    station:{title:'车站候车厅',terms:/车站|站台|候车|月台|火车|地铁|station/i,props:[['bench',-2.65,1.4],['pillar',2.7,1.7],['door',-.4,3.4]]},
    cafe:{title:'咖啡馆',terms:/咖啡|茶馆|餐厅|café|cafe/i,props:[['table',0,.45],['bench',-2.4,1.35],['door',1.8,3]]},
    corridor:{title:'长廊',terms:/走廊|长廊|通道|窄巷|corridor/i,props:[['pillar',-2.4,-1.2],['pillar',-2.4,1.4],['door',.35,4.1]]},
    yard:{title:'庭院',terms:/庭院|院子|院落|公园|户外|courtyard/i,props:[['bench',-2.1,1.3],['pillar',2.7,2.1],['door',0,3.8]]},
    warehouse:{title:'仓库',terms:/仓库|厂房|库房|warehouse/i,props:[['box',-2,.1],['box',2.1,1.7],['pillar',-1.8,3.4]]},
    room:{title:'室内排练场',terms:/室内|房间|摄影棚|排练|工作室|教室|房|studio/i,props:[['table',0,.65],['door',2.1,2.65]]}
  };
  function actor(i=0,model='adult'){
    if(typeof i==='string'){model=i;i=0;}
    if(!Object.hasOwn(labels.models,model))model='adult';
    const x=[-.85,.88,-1.91,1.95,-2.7,2.65][i%6],z=[.1,.42,1.2,1.3,2.15,2.25][i%6];
    return {id:uid('actor'),name:(model==='adult'?'演员':labels.models[model])+names[i%6],model,x,z,endX:x,endZ:z,yaw:i%2?-112:73,pose:i%2?'listen':'stand',rig:Object.fromEntries(T.rigKeys.map(k=>[k,0]))};}
  function prop(kind='box',x=0,z=1){const [w,h,d]=shape[kind]||shape.box;return {id:uid('prop'),name:labels.props[kind]||'方箱',role:'',kind,x,z,w,h,d,yaw:0};}
  function light(kind='key'){const spec=kind==='fill'?[2.5,2,-1.9,.48,'#d7e7ff']:kind==='rim'?[1.5,2.9,2.7,1.3,'#fff2d0']:[-2.6,3.5,-2.1,1.65,'#fff0d8'];
    return {id:uid('light'),name:labels.lights[kind],kind,x:spec[0],y:spec[1],z:spec[2],aimX:0,aimY:1.1,aimZ:.2,power:spec[3],color:spec[4],
      ...(Object.hasOwn(window.JJOptics.lampDefaults,kind)?window.JJOptics.lampDefaults[kind]:kind==='point'?{}:{angle:({key:82,fill:110,rim:70,spot:42})[kind]||82,softness:.5})};}
  function shot(i=0){return {id:uid('shot'),name:i?'镜头 '+(i+1):'双人建立镜头',duration:i?3:4,x:0,y:1.45,z:-4.1,aimX:0,aimY:1.12,aimZ:.25,fov:31,roll:0,move:'locked',travel:0,target:'',aimOffsetX:0,aimOffsetZ:0,focusMode:'deep'};}
  const moveWords=[
    ['dollyZoom',/希区柯克|滑动变焦|推轨反向变焦|推拉变焦|dolly.?zoom|vertigo/i],['zoomOut',/变焦拉远|拉远变焦|变广角|zoom\s*out/i],['zoomIn',/变焦推近|拉长焦|变长焦|zoom\s*in/i],
    ['tiltDown',/下摇|向下摇|俯摇|下俯|tilt\s*down/i],['tiltUp',/上摇|向上摇|仰摇|原地上仰|tilt\s*up/i],['craneDown',/降机位|下降|降臂|吊臂下落|crane\s*down/i],
    ['orbitL',/向左环绕|左环绕|逆时针环绕/],['orbitR',/环绕|环拍|orbit/i],['follow',/跟拍|跟随|追随|follow/i],['truckL',/向左横移|左移|右到左/],['truckR',/横移|侧移|从左到右|truck/i],
    ['panL',/左摇|向左摇/],['panR',/摇摄|横摇|右摇|摇镜|pan\b/i],['pull',/拉轨|拉远|拉镜|pull/i],['push',/推轨|推进|推近|逼近|push/i],['craneUp',/升起|上升|升降|摇臂|crane/i],['locked',/固定|定机|静止|locked/i]];
  const keyKinds=[['pillar',/立柱|柱子/],['wall',/墙/],['table',/桌/],['bench',/椅|长凳/],['door',/门/],['box',/方箱|箱子|货箱/],['rail',/钢轨|铁轨|轨道|双轨|railway track/i],['train',/列车|火车|车厢|train\b/i],['platform',/站台|月台|platform/i],['sphere',/球体|圆球|sphere/i],['cylinder',/圆柱|cylinder/i]];
  const movingWords=/走向|走过|走进|走出|穿过|行走|行进|奔跑|追逐|追赶|跟拍|follow|walk/i;
  function distanceFor(move){return /^(orbit|pan)/.test(move)?30:/^(tilt|zoom)/.test(move)?12:move==='locked'||move==='follow'?0:1.15;}
  function useMove(shot,move){delete shot.trackingCarry;shot.move=move;shot.travel=distanceFor(move);}
  const occupancy={wide:.24,full:.70,medium:1.24,close:2.05,detail:3.45};
  function frameScene(scene,s,scale){
    delete s.trackingCarry;
    const a=[...scene.actors,...scene.props].find(a=>a.id===s.target)||scene.actors[0];
    if(a&&!s.target&&['medium','close','detail'].includes(scale))s.target=a.id;
    const pos=a?(T.endpoints(scene,s,a)?.start||a):null;
    const ax=pos&&s.target?pos.x+(s.aimOffsetX||0):s.aimX,az=pos&&s.target?pos.z+(s.aimOffsetZ||0):s.aimZ;
    const height=a&&scene.props.includes(a)?Math.max(.15,a.h):actorHeight(pos);
    const h=({wide:.58,full:.54,medium:.72,close:.84,detail:.90})[scale]*height;
    const dist=height/(2*Math.tan(s.fov*Math.PI/360)*occupancy[scale]);
    const dx=s.x-ax,dz=s.z-az,len=Math.hypot(dx,dz)||1;
    s.x=rnd(ax+dist*(len===1&&!dx&&!dz?0:dx/len));s.z=rnd(az+dist*(!dx&&!dz?-1:dz/len));
    s.aimY=rnd(h+(pos?.y||0));s.y=rnd(s.aimY+.07);
  }
  function actorHeight(a){
    const model=a?.model||'adult',standing=T.modelHeights[model]||1.75;
    const height=a?.pose==='sit'?(model==='child'?.90:window.JJSets.seated[model]):standing;
    return height*clamp((a?.height||standing)/standing,.30,3.5);
  }
  function durationOf(scene){return T.duration(scene);}
  const countChars={'一':1,'两':2,'二':2,'三':3,'四':4,'五':5,'六':6};
  function actorTypes(words,total){
    const cast=window.JJSets.peopleIn(words,total);if(cast)return cast;
    const terms=[['adult',/成人|大人|成年(?:人|男子|女子)|爸爸|妈妈|adult/gi],['child',/孩子|儿童|小孩|小朋友|男孩|女孩|孩童|child(?:ren)?|kids?/gi],
      ['dog',/小狗|大狗|狗|犬|pupp(?:y|ies)|dogs?/gi],['cat',/小猫|猫咪|猫|kittens?|cats?/gi]];
    const found=[];
    for(const [model,re] of terms){
      const m=re.exec(words);if(!m)continue;
      const count=words.slice(0,m.index).match(/([1-6一二两三四五六])\s*(?:位|个|名|只|条)?\s*$/);
      const n=count?(Number(count[1])||countChars[count[1]]):1;
      found.push({index:m.index,model,n});
    }
    const kinds=found.sort((a,b)=>a.index-b.index).flatMap(f=>Array(f.n).fill(f.model));
    if(!kinds.length)return Array(/无人|空无一人|无人物|empty platform/i.test(words)?0:total??2).fill('adult');
    const people=kinds.filter(k=>k==='adult'||k==='child').length;
    if(total&&people<total)kinds.push(...Array(total-people).fill('adult'));
    return kinds.slice(0,6);
  }
  function stationWords(words,kinds,explicitCast){
    const scene=T.station();
    const models=explicitCast?kinds:[];
    const keepPreset=models.length===2&&models[0]==='child'&&models[1]==='dog';
    if(!keepPreset){
      scene.actors=models.map((model,i)=>{
        const a=actor(i,model);
        const x=-1.1-(i%2)*.43,z=.8-Math.floor(i/2)*.75-(i%2)*.50;
        return {...a,x,z,endX:x,endZ:z,yaw:74};
      });
      const positions=scene.actors.map(a=>a.name).join('、'),last=scene.shots[2];
      scene.shots[0].block.action=positions?positions+'在站台内侧候车。':'沿站台向纵深看两条钢轨。';
      scene.shots[1].block.action='列车沿钢轨从远处驶近，在候车区旁停稳。';
      last.block={place:'同一站台，列车已停稳',action:positions?positions+'转头望向停稳的列车。':'列车停在站台一侧。'};
      if(scene.actors.length){
        const a=scene.actors[0];last.name='候车者反应';last.focusTarget=a.id;last.target=a.id;last.aimY=actorHeight(a)*.71;
        last.block.cast=Object.fromEntries(scene.actors.map(a=>[a.id,{pose:'listen',rig:{headYaw:-16},endRig:{headYaw:8}}]));
      }else{
        const train=scene.props.find(p=>p.kind==='train');Object.assign(last,{name:'列车停靠',focusTarget:train.id,target:train.id,x:-1.65,y:1.35,z:-3.9,aimY:1.2,fov:41});
      }
    }else{
      delete scene.shots[2].block.line;
      scene.shots[2].block.sound='身后传来开门提示音。';
    }
    scene.intent=words;
    if(/竖屏|竖幅|9[:：]16/.test(words))scene.aspect='9:16';
    const requested=words.match(/(\d+(?:\.\d+)?)\s*秒/);
    if(requested)T.resize(scene,clamp(Number(requested[1]),scene.shots.length/T.FPS,Math.min(T.maxSeconds,scene.shots.length*T.maxShotSeconds)));
    const move=moveWords.find(([,re])=>re.test(words));if(move)useMove(scene.shots[0],move[0]);
    if(/右侧|右主光|右光/.test(words))scene.lights[0].x=Math.abs(scene.lights[0].x);
    if(/冷光|蓝光|夜景/.test(words))scene.lights[0].color='#aecfff';
    if(/逆光|背光/.test(words))scene.lights[0].z=3;
    const spoken=words.match(/[“「]([^”」]+)[”」]/);
    if(spoken)scene.shots[2].block.line=spoken[1];
    return scene;
  }
  function fromWords(input=''){return window.JJSets.build(input,legacyWords).scene;}
  function legacyWords(input=''){
    const original=String(input).trim().slice(0,1200);
    const words=original||'车站，两人对白，切听者反应';
    const place=Object.values(storeys).find(s=>s.terms.test(words))||{title:'排练空间',props:[]};
    const total=words.match(/([1-6一二两三四五六])\s*(?:位|个|名)?\s*(?:人|演员|角色)/);
    const count=total?Number(total[1])||({一:1,两:2,二:2,三:3,四:4,五:5,六:6})[total[1]]:
      /双人|两人|对话|对白|反打|对视/.test(words)?2:/单人|独自|独白|一个人/.test(words)?1:2;
    const humanTotal=total?count:/双人|两人|单人|独白/.test(words)?count:undefined;
    const kinds=actorTypes(words,humanTotal);
    if(/列车|火车|地铁|train\b/i.test(words)&&/进站|驶入|驶近|到站|靠站|arriv/i.test(words)){
      return stationWords(words,kinds,!!window.JJSets.peopleIn(words,humanTotal)||!!humanTotal||/(成人|大人|孩子|孩|儿童|爸爸|妈妈|狗|猫|犬|kid|child|dog|cat|adult)/i.test(words));
    }
    const actors=kinds.map((model,i)=>actor(i,model));
    const railSet=/列车|火车|车厢|train\b/i.test(words)&&/站台|月台|轨道|钢轨|铁轨|platform|track/i.test(words);
    const props=railSet?T.station().props.filter(p=>['platform','rail','train'].includes(p.kind)):place.props.map(([kind,x,z])=>prop(kind,x,z));
    if(railSet){
      props.find(p=>p.kind==='train').z=2.25;
      actors.forEach((a,i)=>{a.x=a.endX=-1.12-(i%2)*.79;a.z=a.endZ=.72-Math.floor(i/2)*.86;a.yaw=65;});
    }
    keyKinds.forEach(([kind,re],i)=>{if(re.test(words)&&!props.some(p=>p.kind===kind))props.push(prop(kind,i%2?1.9:-1.9,1+i*.38));});
    const lights=[light('key'),light('fill')];
    if(/右侧|右主光|右光|右边照/.test(words))lights[0].x=2.8;
    if(/逆光|背光|轮廓光/.test(words)){lights[0].z=2.25;lights.push(light('rim'));}
    if(/顶光|正上方/.test(words)){Object.assign(lights[0],{x:0,y:4.8,z:.25});}
    if(/蓝光|冷光|冷色|夜景|夜色/.test(words))lights[0].color='#a8ceff';
    if(/暖光|夕阳|黄昏|金色/.test(words))lights[0].color='#ffd49b';
    if(actors[0]&&movingWords.test(words)){
      Object.assign(actors[0],{pose:'walk',yaw:0,endZ:rnd(actors[0].z+2.15)});
      if(/向右走|走向右|从左(边|侧)?走到右|从画左走向画右/.test(words))Object.assign(actors[0],{yaw:90,endX:rnd(actors[0].x+2.1),endZ:actors[0].z});
      if(/向左走|走向左|从右(边|侧)?走到左|从画右走向画左/.test(words))Object.assign(actors[0],{yaw:-90,endX:rnd(actors[0].x-2.1),endZ:actors[0].z});
    }
    if(actors[0]&&/坐下|坐着|坐姿|坐在/.test(words))actors[0].pose='sit';
    if(actors[0]&&/抬手|举手|招手/.test(words))actors[0].pose='gesture';
    const s=shot(),shots=[s],scene={v:1,title:place.title,intent:words,aspect:/竖屏|竖幅|9[:：]16/.test(words)?'9:16':'16:9',duration:4,actors,props,lights,shots,dialogue:'',sound:'',effect:'',continuity:''};
    if(railSet){scene.groundY=-.38;Object.assign(s,{x:-3.55,y:2.1,z:-4.05,aimX:0,aimY:.8,aimZ:2,fov:40});}
    const move=moveWords.find(([,re])=>re.test(words));if(move){useMove(s,move[0]);s.name=labels.moves[s.move];}
    if(s.move==='follow'&&actors[0]){s.target=actors[0].id;s.x=actors[0].x;s.z=actors[0].z-3.1;s.aimY=1.25;}
    if(/荷兰角|倾斜/.test(words))s.roll=12;
    if(/俯拍|俯视|鸟瞰/.test(words)){s.y=5.6;s.z=-1.45;s.aimY=.15;s.name='高位俯拍';}
    if(/低机位|仰拍/.test(words)){s.y=.48;s.aimY=1.35;s.name='低位仰拍';}
    if(actors[0]&&/近景|特写|远景|全景|中景/.test(words)){s.target=actors[0].id;frameScene(scene,s,Object.keys(labels.scale).find(k=>words.includes(labels.scale[k])));}
    if(actors[1]&&/切|两镜|双镜|反打|反应镜/.test(words)){const b=shot(1);Object.assign(b,{name:'听者反应',x:-.95,y:1.53,z:-1.9,aimY:1.43,target:actors[1].id,fov:30});shots.push(b);}
    const requested=words.match(/(\d+(?:\.\d)?)\s*秒/);
    if(requested){const duration=clamp(Number(requested[1]),shots.length,30);shots.forEach((sh,i)=>{sh.duration=i?rnd(duration-shots[0].duration):shots.length===1?duration:Math.max(1,Math.min(duration-1,rnd(duration*.57)));});}
    scene.duration=durationOf(scene);
    return scene;
  }
  const initial=new WeakMap();
  const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
  const safeId=k=>!['__proto__','prototype','constructor'].includes(k);
  const maybe=(o,k,predicate)=>!Object.hasOwn(o,k)||predicate(o[k]);
  const range=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
  const string=x=>typeof x==='string';
  const rigValid=r=>record(r)&&Object.entries(r).every(([k,v])=>T.rigKeys.includes(k)&&range(v,-360,360));
  const shapeValid=o=>['stageTiltX','stageTiltZ'].every(k=>maybe(o,k,v=>range(v,-360,360)))&&
    maybe(o,'stageScale',v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&n>0&&n<=100));
  function blockValid(b){
    if(!record(b)||!['place','action','line','sound','expression','effect'].every(k=>maybe(b,k,string)))return false;
    if(b.vfx&&(!record(b.vfx)||!['ink','warm','cool','bloom','flash'].includes(b.vfx.kind)||!['from','to','strength'].every(k=>range(b.vfx[k],0,1))||!['phaseFrom','phaseTo'].every(k=>maybe(b.vfx,k,n=>range(n,0,1)))||(b.vfx.phaseFrom??0)>(b.vfx.phaseTo??1)||b.vfx.from>=b.vfx.to))return false;
    for(const group of ['cast','props']){
      if(!Object.hasOwn(b,group))continue;
      if(!record(b[group]))return false;
      for(const [id,p] of Object.entries(b[group])){
        if(!safeId(id)||!record(p)||!shapeValid(p)||!['x','y','z','endX','endZ','yaw','endYaw'].every(k=>maybe(p,k,v=>range(v,-360,360)))||
          !maybe(p,'visible',v=>typeof v==='boolean'))return false;
        if(group==='cast'&&(!maybe(p,'performance',v=>typeof v==='string'&&v.length<=100)||!maybe(p,'pose',v=>Object.hasOwn(labels.pose,v))||!['rig','endRig'].every(k=>maybe(p,k,rigValid))))return false;
      }
    }
    return true;
  }
  function bindingValid(b){
    if(!record(b)||b.v!==1||typeof b.enabled!=='boolean'||!['video','frames','text'].includes(b.delivery)||!Array.isArray(b.rows)||b.rows.length>256)return false;
    if(b.shotH3Mode!=null&&!['auto','Ref2VA','T2VA','I2VA','FL2VA','L2VA'].includes(b.shotH3Mode))return false;
    const ids=new Set(),roles=['identity','appearance','space','prop','motion','voice','style','effect','frameFirst','frameLast'];
    return b.rows.every(r=>{
      if(!record(r)||!['id','owner','shotId','role','label','note'].every(k=>typeof r[k]==='string'&&r[k].length<=1400)||!r.id||!safeId(r.id)||ids.has(r.id)||!roles.includes(r.role))return false;
      ids.add(r.id);return r.file==null||(record(r.file)&&['id','name','type'].every(k=>typeof r.file[k]==='string'&&r.file[k].length<=400)&&Number.isSafeInteger(r.file.size)&&r.file.size>0);
    });
  }
  const projectKinds={actors:'character',props:'prop',lights:'light'};
  function projectObject(item,group){
    const source=group==='lights'?item?.nativeLight:item?.nativeEntity;
    return Object.hasOwn(projectKinds,group)&&!!source&&typeof item.projectEntityId==='string'&&item.projectEntityId.length>0&&item.projectEntityId===source.id&&source.kind===projectKinds[group];
  }
  function templateCount(items,group){return items.reduce((n,item)=>n+(projectObject(item,group)?0:1),0);}
  function valid(scene){
    if(scene?.v!==1||typeof scene.title!=='string'||!window.JJOptics.supportedAspect(scene.aspect)||!Number.isFinite(scene.duration)||scene.duration<=0)return false;
    if(!maybe(scene,'ambient',v=>range(v,0,8))||!maybe(scene,'groundY',v=>range(v,-360,360)))return false;
    const ranges={actors:6,props:window.JJSets.maxProps,lights:6,shots:T.maxShots};
    const nums={actors:['x','z','endX','endZ','yaw'],props:['x','z','w','h','d','yaw'],lights:['x','y','z','aimX','aimY','aimZ','power'],shots:['x','y','z','aimX','aimY','aimZ','roll','fov','travel','duration']};
    if(scene.rehearsal&&(!record(scene.rehearsal)||!['width','depth'].every(k=>range(scene.rehearsal[k],2,100))||!['x','z'].every(k=>range(scene.rehearsal[k],-40,40))))return false;
    if(scene.bindings&&!bindingValid(scene.bindings))return false;
    const ids=new Set();
    for(const key of Object.keys(ranges)){
      if(!Array.isArray(scene[key])||templateCount(scene[key],key)>ranges[key])return false;
      for(const item of scene[key]){
        const motionShot=key==='shots'&&record(item?.motion);
        const cameraSpace=k=>motionShot&&['x','y','z','aimX','aimY','aimZ'].includes(k)?65536:360;
        if(!item||typeof item.id!=='string'||item.id.length>100||!safeId(item.id)||ids.has(item.id)||typeof item.name!=='string'||!nums[key].every(k=>Number.isFinite(item[k])&&(k==='duration'||Math.abs(item[k])<=cameraSpace(k))))return false;
        ids.add(item.id);
        if((key==='actors'||key==='props')&&(!shapeValid(item)||!maybe(item,'stageMaterial',v=>typeof v==='string'&&v.length<=240)))return false;
        if(key==='actors'&&!Object.hasOwn(labels.pose,item.pose)||key==='props'&&!Object.hasOwn(labels.props,item.kind)||key==='lights'&&(!Object.hasOwn(labels.lights,item.kind)||!/^#[\dA-Fa-f]{6}$/.test(item.color))||key==='shots'&&(!Object.hasOwn(labels.moves,item.move)||item.duration<=0||item.fov<1||item.fov>160))return false;
        if(!maybe(item,'locked',v=>typeof v==='boolean'))return false;
        if(!maybe(item,'visible',v=>typeof v==='boolean'))return false;
        if(key==='actors'&&(!maybe(item,'model',v=>Object.hasOwn(labels.models,v))||!maybe(item,'rig',rigValid)))return false;
        if(key==='props'&&(!maybe(item,'role',string)||!['y','endX','endZ'].every(k=>maybe(item,k,v=>range(v,-360,360)))))return false;
        if(key==='lights'&&(!['emitWidth','emitHeight'].every(k=>maybe(item,k,v=>range(v,.1,12)))||!maybe(item,'aimTarget',string)||!maybe(item,'angle',v=>range(v,1,360))||!maybe(item,'softness',v=>range(v,0,1))))return false;
        if(key==='shots'&&(!maybe(item,'gateHeight',v=>[13,18,24].includes(v))||!maybe(item,'trackingCarry',v=>record(v)&&typeof v.id==='string'&&Object.hasOwn(labels.moves,v.move)&&['x','z'].every(k=>range(v[k],-32768,32768)))||!maybe(item,'aimTrack',v=>typeof v==='boolean')||!maybe(item,'focusPoint',v=>record(v)&&['x','y','z'].every(k=>range(v[k],-360,360)))||!maybe(item,'block',blockValid)||!maybe(item,'focusMode',v=>['deep','target','manual'].includes(v))||
          !['focusTarget','focusEndTarget'].every(k=>maybe(item,k,string))||!['focusDistance','focusEndDistance','aperture'].every(k=>maybe(item,k,v=>Number.isFinite(v)&&v>0))||
          !['aimOffsetX','aimOffsetZ'].every(k=>maybe(item,k,v=>Math.abs(v)<=(motionShot?65536:360)&&Number.isFinite(v)))))return false;
      }
    }
    if(scene.shots.some(shot=>!window.JJStagePairs.valid(scene,shot)||Object.hasOwn(shot,'lighting')&&!window.JJShotLighting?.valid(scene,shot)))return false;
    if(scene.shots.some(shot=>Object.hasOwn(shot,'motion')&&window.JJMotion?.valid(shot,scene)!==true))return false;
    return (!window.MomoStageTimeline||window.MomoStageTimeline.valid(scene,valid))&&scene.shots.length>0&&['intent','sound','effect','dialogue','continuity'].every(k=>typeof scene[k]==='string');
  }
  function at(U){
    if(valid(U.s.previs))return U.s.previs;
    if(!initial.has(U.s))initial.set(U.s,fromWords());
    return initial.get(U.s);
  }
  function selectObject(scene,id){for(const key of ['actors','props','lights','shots']){const obj=scene[key].find(o=>o.id===id);if(obj)return {key,obj};}return null;}
  const unit=(v,cn,en,english)=>num(v)+(english?en:cn);
  function hue(c){const p=/^#([0-9a-f]{6})$/i.exec(c);if(!p)return '白';
    const n=parseInt(p[1],16),r=n>>16,g=(n>>8)&255,b=n&255;
    if(Math.max(r,g,b)-Math.min(r,g,b)<15)return '中性白';if(r>g+25&&b>g+25)return '紫红';if(g>r+18&&g>b+18)return '绿色';
    if(b>r+15)return '冷蓝';if(r>b+16)return '暖色';return '偏白';}
  const enMove={locked:'locked camera',push:'dolly in',pull:'dolly out',truckL:'truck left',truckR:'truck right',panL:'pan left',panR:'pan right',orbitL:'orbit left',orbitR:'orbit right',follow:'follow at a constant offset',craneUp:'crane up',craneDown:'crane down',tiltUp:'tilt up from a fixed position',tiltDown:'tilt down from a fixed position',zoomIn:'optically zoom in',zoomOut:'optically zoom out',dollyZoom:'dolly in while zooming out to retain subject scale'};
  const enPose={stand:'standing',listen:'listening',walk:'walking',sit:'seated',gesture:'raising one hand',...Object.fromEntries(Object.entries(window.JJSets.poseStyles).map(([id,p])=>[id,p.en]))};
  const englishWords={
    '从等车人的视线看列车驶近，再切回孩子和小狗的反应。':'Watch a train arrive from the platform, then cut back to the child and the dog.',
    '车站，两人对白，切听者反应':'Two people talk at a station. Cut to the listener.',
    '站台等候':'Waiting on the platform','列车进站':'The train arrives','列车停靠':'Train at the platform','孩子和小狗的反应':'Reaction of the child and dog','候车者反应':'Reaction on the platform',
    '站台候车区':'the waiting area of the platform','同一站台，沿双轨望向来车':'the same platform, looking along the rails at the approaching train','站台内侧，列车已停稳':'the inner side of the platform, with the train at rest',
    '同一站台，列车已停稳':'the same platform after the train stops',
    '孩子和小狗站在站台内侧，目光朝向远处的双轨。':'The child and the dog stay on the inner side of the platform and look along the rails.',
    '列车沿钢轨从纵深驶近，在候车区旁停稳。孩子和小狗留在站台内侧。':'The train approaches from the far end of the track and stops alongside the waiting area. The child and the dog stay back on the platform.',
    '孩子转头看向列车，小狗抬头跟着望过去。':'The child turns toward the train. The dog raises its head to look in the same direction.',
    '孩子转头看向列车近侧的车头，小狗抬头，视线跟到同一处。':'The child turns toward the near cab of the train. The dog lifts its head to look at the same cab.',
    '列车沿钢轨从远处驶近，在候车区旁停稳。':'The train rolls in along the rails and stops alongside the waiting area.',
    '沿站台向纵深看两条钢轨。':'Look down the platform along the two rails.','列车停在站台一侧。':'The train is at rest beside the platform.',
    '远处传来轮轨低鸣。':'Distant wheel-on-rail rumble.','轮轨声由远及近，制动声渐弱。':'The rumble grows nearer, then the braking sound dies away.',
    '一句童声，身后传来开门提示音。':'A child speaks. A door chime comes from behind.','身后传来开门提示音。':'A train door chimes behind them.',
    '候车区域，靠轨道一侧是站台边缘':'the waiting surface, with the platform edge on the track side','两条钢轨沿场地纵深延伸':'two steel rails running into the depth of the set',
    '车头沿轨道从远处驶向站台':'the front of the train approaches the platform along the track','站台内侧的等候坐席':'seating on the inner side of the platform',
    '候车站台':'waiting platform','双轨':'parallel rails','进站列车':'arriving train','站台长椅':'platform bench','孩子':'the child','小狗':'the dog',
    '双人建立镜头':'Establishing two-shot','听者反应':'Reaction of the listener','主光':'key light','补光':'fill light','轮廓光':'rim light','点光源':'point light','聚光灯':'spotlight',
    '方箱':'box','立柱':'pillar','背景墙':'back wall','门框':'door frame','长桌':'table','长椅':'bench','列车':'train','站台':'platform','球体':'sphere','圆柱':'cylinder'
  };
  function tr(s){
    if(!s)return '';
    if(Object.hasOwn(englishWords,s))return englishWords[s];
    for(const entry of [...Object.values(window.JJSets.props),...Object.values(window.JJSets.scenes)])if(s===entry.label)return entry.en;
    for(const entry of Object.values(window.JJSets.people)){
      if(s===entry.label)return entry.en;
      const i=names.indexOf(s.slice(-1));if(i>=0&&s.slice(0,-1)===entry.label)return entry.en+' '+'ABCDEF'[i];
    }
    const m=s.match(/^(演员|孩子|狗|猫)(甲|乙|丙|丁|戊|己)$/);
    return m?({演员:'Performer',孩子:'Child',狗:'Dog',猫:'Cat'})[m[1]]+' '+'ABCDEF'[names.indexOf(m[2])]:s;
  }
  const title=(s,en)=>en?tr(s):s;
  const pair=(p,en)=>'('+[p.x,p.z].map(num).join(en?', ':'，')+')';
  const point3=(p,en)=>'('+[p.x,p.y,p.z].map(num).join(en?', ':'，')+')';
  const named=(scene,id)=>[...scene.actors,...scene.props].find(a=>a.id===id);
  function jointText(a,en){
    const animal=a.model==='dog'||a.model==='cat';
    const rotations={headYaw:['向自身右转头','向自身左转头','turn head right','turn head left'],
      headPitch:['低头','抬头','tilt head down','tilt head up'],lean:['身体前倾','身体后仰','lean forward','lean back'],hipBend:['屈髋下蹲','伸髋','bend at the hips and lower the pelvis','extend the hips']};
    const parts=[];
    for(const k of T.rigKeys){
      const n=a.rig?.[k];if(!Number.isFinite(n)||!n)continue;
      if(rotations[k]){
        parts.push(rotations[k][(en?2:0)+(n<0?1:0)]+' '+num(Math.abs(n))+'°');continue;
      }
      const side=k.endsWith('L')?(en?'left ':'左'):(en?'right ':'右');
      const key=k.slice(0,-1);
      if(en)parts.push(side+({arm:animal?'foreleg lift':'arm lift',elbow:animal?'foreleg bend':'elbow bend',knee:animal?'hind knee bend':'knee bend'})[key]+' '+num(n)+'°');
      else parts.push(side+({arm:animal?'前肢前举':'上臂前举',elbow:animal?'前肢屈曲':'肘屈曲',knee:animal?'后膝屈曲':'膝屈曲'})[key]+num(n)+'°');
    }
    return parts.join(en?', ':'、');
  }
  function jointSequence(start,end,en){
    const held={...start,rig:{}},changes=[];
    const pose=(key,n)=>n?jointText({...start,rig:{[key]:n}},en):(en?'neutral (0°)':'中位 0°');
    for(const k of T.rigKeys){
      const a=start.rig[k],b=end.rig[k];
      if(a===b){held.rig[k]=a;continue;}
      changes.push(en?'gradually change from '+pose(k,a)+' to '+pose(k,b):'从'+pose(k,a)+'逐渐到'+pose(k,b));
    }
    return [jointText(held,en),...changes].filter(Boolean).join(en?', ':'、');
  }
  function wordsForPose(a,en){
    if(a.model==='dog'||a.model==='cat'){
      if(a.pose==='stand')return en?'on all fours':'四足站立';
      if(a.pose==='gesture')return en?'lifting a forepaw':'抬起前爪';
    }
    return en?enPose[a.pose]:labels.pose[a.pose];
  }
  function dialogueText(line,en,voices){
    if(!line)return '';
    if(!en)return '原话「'+line+'」';
    const turns=line.replace(/([”」"])\s*[；;]?\s*(?=[^:：“”「」"\s][^:：“”「」"\n]{0,24}[：:]\s*[“「"])/gu,'$1\n');
    return turns.split(/\r?\n/).filter(Boolean).map(raw=>{
      const parts=raw.trim().match(/^([^:：“「]{1,40})[：:]\s*(.*?)$/u);
      const who=parts?.[1].trim(),body=parts?parts[2]:raw;
      const quoted=body.match(/^[“「"]([\s\S]*)[”」"]$/);
      const spoken=quoted?quoted[1]:body;
      const lang=/[\u3400-\u9fff]/.test(spoken)?'[Chinese] ': /^[\x20-\x7e]+$/.test(spoken)?'[English] ':'';
      if(who&&!voices.has(who))voices.set(who,'S'+(voices.size+1));
      return (who?tr(who)+' ('+voices.get(who)+') says ':'Dialogue ')+'<d>'+lang+spoken+'</d>';
    }).join(' ');
  }
  function h3Time(frame){
    const ms=Math.round(frame*1000/T.FPS);
    return String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
  }
  function takeInfo(scene,s,t){
    const r=window.JJPrevisRender;
    if(!r?.project)return null;
    const a=named(scene,s.target)||scene.actors.find(v=>T.actorState(scene,v,t).visible);
    if(!a)return null;
    const actor=scene.actors.includes(a),p=actor?T.actorState(scene,a,t):T.propState(scene,a,t);
    if(!p.visible)return null;
    const base=p.y||0,height=actor?(r.actorAt?.(scene,a,t)?.height||actorHeight(p)):Math.max(.05,a.h);
    const aspect=window.JJOptics.dimensions(scene.aspect).ratio;
    const feet=r.project(scene,t,{x:p.x,y:base,z:p.z},aspect), head=r.project(scene,t,{x:p.x,y:base+height,z:p.z},aspect);
    const center=r.project(scene,t,{x:p.x,y:base+height*.65,z:p.z},aspect);
    const h=Math.abs(feet.y-head.y);
    return {actor:a.name,side:!center.visible?'out':center.x<.39?'left':center.x>.61?'right':'center',scale:h<.4?'wide':h<.86?'full':h<1.58?'medium':h<2.65?'close':'detail'};
  }
  function shotLine(scene,s,i,start,end,english){
    const a=named(scene,s.target);
    const before=takeInfo(scene,s,start),after=takeInfo(scene,s,Math.max(start,end-1/T.FPS));
    const pan=/^(orbit|pan|tilt|zoom)/.test(s.move);
    const movement=s.move==='locked'||s.move==='follow'?'':' '+unit(s.travel,pan?'°':' 米',pan?' degrees':' m',english);
    const comps={out:'画外',left:'画左',right:'画右',center:'画面中央'};
    const cut=T.bounds(scene,i);
    const offset=a&&(s.aimOffsetX||s.aimOffsetZ)?(english?' with world X/Z offset ':'，中心偏移 X/Z ')+pair({x:s.aimOffsetX||0,z:s.aimOffsetZ||0},english)+(english?' m':' 米'):'';
    const focus=named(scene,s.focusTarget||s.target),endFocus=named(scene,s.focusEndTarget);
    const active=['manual','target'].includes(s.focusMode),rack=active&&(endFocus||Number.isFinite(s.focusEndDistance));
    let optical='';
    if(s.focusMode==='deep')optical=english?'Keep the depth of field deep.':'采用全景深。';
    else if(s.focusMode==='target'&&focus)optical=english?(rack?'Begin with focus on ':'Keep focus on ')+tr(focus.name)+'.':(rack?'起焦落在':'清晰平面跟随')+focus.name+'。';
    else if(s.focusMode==='manual'&&Number.isFinite(s.focusDistance))optical=english?'Set focus distance to '+num(s.focusDistance)+' m.':'手动对焦距离 '+num(s.focusDistance)+' 米。';
    if(active&&endFocus)optical+=(english?' Rack focus gradually to '+tr(endFocus.name)+' by the cut.':' 焦点在镜内逐渐移至'+endFocus.name+'，在剪点到达。');
    else if(active&&Number.isFinite(s.focusEndDistance))optical+=(english?' Rack focus gradually to '+num(s.focusEndDistance)+' m by the cut.':' 焦点逐渐移至 '+num(s.focusEndDistance)+' 米，在剪点到达。');
    if(active&&Number.isFinite(s.aperture)&&!s.gateHeight)optical+=(english?' Aperture f/':' 光圈 f/')+num(s.aperture)+(english?'.':'。');
    if(/^(zoom|dollyZoom)/.test(s.move)){
      const last=window.JJPrevisRender?.cameraAt?.(scene,Math.max(start,end-1/T.FPS));
      if(last&&Math.abs(last.fov-s.fov)>.005)optical+=english?' The last exposed frame has a vertical field of view of '+num(last.fov)+'°.':' 末帧垂直视角 '+num(last.fov)+'°。';
    }
    if(Number.isFinite(s.gateHeight)){
      const sampled=window.JJPrevisRender.cameraAt(scene,start);
      optical+=window.JJOptics.description(sampled,english)+(english?'. ':'。');
    }
    const where=b=>b.side==='out'?'画外':comps[b.side]+'的'+labels.scale[b.scale];
    const camKeys=window.JJMotion?.track(s,'shots',s.id);
    if(camKeys?.length){
      const cam=window.JJPrevisRender.cameraAt(scene,start);
      const opening=english?'[Shot '+(i+1)+'] At '+h3Time(cut.startFrame)+'. '+num(start)+'–'+num(end)+' s. '+tr(s.name)+'. Opening camera position '+point3(cam,true)+' m, vertical field of view '+num(cam.fov)+'°, roll '+num(cam.roll||0)+'°. ':
        '第'+(i+1)+'镜 '+num(start)+'–'+num(end)+' 秒（帧 '+cut.startFrame+'–'+(cut.endFrame-1)+'），'+s.name+'。起幅机位'+point3(cam,false)+'米，垂直视角 '+num(cam.fov)+'°，画面倾角 '+num(cam.roll||0)+'°。';
      const composition=before&&after?(english?' '+tr(before.actor)+' starts '+before.side+' ('+before.scale+'), finishes '+after.side+' ('+after.scale+').':before.actor+'起幅位于'+where(before)+'，落幅位于'+where(after)+'。'):'';
      return opening+optical+composition;
    }
    if(english)return '[Shot '+(i+1)+'] At '+h3Time(cut.startFrame)+'. '+num(start)+'–'+num(end)+' s, frames '+cut.startFrame+'–'+(cut.endFrame-1)+'. '+tr(s.name)+'. Camera at '+point3(s,true)+' m, '+enMove[s.move]+movement+', vertical field of view '+num(s.fov)+'°, roll '+num(s.roll)+'°. Aim at '+(a?tr(a.name)+' at '+num(s.aimY)+' m'+offset:point3({x:s.aimX,y:s.aimY,z:s.aimZ},true)+' m')+'. '+optical+(before&&after?' '+tr(before.actor)+' starts '+before.side+' ('+before.scale+'), finishes '+after.side+' ('+after.scale+').':'');
    const first='第'+(i+1)+'镜 '+num(start)+'–'+num(end)+' 秒（帧 '+cut.startFrame+'–'+(cut.endFrame-1)+'），'+s.name+'。机位起点'+point3(s,false)+'米，'+labels.moves[s.move]+movement+'，垂直视角 '+num(s.fov)+'°'+(s.roll?'，光轴倾斜 '+num(s.roll)+'°':'，地平线水平')+'。';
    const aim=a?'瞄准'+a.name+'，瞄准高度 '+num(s.aimY)+' 米'+offset+'。':'朝场地'+point3({x:s.aimX,y:s.aimY,z:s.aimZ},false)+'米取景。';
    return first+aim+optical+(before&&after?before.actor+'起幅位于'+where(before)+'，落幅位于'+where(after)+'。':'');
  }
  function screenBlock(p,c,a,h){
    if(!p.visible)return false;
    const angle=p.yaw*Math.PI/180,co=Math.cos(angle),si=Math.sin(angle);
    const local=(x,y,z)=>[(x-p.x)*co-(z-p.z)*si,y-(p.y||0),(x-p.x)*si+(z-p.z)*co];
    const origin=local(c.x,c.y,c.z), target=local(a.x,(a.y||0)+h,a.z);
    const min=[-p.w/2,0,-p.d/2],max=[p.w/2,p.h,p.d/2];
    let lo=.001,hi=.999;
    for(let i=0;i<3;i++){
      const delta=target[i]-origin[i];
      if(Math.abs(delta)<1e-8){if(origin[i]<min[i]||origin[i]>max[i])return false;continue;}
      const ta=(min[i]-origin[i])/delta,tb=(max[i]-origin[i])/delta;
      lo=Math.max(lo,Math.min(ta,tb));hi=Math.min(hi,Math.max(ta,tb));
      if(lo>=hi)return false;
    }
    return true;
  }
  function occlusion(scene,b,en){
    const r=window.JJPrevisRender, obstacles=scene.props.filter(p=>p.kind==='wall'||p.kind==='box');
    if(!r?.cameraAt||!obstacles.length)return '';
    const reports=[],seen=new Set();
    const times=[b.start,(b.startFrame+Math.floor(b.frames/2))/T.FPS,(b.endFrame-1)/T.FPS];
    for(const t of times){
      const c=r.cameraAt(scene,t), props=obstacles.map(p=>T.propState(scene,p,t)).filter(p=>p.visible);
      for(const base of scene.actors){
        const a=T.actorState(scene,base,t);if(!a.visible)continue;
        const h=r.actorAt?.(scene,base,t)?.height||actorHeight(a);
        const actorName=title(a.name,en);
        for(const p of props){
          const areas=[[.90,en?'head':'头部'],[.60,en?'torso':'躯干']].filter(([k])=>screenBlock(p,c,a,k*h));
          if(!areas.length)continue;
          const label=areas.map(([,label])=>label).join(en?' and ':'与');
          const id=a.id+'|'+p.id+'|'+label;if(seen.has(id))continue;seen.add(id);
          reports.push(en?'At '+num(t)+' s, '+tr(p.name)+' lies between the camera and the '+label+' of '+actorName+'.':
            num(t)+' 秒时，'+p.name+'挡在机位与'+actorName+'的'+label+'之间。');
        }
      }
    }
    return reports.join(en?' ':'');
  }
  // Standalone output specifications belong to the submission settings. Keep timed events and spoken lines intact.
  function creativeText(value){
    const text=String(value||'');
    return text.replace(/(^|[，,；;、。\n])\s*(?:(?:全片|总长|总时长|时长)?\s*\d+(?:\.\d+)?\s*秒(?:钟)?|(?:画幅|比例)?\s*(?:16\s*[:：]\s*9|9\s*[:：]\s*16|4\s*[:：]\s*3|3\s*[:：]\s*4|1\s*[:：]\s*2|2\s*[:：]\s*1|1\s*[:：]\s*1)(?:\s*画幅)?|(?:分辨率\s*)?\d{3,4}\s*p|\d+(?:\.\d+)?\s*(?:fps|帧\/秒))\s*(?=$|[，,；;、。\n])/giu,(_,boundary)=>boundary==='。'?'。':'').replace(/^[，,；;、。\s]+|[，,；;、\s]+$/gu,'');
  }
  function stageAction(scene,b,en,voices,target){
    const block=b.shot.block||{}, lines=[];
    if(block.place)lines.push((en?'Setting: ':'场地：')+title(block.place,en));
    const action=target==='sd25'?creativeText(block.action):block.action;
    if(action)lines.push((en?'Action: ':'表演：')+title(action,en));
    const fixedProps=[], hidden=[];
    for(const a of scene.actors){
      const {start,end}=T.endpoints(scene,b.shot,a);
      if(a.stageHidden||!start.visible){hidden.push(title(a.name,en));continue;}
      const changed=start.x!==end.x||start.z!==end.z,paired=b.shot.interactions?.some(r=>r.actor===a.id||r.target===a.id);
      const who=title(a.name,en), pose=wordsForPose(start,en), joints=jointSequence(start,end,en);
      const yaw=start.yaw===end.yaw?num(start.yaw)+'°':num(start.yaw)+'°'+(en?' to ':' 转至 ')+num(end.yaw)+'°';
      lines.push(en?who+' ('+start.model+') '+pose+' at '+pair(start,true)+' m, yaw '+yaw+
        (changed?', moves to '+pair(end,true)+' m':paired||window.JJMotion?.track(b.shot,'actors',a.id).length?'':', stays there')+(joints?', '+joints:'')+'.':
        who+'（'+labels.models[start.model]+'）'+pose+'，起位'+pair(start,false)+'米，面向 '+yaw+
        (changed?'，走位至'+pair(end,false)+'米':paired||window.JJMotion?.track(b.shot,'actors',a.id).length?'':'，保持原位')+(joints?'，'+joints:'')+'。');
    }
    for(const p of scene.props){
      const {start,end}=T.endpoints(scene,b.shot,p);
      if(p.stageHidden||!start.visible){hidden.push(title(p.name,en));continue;}
      const moving=start.x!==end.x||start.z!==end.z;
      const turning=start.yaw!==end.yaw;
      if(moving||turning){
        const yaw=num(start.yaw)+'°'+(turning?(en?' to ':' 转至 ')+num(end.yaw)+'°':'');
        lines.push(en?tr(p.name)+(moving?' moves from '+pair(start,true)+' to '+pair(end,true):' stays at '+pair(start,true))+' m, yaw '+yaw+'.':
          p.name+(moving?'从'+pair(start,false)+'米移动至'+pair(end,false):'保持在'+pair(start,false))+'米，朝向 '+yaw+'。');
      }else if(window.JJMotion?.track(b.shot,'props',p.id).length){
        lines.push(en?tr(p.name)+' begins at '+pair(start,true)+' m.':p.name+'的起位在'+pair(start,false)+'米。');
      }else fixedProps.push(title(p.name,en)+' '+pair(start,en)+(start.yaw?' / '+num(start.yaw)+'°':''));
    }
    if(fixedProps.length)lines.push((en?'Stationary set pieces (X/Z m): ':'静置布景（X/Z 米）：')+fixedProps.join(en?', ':'、')+(en?'.':'。'));
    if(hidden.length)lines.push((en?'Hidden for this shot: ':'本镜隐藏：')+hidden.join(en?', ':'、')+(en?'.':'。'));
    const mask=occlusion(scene,b,en);if(mask)lines.push(mask);
    if(block.line)lines.push(dialogueText(block.line,en,voices));
    if(block.sound)lines.push((en?'Location sound: ':'现场声：')+title(block.sound,en));
    return lines.join(en?' ':' ');
  }
  function lightingNotes(scene,span,en){
    const lights=span?window.JJShotLighting.list(scene,span.shot):scene.lights;
    const fill=span?window.JJShotLighting.ambient(scene,span.shot):scene.ambient;
    const words=[],time=span?.start||0;
    for(const base of lights){
      if(base.stageHidden)continue;
      const animated=span?window.JJMotion?.track(span.shot,'lights',base.id).length:scene.shots.some(shot=>window.JJMotion?.track(shot,'lights',base.id).length);
      const sampled=(animated||base.aimTarget)&&window.JJPrevisRender?.lights(scene,time).find(l=>l.id===base.id);
      const l=sampled?{...base,x:sampled.x,y:sampled.y,z:sampled.z,aimX:sampled.aimX,aimY:sampled.aimY,aimZ:sampled.aimZ}:base;
      const aim=point3({x:l.aimX,y:l.aimY,z:l.aimZ},en);
      const s=window.JJPrevisRender?.cameraAt?.(scene,time);
      let side='';
      if(s){
        const dx=s.aimX-s.x,dz=s.aimZ-s.z,den=Math.hypot(dx,dz)||1,lx=l.x-s.aimX,lz=l.z-s.aimZ;
        const horizontal=(lx*dz-lz*dx)/den,depth=(lx*dx+lz*dz)/den;
        if(!en)side=(span?'相对本镜从':'相对首镜从')+(Math.abs(horizontal)<.3?'正':horizontal<0?'左':'右')+(depth>.3?'后':depth<-.3?'前':'侧')+(l.y>s.aimY+.5?'上方':'方')+'来光。';
      }
      const cone=!['point','sun','area'].includes(l.kind)&&Number.isFinite(l.angle), soft=cone&&Number.isFinite(l.softness);
      words.push(en?tr(l.name)+' ('+l.kind+') '+(animated?'at the opening frame, ':'at ')+point3(l,true)+' m, '+(l.kind==='point'?'radiating in all directions':'aimed at '+aim+' m')+
        ', '+l.color+', relative power '+num(l.power)+(cone?', full cone '+num(l.angle)+'°':'')+(soft?', edge softness '+num(l.softness):'')+'.':
        l.name+'（'+labels.lights[l.kind]+'），'+(animated?(span?'本镜起幅灯位':'全片起幅灯位'):'灯位')+point3(l,false)+'米，'+(l.kind==='point'?'向四周发光':'照向'+aim+'米')+'，'+hue(l.color)+' '+l.color+'，相对强度 '+num(l.power)+
        (cone?'，整束张角 '+num(l.angle)+'°':'')+(soft?'，边缘羽化 '+num(l.softness):'')+'。'+side);
      const emission=window.JJOptics.emitterText(l,en);if(emission)words.push((en?tr(l.name):l.name)+' '+emission+(en?'.':'。'));
    }
    if(Number.isFinite(fill))words.push((en?'Ambient fill strength ':'环境光强度 ')+num(fill)+(en?'.':'。'));
    return words.join(' ');
  }
  function matrix(scene,english=false,target){
    const en=english, note=s=>title(s,en);
    const heading=target==='sd25'?creativeText(scene.intent||scene.title):scene.intent||scene.title;
    const axes=en?'World coordinates are in metres. X is lateral, Y is height, and +Z is upstage; a subject facing +Z has yaw 0°. Width × height × depth uses each object’s own axes. Frame numbers start at zero.':
      '以场地中心为原点，单位为米。X 是横向，Y 是高度，Z 正向是纵深；主体朝纵深为 0°。尺寸按物件自身的宽×高×深，帧从 0 起算。';
    const sections=[note(heading),target==='sd25'?'':(en?'Compose for ':'构图画幅 ')+scene.aspect+(en?'.':'。'),axes];
    if(Number.isFinite(scene.groundY))sections.push((en?'Ground elevation ':'地面标高 ')+num(scene.groundY)+(en?' m.':' 米。'));
    const visibleCast=scene.actors.filter(a=>!a.stageHidden);
    if(visibleCast.length)sections.push((en?'Cast: ':'出场模型：')+visibleCast.map(a=>note(a.name)+' ('+(en?(a.model||'adult'):labels.models[a.model||'adult'])+')').join(en?', ':'、')+(en?'.':'。'));
    for(const p of scene.props){
      if(p.stageHidden)continue;
      const size=[p.w,p.h,p.d].map(num).join('×');
      sections.push(en?tr(p.name)+' ('+p.kind+'), '+size+' m, reference position '+pair(p,true)+' m'+(Number.isFinite(p.y)?', elevation '+num(p.y)+' m':'')+', yaw '+num(p.yaw)+'°'+(p.role?'. Role: '+tr(p.role):'.'):
        p.name+'（'+labels.props[p.kind]+'），尺寸 '+size+' 米，基准位置'+pair(p,false)+'米'+(Number.isFinite(p.y)?'，高度基准 '+num(p.y)+' 米':'')+'，朝向 '+num(p.yaw)+'°。'+(p.role?'用途：'+p.role+'。':''));
    }
    const scoped=scene.shots.some(s=>s.lighting);
    if(!scoped)sections.push(lightingNotes(scene,null,en));
    const seq=T.spans(scene),voices=new Map();
    const camera=seq.map(b=>[shotLine(scene,b.shot,b.index,b.start,b.end,en),stageAction(scene,b,en,voices,target),window.MomoStagePerformance?.describe(scene,b.shot,en),scoped?lightingNotes(scene,b,en):null,window.JJSets.describe(scene,b.shot,en),window.MomoStageAssignments?.materialText(scene,b.shot,en),window.JJMotionDescription?.tell(scene,b.shot,en)].filter(Boolean).join('\n')).join('\n\n');
    const sounds=[note(scene.sound||'')];
    if(en)for(const b of seq)if(b.shot.block?.sound)sounds.push(num(b.start)+'–'+num(b.end)+' s: '+tr(b.shot.block.sound));
    return {story:sections.filter(Boolean).join('\n'), camera,beats:note(scene.effect||''),dialogue:scene.dialogue||'',sound:sounds.filter(Boolean).join('\n'),
      end:note(scene.continuity||''),assets:'',mode:'T2VA',duration:String(durationOf(scene))};
  }
  function merge(raw,scene,english,target){const m=matrix(scene,english,target),r={...raw};for(const k of ['story','beats','camera','dialogue','sound','end'])r[k]=[raw[k],m[k]].filter(Boolean).join('\n');r.duration=m.duration;return r;}
  function text(scene){const m=matrix(scene);return [m.story,m.camera,m.beats,m.dialogue,m.sound,m.end].filter(Boolean).join('\n\n');}
  window.JJPrevis={screenBlock,shotLine,creativeText,word:tr,dialogueText,jointSequence,wordsForPose,enMove,enPose,hue,labels,names,shape,copy,num,value,clamp,uid,actor,prop,light,shot,fromWords,legacyWords,projectObject,templateCount,valid,at,selectObject,durationOf,useMove,frameScene,takeInfo,matrix,merge,text};
})();
