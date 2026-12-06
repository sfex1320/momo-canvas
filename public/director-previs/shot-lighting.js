/* A lamp's asset/track ID belongs to the project. Its setup can belong to an individual shot. */
(function(scope){
  'use strict';
  const roles=['key','fill','rim'];
  const white='#fff1d8',cool='#b9d7ff';
  // Type, horizontal side, height above the subject, depth, colour, ambient fill.
  // Offsets use the set axes so a reverse shot keeps the light on the same side of the set.
  const schemes={
    bare:['area',-2.4,2.4,-2.6,'#fff3df',.28], room:['area',-2.4,1.9,-1.0,'#fff0d7',.23],
    living:['area',2.4,1.7,.7,'#ffdda9',.22], bedroom:['point',-1.8,.8,.2,'#ffc78e',.14],
    kitchen:['area',1.0,2.5,-.9,'#f3f6ff',.33], cafe:['spot',-1.4,2.2,.3,'#ffd59e',.24],
    classroom:['area',-2.8,2,.2,'#fff2d9',.34], office:['area',-.5,2.6,-.5,'#e6f0ff',.33],
    library:['area',-2.3,2,-.6,'#f5e2c3',.26], clinic:['area',.3,2.8,-.3,'#e2f4ff',.38],
    hall:['tube',.25,2.35,.8,'#d3e5ff',.23], depot:['spot',-1.65,3.8,.8,'#ffe4b2',.16],
    station:['tube',.65,3.75,.45,'#bedbff',.22], street:['sun',-3.3,3.4,1.95,'#fff0c3',.32],
    busstop:['area',-2.2,2.65,.7,'#dfecff',.27], yard:['sun',2.8,2.8,1.7,'#ffe1a7',.34],
    park:['sun',-3.4,3.5,.8,'#fff0ce',.36], camp:['point',-1.5,-.15,-.7,'#ffaa6e',.14],
    studio:['area',-2.6,2.35,-1.8,'#ffedd2',.21]
  };
  const hardware=['x','y','z','aimX','aimY','aimZ','power','color','angle','softness','emitWidth','emitHeight','aimTarget'];
  const clone=x=>JSON.parse(JSON.stringify(x));
  function snapshot(lamp){
    const saved={id:lamp.id,name:lamp.name,kind:lamp.kind};
    for(const k of hardware)if(Object.hasOwn(lamp,k))saved[k]=lamp[k];
    return saved;
  }
  function lamp(scene,shot,base){
    if(!base)return null;
    if(!shot?.lighting)return base.localOnly?null:base;
    const local=shot.lighting.lamps[base.id];
    if(!local)return null;
    return base.locked||base.stageHidden?{...local,locked:!!base.locked,stageHidden:!!base.stageHidden}:local;
  }
  function list(scene,shot){
    const all=scene.lights||[];
    if(!shot?.lighting&&!all.some(l=>l.localOnly))return all;
    return all.map(base=>{
      const local=lamp(scene,shot,base);
      return local&&local!==base&&scope.JJPrevis.projectObject(base,'lights')?{...local,nativeLight:base.nativeLight,projectEntityId:base.projectEntityId}:local;
    }).filter(Boolean);
  }
  function ambient(scene,shot){return shot?.lighting?.ambient??scene.ambient;}
  function view(scene,shot){
    const lights=list(scene,shot);
    return !shot?.lighting&&lights===scene.lights?scene:{...scene,lights,ambient:ambient(scene,shot)};
  }
  function valid(scene,shot){
    if(!Object.hasOwn(shot,'lighting'))return true;
    const r=shot.lighting,finite=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
    if(!r||typeof r!=='object'||typeof r.setKey!=='string'||r.setKey.length>100||
      !finite(r.ambient,0,1)||!r.lamps||typeof r.lamps!=='object'||Array.isArray(r.lamps))return false;
    return Object.entries(r.lamps).every(([id,l])=>l&&l.id===id&&scene.lights.some(base=>base.id===id)&&
      typeof l.name==='string'&&l.name.length<=180&&Object.hasOwn(scope.JJPrevis.labels.lights,l.kind)&&/^#[\da-f]{6}$/i.test(l.color)&&
      ['x','y','z','aimX','aimY','aimZ'].every(k=>finite(l[k],-360,360))&&finite(l.power,0,8)&&
      ['emitWidth','emitHeight'].every(k=>l[k]===undefined||finite(l[k],.1,12))&&
      (l.angle===undefined||finite(l.angle,1,360))&&(l.softness===undefined||finite(l.softness,0,1))&&
      (l.aimTarget===undefined||typeof l.aimTarget==='string'&&l.aimTarget.length<=100));
  }
  function roleSlots(scene){
    const pool=scene.lights,used=new Set();
    const slots=roles.map(kind=>{
      const l=pool.find(o=>o.kind===kind&&!o.localOnly&&!used.has(o.id));
      if(l)used.add(l.id);return l;
    });
    return slots.map((l,i)=>{
      if(l)return l;
      if(scope.JJPrevis.templateCount(pool,'lights')<6){l=scope.JJPrevis.light(roles[i]);pool.push(l);}
      else l=pool.find(o=>!scope.JJPrevis.projectObject(o,'lights')&&!used.has(o.id));
      if(l)used.add(l.id);return l;
    });
  }
  function prepareSlots(scene,shot){
    return roleSlots(scene).map(base=>{
      if(!base)return null;
      shot.lighting.lamps[base.id]??=snapshot(base);
      return lamp(scene,shot,base);
    });
  }
  function anchor(scene,shot){
    const T=scope.JJFilmTimeline,actors=scene.actors||[],target=actors.find(a=>a.id===shot.target);
    const points=actors.map(a=>({a,pose:T.endpoints(scene,shot,a)?.start})).filter(p=>p.pose?.visible!==false&&p.pose);
    const subjects=target&&points.some(p=>p.a===target)?points.filter(p=>p.a===target):points;
    if(!subjects.length)return {x:shot.aimX||0,y:shot.aimY??1,z:shot.aimZ||0};
    const center={x:0,y:0,z:0};
    for(const {a,pose} of subjects){center.x+=pose.x;center.z+=pose.z;center.y+=(pose.y||0)+(scope.JJSets.heights[a.model]||1.7)*.67;}
    for(const k of Object.keys(center))center[k]/=subjects.length;
    return center;
  }
  function cues(text){
    // Prefer an explicit lighting field over directions embedded in the cast's blocking.
    const field=text.match(/(?:^|[\s|｜，,；;。])(?:灯光|布光|光线|照明)\s*[:：]\s*([^\n|｜；;]+)/u);
    const t=(field?field[1]+' '+text.replace(field[0],''):text).replace(/(?:不要|不用|避免|禁用|去掉)(?:任何|使用)?(?:冷色|暖色|冷|暖|正上方|左侧|右侧|顶|逆|顺|硬|柔|侧|窗|蓝|红){1,3}(?:光|灯)/g,'');
    const has=re=>re.test(t),night=has(/深夜|午夜|夜间|夜晚|夜景|夜色|夜幕|入夜|(?:内景|外景|站台|街道)[· /／・-]*夜(?:[， ,｜|。；;\n]|$)|(?:^|[\s｜|·])夜(?:$|[，,。；;｜|\s])/);
    const dusk=has(/日落|夕阳|落日|黄昏|傍晚|日出|晨曦/);
    const day=has(/白天|日间|白昼|正午|晨光|清晨|日景|晴天|阴天/);
    const warm=has(/暖色|暖[黄白橙金]?光|暖[黄白橙金]|暖(?:主|补|辅|窗|侧|顶|逆|轮廓)光|琥珀色?|金色光/);
    const cold=has(/冷色|冷[蓝白]?光|冷[蓝白]|冷(?:主|补|辅|窗|侧|顶|逆|轮廓)光|蓝光|青蓝/);
    const types=[['area',/柔光箱|面光源|矩形灯|柔光板|窗(?:边|侧|外)?[冷暖黄白蓝柔侧]{0,2}光|窗边(?:透|照|打|射)?光|窗(?:户|外)?(?:透|投|照|射)进/],
      ['tube',/灯管|条形灯|条形光|长条灯|洗墙灯|荧光灯|日光灯/],['point',/点光源|灯泡|烛光|蜡烛|台灯|路灯|篝火/],
      ['spot',/聚光|追光|聚束/],['sun',/平行(?:日)?光|阳光|直射日光|太阳光|月光/],['rim',/轮廓光/]];
    const kind=types.find(([,r])=>has(r))?.[0];
    function from(side){return new RegExp('(?:'+side+'(?:手)?(?:侧|边|方|前|后)?(?:的|偏|上|方|色|柔|冷|暖|白|蓝|黄|逆|顺|顶|主|补|辅|窗|侧){0,5}(?:光|灯|窗)|(?:光|灯|窗)[从在向需打位于设的由]{1,3}'+side+'(?:侧|边|方)|从'+side+'(?:侧|边|方)?(?:照|射|打|透))').test(t);}
    const top=has(/顶光|顶灯|顶置|正上方(?:打|照|来|的)?光|从(?:正)?上方照/);
    const back=has(/逆光|背光|轮廓光|背后打光/),front=has(/顺光|正面光|正面打光|前光/);
    const off=has(/全黑|关掉所有灯|灯(?:光)?全(?:部)?[灭关]|全场熄灯|无任何光源/);
    const side=from('右')?1:from('左')?-1:0,soft=has(/柔光|软光|漫射|散射/),hard=has(/硬光|硬边|硬影|直射/);
    const swatch=t.match(/#[0-9a-f]{6}\b/i)?.[0]||[['#ff6b68',/红(?:色)?(?:灯|光)|红色顶光/],['#99e5ac',/绿(?:色)?(?:灯|光)/],
      ['#cfacff',/紫(?:色)?(?:灯|光)/],['#81e4e0',/青(?:色)?(?:灯|光)/],['#ffce80',/橙(?:色)?(?:灯|光)/]].find(([,re])=>has(re))?.[0];
    return {night,dusk,day,warm,cold,swatch,kind,side,top,back,front,off,soft,hard,any:!!(night||dusk||day||warm||cold||swatch||kind||side||top||back||front||off||soft||hard)};
  }
  function stage(scene,shot,{setKey,text='',previousShot}={}){
    const key=(setKey||scope.JJSets.knownSet(shot.block?.place||'')||previousShot?.lighting?.setKey||'room').slice(0,100);
    const directions=String(text).replace(/(?:对白|台词|台詞|旁白|[\u4e00-\u9fff]{1,8})\s*[:：]\s*[“「]([^”」\n]*)[”」]/g,(all,words)=>
      /^(?:灯光|光线|布光|照明)\s*[:：]/.test(all)?words:'');
    const parts=directions.split(/[，,；;。\n｜|、＋+]/);
    const auxiliary=parts.filter(s=>/补光|补灯|辅灯/.test(s)&&!/主(?:光|灯)/.test(s));
    const rim=parts.filter(s=>/轮廓(?:光|灯)/.test(s)&&!/主(?:光|灯)/.test(s));
    const primary=parts.filter(s=>!auxiliary.includes(s)&&!rim.includes(s)).join('，');
    const q=cues(primary),previous=previousShot?.lighting;
    const period=q.night?'night':q.dusk?'dusk':q.day?'day':'';
    const index=scene.shots.indexOf(shot),earlier=index>=0?scene.shots.slice(0,index):[];
    const last=previous?.setKey===key?previous:earlier.reverse().find(s=>s.lighting?.setKey===key&&(!period||s.lighting.period===period))?.lighting;
    const directed=q.warm||q.cold||q.swatch||q.kind||q.side||q.top||q.back||q.front||q.off||q.soft||q.hard||
      /(?:照向|照在|照着|强度|亮度|打在|瞄准)/.test(primary);
    if(last&&(!period||last.period===period)&&!directed&&!auxiliary.length&&!rim.length){
      shot.lighting=clone(last);return shot.lighting;
    }
    let [kind,side,height,depth,color,fill]=schemes[key]||schemes.room;
    if(q.night){fill=.095;color='#adceff';if(kind==='sun'&&!q.kind){kind='spot';height=3.5;}}
    if(q.dusk){fill=.17;color='#ffc08a';if(kind==='sun')height=1.2;}
    if(q.day){fill=Math.max(fill,.33);if(q.kind==='sun')color='#fff2d7';}
    if(q.warm)color='#ffcb8f';else if(q.cold)color='#aed0ff';
    if(q.swatch)color=q.swatch;
    kind=q.kind||kind;
    const center=anchor(scene,shot),basis={x:shot.aimX-shot.x,z:shot.aimZ-shot.z};
    const norm=Math.hypot(basis.x,basis.z)||1,rx=basis.z/norm,rz=-basis.x/norm;
    if(q.top){side=q.side*.85;depth=0;height=Math.max(3.4,height);}
    else if(q.side)side=q.side*Math.max(1.75,Math.abs(side));
    if(q.back)depth=2.2;if(q.front)depth=-2;
    let x=side,z=depth;
    if(q.side||q.back||q.front){x=side*rx+depth*basis.x/norm;z=side*rz+depth*basis.z/norm;}
    shot.lighting={setKey:key,period:period||last?.period||'',ambient:q.off?0:fill,lamps:{}};
    const pos=(l,vals)=>{if(!l||l.locked)return;Object.assign(l,vals,{aimX:center.x,aimY:center.y,aimZ:center.z});delete l.aimTarget;};
    const [main,bounce,edge]=prepareSlots(scene,shot);
    const mainPower=q.off?0:q.night?1.45:1.8;
    pos(main,{kind,x:center.x+x,y:Math.max(.18,center.y+height),z:center.z+z,power:mainPower,color,angle:q.hard?52:78,
      softness:q.hard ? .16 : q.soft ? .85 : .58,...(kind==='area'?{emitWidth:q.hard ? .52 : 1.8,emitHeight:q.hard ? .35 : 1.22}:kind==='tube'?{emitWidth:2.4}:{})});
    pos(bounce,{kind:'fill',x:center.x+(x<0?1.8:-1.8),y:center.y+1.1,z:center.z-1.6,color:q.night||q.warm||q.dusk?cool:white,
      power:q.off?0:q.night ? .28 : .53,angle:108,softness:.8});
    pos(edge,{kind:'rim',x:center.x+(x<0?1.35:-1.35),y:center.y+1.85,z:center.z+2.35,color:q.night?'#d4e5ff':'#fff0d8',
      power:q.off?0:q.night ? .61 : .47,angle:60,softness:.53});
    function customize(light,section){
      if(!light||light.locked||!section)return;
      const cue=cues(section);
      if(cue.swatch||cue.warm||cue.cold)light.color=cue.swatch||(cue.warm?'#ffcb8f':'#aed0ff');
      if(cue.kind&&cue.kind!=='rim')scope.JJOptics.changeLamp(light,cue.kind,scope.JJPrevis.labels.lights);
      if(cue.side){light.x=center.x+rx*cue.side*2.2;light.z=center.z+rz*cue.side*2.2;}
      if(cue.top){light.x=center.x;light.z=center.z;light.y=center.y+3.6;}
      if(cue.soft||cue.hard)light.softness=cue.hard ? .16 : .85;
      if(/关闭|熄灭|不用|去掉/.test(section))light.power=0;
      const strength=section.match(/(?:强度|亮度)\s*[:：为]?\s*(\d+(?:\.\d+)?)/);
      if(strength)light.power=Math.min(3,Number(strength[1]));
      const target=section.match(/(?:照向|照在|照着|打向|打在|瞄准|追随)\s*([^\s，。；;｜|]+)/);
      if(target)for(const owner of [...scene.actors,...scene.props]){
        const names=[owner.name,...(scene.bindings?.rows||[]).filter(r=>r.owner===owner.id&&r.label).map(r=>r.label.split('||')[0].trim())];
        if(names.some(n=>n&&target[1].startsWith(n))){light.aimTarget=owner.id;break;}
      }
    }
    // Main position already incorporates the named side/front/back as a pair.
    if(main&&!main.locked){
      const strength=primary.match(/(?:强度|亮度)\s*[:：为]?\s*(\d+(?:\.\d+)?)/);
      if(strength)main.power=Math.min(3,Number(strength[1]));
      const target=primary.match(/(?:照向|照在|照着|打向|打在|瞄准)\s*([^\s，。；;｜|]+)/);
      if(target)customize(main,'照向'+target[1]);
    }
    customize(bounce,auxiliary.join('，'));customize(edge,rim.join('，'));
    // A locked additional fixture is still part of its set even when it is not a generated role.
    for(const base of scene.lights)if((base.locked||scope.JJPrevis.projectObject(base,'lights'))&&!shot.lighting.lamps[base.id])
      shot.lighting.lamps[base.id]=snapshot(previous?.lamps[base.id]||base);
    return shot.lighting;
  }
  function add(scene,shot,value){
    const used=scope.JJPrevis.templateCount(scene.lights,'lights');
    if(!shot.lighting){if(used>=6)return false;scene.lights.push(value);return value;}
    let slot;
    if(used<6){slot={...value,localOnly:true};scene.lights.push(slot);}
    else slot=scene.lights.find(l=>!scope.JJPrevis.projectObject(l,'lights')&&!l.locked&&l.kind===value.kind&&!shot.lighting.lamps[l.id]&&!scene.bindings?.rows?.some(r=>r.owner===l.id));
    if(!slot)return false;
    value.id=slot.id;shot.lighting.lamps[slot.id]=snapshot(value);return value;
  }
  function remove(scene,shot,id){
    if(!shot.lighting)return false;
    delete shot.lighting.lamps[id];
    scope.JJMotion?.clear(shot,'lights',id);
    const used=scene.shots.some(s=>s.lighting?Object.hasOwn(s.lighting.lamps,id):scene.lights.some(l=>l.id===id&&!l.localOnly));
    if(!used)scene.lights=scene.lights.filter(l=>l.id!==id);
    if(scene.bindings?.rows)scene.bindings.rows=scene.bindings.rows.filter(r=>r.owner!==id||used&&r.shotId!==shot.id);
    return true;
  }
  function dropTarget(scene,id){
    for(const shot of scene.shots)for(const l of Object.values(shot.lighting?.lamps||{}))if(l.aimTarget===id)delete l.aimTarget;
  }
  scope.JJShotLighting=Object.freeze({stage,view,list,lamp,ambient,valid,prepareSlots,add,remove,dropTarget,snapshot});
})(globalThis);
