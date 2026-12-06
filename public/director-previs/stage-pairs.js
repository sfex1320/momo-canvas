/* 同镜的双人或人畜表演。记录归属镜头，采样只产生当前帧的姿态，原始走位仍可单独编辑。 */
(function(scope){
  'use strict';
  const library=scope.JJSets;
  const actions={
    seatTogether:{label:'并排落座',group:'人与布景',type:'sharedSeat',words:/并排落座|并排坐(?:在|到|下)/,cn:'两人分别坐在同一座位两侧',en:'sit side by side on'},
    conversation:{label:'三人围谈',group:'人物之间',type:'trio',words:/三人围谈|三人围站/,cn:'三人围成三角，相向交谈',en:'stand in a triangle facing one another'},
    display:{label:'持剑展示',group:'人与道具',type:'display',words:/持剑展示|执剑亮相/,cn:'手持道具剑，在身侧静置展示',en:'holds the prop sword for display'},
    tabletop:{label:'摆到台面',group:'道具之间',type:'tabletop',words:/摆到台面|放到桌上/,cn:'将道具平稳放在支撑台面中央',en:'rests on'},
    hug:{label:'拥抱',group:'人物之间',type:'human',words:/拥抱|相拥/,cn:'两人面对面走近，环臂拥抱，再松开',en:'approach face to face, embrace and release'},
    seat:{label:'坐下',group:'人与布景',type:'seat',words:/坐到|坐在|落座/,cn:'移到座位前，转身坐下',en:'turns and sits on'},
    carry:{label:'提起随行',group:'人与道具',type:'carry',words:/提起|提着/,cn:'伸手握住提手，把道具提到身体一侧随行',en:'takes the handle and carries'},
    lean:{label:'扶靠',group:'人与布景',type:'support',words:/扶靠|倚靠|扶着/,cn:'侧身靠近支撑物，伸手扶稳',en:'leans against'},
    pet:{label:'抚摸回应',group:'人与动物',type:'mixed',words:/抚摸|摸摸|摸(?:小|狗|猫|马|鹿|兔|鸟|它)|轻抚|撸猫|撸狗/,cn:'伸手轻抚，动物抬头回应',en:'reaches to stroke the animal as it lifts its head'},
    offer:{label:'伸手让它闻',group:'人与动物',type:'mixed',words:/闻手|嗅闻|让.{0,3}闻|伸手喂|喂食|投喂|喂(?:猫|狗|兔|马|鹿|鸟)/,cn:'摊手靠近鼻端，动物探头嗅闻',en:'offers an open hand and the animal leans forward to sniff'},
    recall:{label:'招手唤近',group:'人与动物',type:'mixed',words:/召唤|唤来|唤近|唤回|叫过来|招呼.{0,4}过来/,cn:'招手，动物走近后抬头看向对方',en:'beckons as the animal approaches and looks up'},
    greet:{label:'招手与回礼',group:'人物之间',type:'human',words:/挥手|招手|打招呼|回礼/,cn:'先举手招呼，对方随后抬手回应',en:'waves first and receives a delayed wave in reply'},
    handshake:{label:'相互握手',group:'人物之间',type:'human',words:/握手|伸手相握/,cn:'面对面伸出右手，在两人之间相握后放开',en:'extend their right hands to meet between them, then release'},
    bow:{label:'鞠躬与点头',group:'人物之间',type:'human',words:/鞠躬|作揖|致意|点头回应/,cn:'先俯身致意，对方点头回礼',en:'bows from the waist as the partner responds with a nod'},
    nuzzle:{label:'相互嗅闻',group:'动物之间',type:'animal',words:/相互嗅|互相嗅|互相蹭|相互蹭|蹭鼻/,cn:'两只动物相向探头靠近，再各自抬头',en:'turn to each other, bring their noses together, and lift their heads'}
  };
  const clip=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const smooth=(a,b,x)=>{const t=clip((x-a)/(b-a));return t*t*(3-2*t);};
  const envelope=(x,a,b,c,d)=>smooth(a,b,x)*(1-smooth(c,d,x));
  const round=n=>Number(n.toFixed(6)),rad=Math.PI/180;
  const animal=a=>library.isAnimal(a?.model);
  const actor=o=>o&&!o.kind;
  const objects=scene=>[...scene.actors,...scene.props];
  const propTypes={
    display:o=>['stageSword','stageDagger'].includes(o.kind),
    seat:o=>['chair','bench','sofa','bed','stool'].includes(o.kind)||/椅|沙发|长凳/.test(o.name),
    carry:o=>['birdcage','cage','bag','basket','suitcase','roadcase','bucket'].includes(o.kind)||/鸟笼|提篮|提包|手提箱|水桶/.test(o.name),
    support:o=>['table','wall','counter','pillar','shelf','railing'].includes(o.kind)||/桌|墙|柜台|柱|扶栏/.test(o.name)
  };
  const propAction=type=>Object.hasOwn(propTypes,type);
  function exposure(scene,span,participants,from=0,to=1){
    const start=span.startFrame+from*span.frames,end=span.startFrame+to*span.frames;
    const boundaries=new Set([start,end]);
    const timeline=scope.MomoStageTimeline;
    if(!scene.stageTracks||!timeline)return [[from,to]];
    for(const lane of timeline.lanes(scene))for(const clip of lane.clips){
      if(!participants.some(p=>p.id===clip.ref))continue;
      if(clip.from>start&&clip.from<end)boundaries.add(clip.from);
      if(clip.to>start&&clip.to<end)boundaries.add(clip.to);
    }
    const cuts=[...boundaries].sort((a,b)=>a-b),ranges=[];
    for(let i=1;i<cuts.length;i++){
      const t=(cuts[i-1]+cuts[i])/48;
      if(participants.every(p=>timeline.gate(scene,actor(p)?'actors':'props',p.id,t))){
        const a=(cuts[i-1]-span.startFrame)/span.frames,b=(cuts[i]-span.startFrame)/span.frames;
        if(ranges.length&&ranges.at(-1)[1]===a)ranges.at(-1)[1]=b;else ranges.push([a,b]);
      }
    }
    return ranges;
  }
  const members=e=>[e.actor,e.target,e.third].filter(Boolean);
  const wideSeat=o=>o&&['sofa','bench','bed'].includes(o.kind)&&(o.w||0)*(o.stageScale?.[0]||1)>=1.15;
  const portable=o=>!actor(o)&&Math.max(o.w||0,o.d||0)<=.8&&(o.h||0)<=1.2;
  const desk=o=>['table','counter','drawers','roadcase','stageCrate','stool'].includes(o?.kind);
  function fits(kind,a,b,c){
    if(!a||!b||a.id===b.id||!Object.hasOwn(actions,kind))return false;
    const type=actions[kind].type;
    if(type==='sharedSeat'){
      const group=[a,b,c];return !!c&&new Set(group.map(o=>o.id)).size===3&&group.filter(o=>actor(o)&&!animal(o)).length===2&&group.some(wideSeat);
    }
    if(type==='trio')return !!c&&new Set([a.id,b.id,c.id]).size===3&&[a,b,c].every(o=>actor(o)&&!animal(o));
    if(c)return false;
    if(type==='tabletop')return !actor(a)&&!actor(b)&&((portable(a)&&desk(b))||(portable(b)&&desk(a)));
    if(propAction(type)){
      const human=actor(a)?a:b,prop=human===a?b:a;
      return actor(human)&&!animal(human)&&!actor(prop)&&propTypes[type](prop);
    }
    if(!actor(a)||!actor(b))return false;
    return type==='mixed'?animal(a)!==animal(b):type==='animal'?animal(a)&&animal(b):!animal(a)&&!animal(b);
  }
  function recognize(text,scene){
    const match=Object.entries(actions).find(([,s])=>s.words.test(text));if(!match)return null;
    const [kind,entry]=match,at=text.search(entry.words),mentioned=library.mentions(text,library.people);
    const recent=(side,r)=>side==='before'?(r.at<at?at-r.end:9999+r.at-at):(r.at>=at?r.at-at:9999+at-r.end);
    const ranked=side=>(propAction(entry.type)||entry.type==='tabletop'?objects(scene):[...scene.actors]).sort((a,b)=>{
      const distance=o=>Math.min(1e5,...mentioned.filter(r=>!r.negative&&r.id===o.model).map(r=>recent(side,r)));return distance(a)-distance(b);
    });
    if(entry.type==='sharedSeat'){
      const [actor,target]=scene.actors.filter(o=>!animal(o)),third=scene.props.find(wideSeat);
      return actor&&target&&third?{ok:true,kind,actor,target,third}:{ok:false,message:'并排落座需要两位人物和一个双人座位。'};
    }
    if(entry.type==='trio'){
      const [actor,target,third]=scene.actors.filter(o=>!animal(o));
      return third?{ok:true,kind,actor,target,third}:{ok:false,message:'三人围谈需要三位人物。'};
    }
    for(const a of ranked('before'))for(const b of ranked('after'))if(fits(kind,a,b)){
      const reverse=entry.type==='mixed'&&animal(a)||propAction(entry.type)&&!actor(a)||entry.type==='tabletop'&&desk(a)&&portable(b);
      return {ok:true,kind,actor:reverse?b:a,target:reverse?a:b};
    }
    return {ok:false,message:'排「'+entry.label+'」需要'+({mixed:'一位人物和一只动物',human:'两位人物',animal:'两只动物',seat:'一位人物和座位',carry:'一位人物和可提携道具',support:'一位人物和可扶靠的布景',display:'一位人物和道具剑',tabletop:'一个小道具和台面'})[entry.type]+'。'};
  }
  function valid(scene,shot){
    if(!Object.hasOwn(shot,'interactions'))return true;
    if(!Array.isArray(shot.interactions)||shot.interactions.length>24)return false;
    const ids=new Set(),cast=new Map(objects(scene).map(a=>[a.id,a]));
    return shot.interactions.every(e=>{
      if(!e||typeof e.id!=='string'||e.id.length>100||!e.id||['__proto__','prototype','constructor'].includes(e.id)||ids.has(e.id)||((e.third!==undefined&&!cast.has(e.third))||!fits(e.kind,cast.get(e.actor),cast.get(e.target),cast.get(e.third))))return false;
      if(e.kind==='seatTogether'&&!wideSeat(cast.get(e.third)))return false;
      if(e.kind==='tabletop'&&(!portable(cast.get(e.actor))||!desk(cast.get(e.target))))return false;
      if(actions[e.kind].type==='mixed'&&animal(cast.get(e.actor)))return false;
      if(propAction(actions[e.kind].type)&&!actor(cast.get(e.actor)))return false;
      if(![e.from,e.to,e.phaseFrom??0,e.phaseTo??1].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||e.to<=e.from||(e.phaseFrom??0)>=(e.phaseTo??1)||typeof e.arrange!=='boolean'||Object.hasOwn(e,'lower')&&typeof e.lower!=='boolean')return false;
      if(shot.interactions.some(p=>p!==e&&p&&p.from<e.to-1e-8&&p.to>e.from+1e-8&&members(p).some(id=>members(e).includes(id))))return false;
      ids.add(e.id);return true;
    });
  }
  function setInteraction(scene,shot,opts){
    const fail=message=>({ok:false,message});
    const T=scope.JJFilmTimeline,bounds=T.bounds(scene,shot);if(!bounds)return fail('先选择本镜。');
    const candidates=objects(scene);
    let a=candidates.find(p=>p.id===opts.actor),b=candidates.find(p=>p.id===opts.target);
    let c=candidates.find(p=>p.id===opts.third);
    const participants=[a,b,c].filter(Boolean);
    if((opts.third&&!c)||!fits(opts.kind,a,b,c))return fail('所选对象不支持这项互动。');
    const old=opts.id&&shot.interactions?.find(e=>e.id===opts.id);
    if(opts.id&&!old)return fail('这条互动已经移除。');
    if(shot.locked||participants.some(p=>p.locked)||old&&candidates.some(p=>p.locked&&members(old).includes(p.id)))return fail('先解锁本镜和参与对象。');
    if(opts.kind==='seatTogether'){[a,b]=participants.filter(actor);c=participants.find(wideSeat);}
    if(actions[opts.kind].type==='mixed'&&animal(a)||propAction(actions[opts.kind].type)&&!actor(a)||opts.kind==='tabletop'&&desk(a)&&portable(b))[a,b]=[b,a];
    if(!Number.isFinite(opts.from)||!Number.isFinite(opts.to)||opts.from<0||opts.to>bounds.frames/24+.00051||opts.from>=opts.to)return fail('起止时间须在本镜内，结束时间大于开始时间。');
    const fromFrame=Math.round(opts.from*24),toFrame=Math.round(opts.to*24);
    if(toFrame<=fromFrame)return fail('至少保留一帧。');
    if(!exposure(scene,bounds,participants,fromFrame/bounds.frames,toFrame/bounds.frames).length)return fail('参与对象须在这段时间同时出场。');
    if(participants.some(p=>T.endpoints(scene,shot,p)?.start.visible===false))return fail('先让参与对象在本镜出镜。');
    if(!old&&(shot.interactions?.length||0)>=24)return fail('每镜最多 24 组互动。');
    const e={id:old?.id||scope.JJPrevis.uid('pair'),kind:opts.kind,actor:a.id,target:b.id,...(c?{third:c.id}:{}),arrange:opts.arrange!==false,...(opts.lower?{lower:true}:{}),from:fromFrame/bounds.frames,to:toFrame/bounds.frames};
    if(shot.interactions?.some(row=>row!==old&&row.from<e.to-1e-8&&row.to>e.from+1e-8&&members(row).some(id=>members(e).includes(id))))return fail('这段时间里已有同一角色的互动，请错开时间或修改原条目。');
    if(old)shot.interactions[shot.interactions.indexOf(old)]=e;else (shot.interactions??=[]).push(e);
    shot.interactions.sort((p,q)=>p.from-q.from);
    return {ok:true,message:'已排入「'+actions[e.kind].label+'」。',time:bounds.start+(fromFrame+Math.floor((toFrame-fromFrame)*.5))/24,id:e.id};
  }
  function removeInteraction(scene,shot,id){
    const old=shot.interactions?.find(e=>e.id===id);
    if(!old)return {ok:false,message:'没有找到这条互动。'};
    if(shot.locked||objects(scene).some(a=>a.locked&&members(old).includes(a.id)))return {ok:false,message:'先解锁本镜和参与者。'};
    shot.interactions=shot.interactions.filter(e=>e!==old);if(!shot.interactions.length)delete shot.interactions;
    return {ok:true,message:'已移除这条互动。'};
  }
  function modelChangeIssue(scene,actor,model){
    if(!Object.hasOwn(library.people,model))return '未知的白模角色。';
    const substitute={...actor,model},find=id=>id===actor.id?substitute:objects(scene).find(a=>a.id===id);
    for(const shot of scene.shots)for(const e of shot.interactions||[]){
      if(!members(e).includes(actor.id))continue;
      if(!fits(e.kind,find(e.actor),find(e.target),find(e.third)))return '先移除「'+shot.name+'」里的「'+actions[e.kind].label+'」，再更换角色类型。';
    }
    return '';
  }
  function dropActor(scene,id){for(const s of scene.shots)if(s.interactions){s.interactions=s.interactions.filter(e=>!members(e).includes(id));if(!s.interactions.length)delete s.interactions;}}
  // Preserve the exact phase when a shot is cut during a reach or a return.
  function section(rows,lo,hi){return (rows||[]).flatMap(e=>{
    const start=Math.max(e.from,lo),end=Math.min(e.to,hi);if(end<=start)return [];
    const phase=t=>lerp(e.phaseFrom??0,e.phaseTo??1,(t-e.from)/(e.to-e.from));
    return [{...e,from:(start-lo)/(hi-lo),to:(end-lo)/(hi-lo),phaseFrom:clip(phase(start)),phaseTo:clip(phase(end))}];
  });}
  const modelHeight=a=>a.height||library.heights[a.model]||1.75;
  // Neutral muzzle and forehead positions in world metres. Custom height scales these anchors together with the rig.
  const front={dog:[.34,.47],cat:[.165,.211],rabbit:[.116,.188],horse:[.64,1.02],deer:[.39,.64],bird:[.066,.146]};
  const top={dog:[.94,.82],cat:[.93,.83],rabbit:[.70,.51],horse:[.92,.81],deer:[.77,.69],bird:[.85,.72]};
  const frontOf=(a,offered=false)=>(front[a.model]?.[offered?1:0]||.1)*modelHeight(a)/(library.heights[a.model]||1.75);
  function directions(a,b){
    const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
    return d<.0001?[1,0,0]:[dx/d,dz/d,d];
  }
  function face(from,target,w){const d=((target-from+540)%360+360)%360-180;return from+d*w;}
  function applyPose(scene,span,state,getBase){
    const entries=span.shot.interactions;if(!entries?.length||state.visible===false)return state;
    const u=span.u;let e=entries.find(e=>u>=e.from&&u<e.to&&members(e).includes(state.id));
    if(!e)return state;
    let seatSide=0;
    if(e.kind==='seatTogether'){
      if(state.id===e.third)return state;
      const companion=scene.actors.find(o=>o.id===(e.actor===state.id?e.target:e.actor));
      if(!companion||getBase(companion).visible===false||scene.stageTracks&&!scope.MomoStageTimeline.gate(scene,'actors',companion.id,span.start+span.local))return state;
      seatSide=e.actor===state.id?-1:1;
      e={...e,kind:'seat',actor:state.id,target:e.third};
    }
    if(e.kind==='conversation'){
      const people=members(e).map(id=>objects(scene).find(o=>o.id===id));
      if(people.some(o=>!o||scene.stageTracks&&!scope.MomoStageTimeline.gate(scene,'actors',o.id,span.start+span.local)))return state;
      const seats=people.map(getBase);
      if(seats.some(o=>o.visible===false))return state;
      const x=seats.reduce((n,o)=>n+o.x/3,0),z=seats.reduce((n,o)=>n+o.z/3,0);
      const origin=seats[0],start=Math.atan2(origin.x-x,origin.z-z);
      const index=people.findIndex(o=>o.id===state.id);
      const angle=start+index*Math.PI*2/3,radius=Math.max(...seats.map(modelHeight))*.47;
      const ox=e.arrange?x+Math.sin(angle)*radius:state.x,oz=e.arrange?z+Math.cos(angle)*radius:state.z;
      const phase=lerp(e.phaseFrom??0,e.phaseTo??1,(u-e.from)/(e.to-e.from)),w=envelope(phase,0,.24,.83,1);
      return {...state,x:lerp(state.x,ox,w),z:lerp(state.z,oz,w),yaw:face(state.yaw||0,Math.atan2(x-ox,z-oz)/rad,w)};
    }
    const isA=state.id===e.actor,other=objects(scene).find(a=>a.id===(isA?e.target:e.actor));
    if(!other)return state;const peer=getBase(other);if(peer.visible===false)return state;
    if(scene.stageTracks&&[state,other].some(p=>!scope.MomoStageTimeline.gate(scene,actor(p)?'actors':'props',p.id,span.start+span.local)))return state;
    const a=isA?state:peer,b=isA?peer:state;
    const p=lerp(e.phaseFrom??0,e.phaseTo??1,clip((u-e.from)/(e.to-e.from)));
    const near=envelope(p,0,.31,.74,1),reach=envelope(p,.18,.42,.65,.88);
    if(near<=0&&reach<=0)return state;
    const [dx,dz,dist]=directions(a,b),yaw=Math.atan2(dx,dz)/rad;
    const ha=modelHeight(a),hb=modelHeight(b);
    if(e.kind==='tabletop'){
      if(!isA)return state;
      return {...a,x:lerp(a.x,b.x,near),z:lerp(a.z,b.z,near),y:lerp(a.y||0,(b.y||0)+(b.h||0)*(b.stageScale?.[1]||1),near)};
    }
    if(propAction(actions[e.kind].type)){
      const shape=b.stageScale||[1,1,1],height=(b.h||.5)*shape[1],depth=(b.d||.4)*shape[2];
      if(e.kind==='carry'||e.kind==='display'){
        const heading=(a.yaw||0)*rad,side=ha*.22;
        const hand={x:a.x+Math.cos(heading)*side,y:(a.y||0)+ha*.49,z:a.z-Math.sin(heading)*side};
        // The downloaded sword stands upright; the centre of its grip is 14% above its base.
        const grip=e.kind==='display'?height*.14:height;
        if(!isA)return {...b,...(e.kind==='display'?{yaw:face(b.yaw||0,a.yaw||0,reach)}:{}),x:lerp(b.x,hand.x,reach),y:lerp(b.y||0,hand.y-grip,reach),z:lerp(b.z,hand.z,reach)};
        return {...a,rig:{...a.rig,elbowR:12*reach},reach:{x:lerp(b.x,hand.x,reach),y:lerp((b.y||0)+grip,hand.y,reach),z:lerp(b.z,hand.z,reach),w:near}};
      }
      if(!isA)return state;
      const seated=e.kind==='seat',gap=seated?0:Math.min(.7,depth*.5+ha*.18);
      // Catalog furniture faces glTF +Z, while performers receive a half-turn when loaded.
      const seatAngle=(b.yaw||0)+180,frontOffset=seated?depth*(b.kind==='bed'?.32:.1):0;
      const offset=seatSide*Math.min((b.w||1)*shape[0]*.24,.53);
      const destX=b.x-dx*gap+Math.sin(seatAngle*rad)*frontOffset+Math.cos(seatAngle*rad)*offset;
      const destZ=b.z-dz*gap+Math.cos(seatAngle*rad)*frontOffset-Math.sin(seatAngle*rad)*offset;
      const x=e.arrange?lerp(a.x,destX,near):a.x,z=e.arrange?lerp(a.z,destZ,near):a.z;
      const result={...a,rig:{...a.rig},x,z,yaw:face(a.yaw||0,seated?seatAngle:yaw,near)};
      if(seated&&near>.65){
        result.pose='sit';
        const seatY=(b.y||0)+height*({sofa:.43,chair:.51,bench:.51,bed:.59,stool:1}[b.kind]??.5);
        const floor=scene.groundY||0,drop=floor+ha*.26-seatY;
        result.y=Math.max(floor,seatY-ha*.26);
        // On a low cushion the feet move forward while the pelvis settles; never push the soles through the floor.
        if(drop>0){
          const shinAngle=Math.acos(clip(Math.cos(3*rad)-drop/(ha*.272),0,1))/rad;
          result.rig.kneeL=result.rig.kneeR=-3-shinAngle;
        }
        result.rig.armL=result.rig.armR=-14;
        result.rig.elbowL=result.rig.elbowR=3;
      }
      else if(!seated){result.rig.lean=14*reach;result.reach={x:b.x-dx*depth*.45,y:(b.y||0)+Math.min(ha*.65,height),z:b.z-dz*depth*.45,w:reach};}
      return result;
    }
    const spacing=({hug:(ha+hb)*.085,pet:frontOf(b)+ha*.16,offer:frontOf(b,true)+ha*.19,recall:.66+frontOf(b),handshake:(ha+hb)*.18,greet:1.28,bow:1.32,nuzzle:frontOf(a,true)+frontOf(b,true)})[e.kind];
    const travel=e.arrange?clip((dist-spacing)*near,-1.3,10):0;
    const moverB=e.kind==='recall',ax=a.x+(moverB?0:dx*travel),az=a.z+(moverB?0:dz*travel),bx=b.x-(moverB?dx*travel:0),bz=b.z-(moverB?dz*travel:0);
    const pose={...state,rig:{...state.rig},x:isA?ax:bx,z:isA?az:bz,yaw:face(state.yaw||0,isA?yaw:yaw+180,near)};
    if(e.arrange&&Math.abs(dist-spacing)>.18&&(moverB?!isA:isA)&&near>.02&&near<.96)pose.pose='walk';
    const rig=pose.rig,add=(key,v)=>{rig[key]=(rig[key]||0)+v;};
    if(e.kind==='greet'||e.kind==='recall'){
      const wave=envelope(p,isA?.04:.35,isA?.29:.56,isA?.57:.74,isA?.84:.97);
      if(e.kind==='recall'&&!isA){add('headPitch',-20*reach);pose.pose=e.arrange&&dist>spacing+.08&&(p<.31||p>.74)?'walk':pose.pose;}
      else {add('armR',85*wave);add('elbowR',(52+12*Math.sin(p*20))*wave);add('headYaw',(isA?-7:6)*wave);}
    }else if(e.kind==='bow'){const w=isA?envelope(p,.08,.37,.50,.78):envelope(p,.44,.64,.69,.92);add(isA?'lean':'headPitch',isA?34*w:22*w);}
    else if(e.kind==='nuzzle'){add('headPitch',15*reach);add('headYaw',(isA?6:-6)*reach);}
    else if(actions[e.kind].type==='mixed'){
      const offer=e.kind==='offer',yHead=(b.y||0)+hb*top[b.model][offer?1:0];
      const lowerNeck=['horse','deer'].includes(b.model)?clip(yHead-((a.y||0)+ha*.97),0,hb*.31)*near:0;
      const yTarget=yHead-lowerNeck;
      if(isA){
        const crouch=Math.max(e.lower?.68:0,clip(((a.y||0)+ha*.82-yTarget-ha*.24)/(ha*.39)))*near;
        pose.crouch=crouch;add('lean',27*crouch);
        add('hipBend',85*crouch);add('kneeL',104*crouch);add('kneeR',104*crouch);
        const headZ=frontOf(b,offer)+lowerNeck*.24;
        const slide=e.kind==='pet'?Math.sin(clip((p-.39)/.33)*Math.PI*2)*.042*reach:.01;
        pose.reach={x:bx-dx*(headZ+slide),y:yTarget+slide*.40,z:bz-dz*(headZ+slide),w:reach};
      }else {pose.neckDip=lowerNeck;add('headPitch',-(e.kind==='pet'?18:12)*reach);add('headYaw',4*Math.sin(p*8)*reach);}
    }else if(e.kind==='hug'){
      add('armL',75*reach);add('armR',80*reach);add('elbowL',67*reach);add('elbowR',73*reach);add('headYaw',-17*reach);add('lean',5*reach);
      const partner=isA?b:a,ph=isA?hb:ha,sign=isA?1:-1;
      const x=(isA?bx:ax)+sign*dx*ph*.06,z=(isA?bz:az)+sign*dz*ph*.06;
      const shoulderY=(partner.y||0)+ph*(isA?.71:.66);
      const hand=side=>({x:x+side*sign*dz*ph*.12,y:shoulderY,z:z-side*sign*dx*ph*.12,w:reach});
      pose.reach=hand(1);pose.reachLeft=hand(-1);
    }else if(e.kind==='handshake'){
      const mx=(ax+bx)/2,mz=(az+bz)/2;
      pose.reach={x:mx,y:((a.y||0)+(b.y||0))*.5+Math.min(ha,hb)*.62+.025*Math.sin(p*38)*reach,z:mz,w:reach};add('lean',7*reach);
    }
    return pose;
  }
  function describe(scene,shot,english=false,nameFor,originFrame=0){
    const span=scope.JJFilmTimeline.bounds(scene,shot);
    return (shot.interactions||[]).flatMap(e=>{
      const cast=objects(scene),a=cast.find(p=>p.id===e.actor),b=cast.find(p=>p.id===e.target),c=cast.find(p=>p.id===e.third),participants=[a,b,c].filter(Boolean);
      if(!a||!b||!fits(e.kind,a,b,c))return [];
      if(participants.some(p=>p.stageHidden||scope.JJFilmTimeline.endpoints(scene,shot,p)?.start.visible===false))return [];
      const name=o=>nameFor?.(actor(o)?'actors':'props',o)||(english?scope.JJPrevis.word(o.name):o.name);
      const t=v=>+((span.startFrame-originFrame+v*span.frames)/24).toFixed(2);
      const times=exposure(scene,span,participants,e.from,e.to).map(([a,b])=>t(a)+'–'+t(b)).join(english?', ':'、');
      if(!times)return [];
      const A=name(a),B=name(b),fragment=(e.phaseFrom??0)>.0001||(e.phaseTo??1)<.9999;
      if(e.kind==='seatTogether')return [english?times+' s. '+A+' and '+B+' sit side by side on '+name(c)+'.':times+' 秒，'+A+'与'+B+'在'+name(c)+'上并排落座。'];
      if(c)return [english?times+' s. '+participants.map(name).join(', ')+' '+actions[e.kind].en+'.':times+' 秒，'+participants.map(name).join('、')+'围成三角，相向交谈。'];
      if(fragment){const progress=Math.round((e.phaseFrom??0)*100)+'–'+Math.round((e.phaseTo??1)*100)+'%';
        const event={display:'the prop sword display',tabletop:'placing the object on the surface',hug:'the embrace',carry:'lifting the object',seat:'taking a seat',lean:'leaning on the object',pet:'the petting interaction',offer:'the hand-sniff interaction',recall:'the beckon and approach',greet:'the exchange of waves',handshake:'the handshake',bow:'the bow and nod',nuzzle:'the mutual sniff'}[e.kind];
        return [english?times+' s. '+A+' and '+B+' continue '+event+' (phase '+progress+').':times+' 秒，'+A+'与'+B+'接续「'+actions[e.kind].label+'」进度 '+progress+'。'];}
      const lower=e.lower&&['pet','offer'].includes(e.kind);
      if(!english)return [times+' 秒，'+A+'与'+B+'排「'+actions[e.kind].label+'」，'+(lower?A+'先蹲低，':'')+actions[e.kind].cn+'。'];
      const sentences={pet:A+(lower?' crouches and':'')+' strokes '+B+' as '+B+' lifts its head',offer:A+(lower?' crouches and':'')+' holds out a hand for '+B+' to sniff',recall:A+' beckons and '+B+' approaches',greet:A+' waves first, then '+B+' waves back',handshake:A+' and '+B+' extend their right hands, shake and release',bow:A+' bows and '+B+' nods in reply',nuzzle:A+' and '+B+' lean toward one another to sniff'};
      return [times+' s. '+(sentences[e.kind]||(e.kind==='hug'?A+' and '+B+' embrace':A+' '+actions[e.kind].en+' '+B))+'.'];
    }).join(english?' ':'');
  }
  function interactionEditor(U,scene,shot,actorId,opened=false){
    const a=scene.actors.find(p=>p.id===actorId);if(!a||!shot)return '';
    const text=U.esc;
    const list=(shot.interactions||[]).filter(e=>!e.third&&scene.actors.some(p=>p.id===e.target)&&(e.actor===a.id||e.target===a.id));
    const partners=scene.actors.filter(p=>p!==a),span=scope.JJFilmTimeline.bounds(scene,shot),seconds=span.frames/24;
    const label=id=>text(scene.actors.find(p=>p.id===id)?.name||'角色');
    function form(row){
      const target=row?(row.actor===a.id?row.target:row.actor):partners[0]?.id;
      const partner=partners.find(p=>p.id===target),first=Object.keys(actions).find(k=>fits(k,a,partner));
      const options=Object.entries(actions).filter(([k])=>partners.some(p=>fits(k,p,a))).map(([k,v])=>'<option value="'+k+'" '+((row?.kind||first)===k?'selected':'')+'>'+text(v.label)+'</option>').join('');
      const participant=partners.map(p=>'<option value="'+text(p.id)+'" '+(p.id===target?'selected':'')+'>'+text(p.name)+'</option>').join('');
      const id=text(row?.id||''),lock=a.locked||shot.locked;
      return '<div data-pair-row="'+id+'"><div class="pv-field-pair"><label>和谁演<select data-pair-field="target">'+participant+'</select></label><label>互动动作<select data-pair-field="kind">'+options+'</select></label></div>'+
        '<div class="pv-field-pair"><label>开始（镜内秒）<input type="number" min="0" max="'+seconds+'" step="any" data-pair-field="from" value="'+(row?round(row.from*seconds):0)+'"></label><label>结束（镜内秒）<input type="number" min="0" max="'+seconds+'" step="any" data-pair-field="to" value="'+(row?round(row.to*seconds):round(seconds))+'"></label></div>'+
        '<label class="pv-check"><input type="checkbox" data-pair-field="arrange" '+(!row||row.arrange?'checked':'')+'>互动时自动走近，结束后回位</label><label class="pv-check"><input type="checkbox" data-pair-field="lower" '+(row?.lower?'checked':'')+'>抚摸和嗅闻时蹲下</label><div class="pv-actions"><button type="button" class="pv-button" data-pair="apply" data-pair-id="'+id+'" '+(lock?'disabled':'')+'>'+(row?'更新互动':'排入本镜')+'</button>'+
        (row?'<button type="button" class="pv-inline" data-pair="remove" data-pair-id="'+id+'" '+(lock?'disabled':'')+'>移除</button>':'')+'</div></div>';
    }
    return '<details class="kd-disclosure" data-object-fold="pairs" '+(opened?'open':'')+'><summary>与另一位角色互动'+(list.length?' · '+list.length:'')+'</summary>'+
      (partners.length?list.map(e=>'<details><summary>'+text(actions[e.kind].label)+' · '+label(e.actor===a.id?e.target:e.actor)+'</summary>'+form(e)+'</details>').join('')+form(null):'<p>再放入一位人物或一只动物，就能一起排动作。</p>')+'</details>';
  }
  function applyEditor(root,scene,shot,actorId,action,entryId=''){
    if(action==='remove')return removeInteraction(scene,shot,entryId);
    const form=Array.from(root.querySelectorAll('[data-pair-row]')).find(el=>el.dataset.pairRow===(entryId||''));if(!form)return {ok:false,message:'请打开本镜的互动表演。'};
    const field=k=>form.querySelector('[data-pair-field="'+k+'"]');
    return setInteraction(scene,shot,{id:entryId,actor:actorId,target:field('target').value,kind:field('kind').value,arrange:field('arrange').checked,lower:field('lower').checked,
      from:field('from').value===''?NaN:Number(field('from').value),to:field('to').value===''?NaN:Number(field('to').value)});
  }
  scope.JJStagePairs=Object.freeze({actions,fits,exposure,valid,recognize,setInteraction,removeInteraction,modelChangeIssue,dropActor,applyPose,section,describe,interactionEditor,applyEditor});
})(window);
