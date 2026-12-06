/* Shot-local motion. Times are fractions between the first and last visible frames.
   Positions are world metres, tangents are control-point offsets in the same space. */
(function(scope){
  'use strict';
  const EPS=1e-9, maxKeys=60*24;
  const axes=['x','y','z'], shape=['stageTiltX','stageTiltZ','scaleX','scaleY','scaleZ'];
  const jointChannels=Object.freeze(['headYaw','headPitch','armL','armR','elbowL','elbowR','kneeL','kneeR','lean','hipBend','armSweepL','armSweepR','foreSweepL','foreSweepR']);
  const optics=[...axes,'yaw','pitch','roll','fov'],channels=[...optics,...shape,...jointChannels];
  const groups=['shots','lights','actors','props'];
  const allowed={
    shots:optics, lights:[...axes,'yaw','pitch'], actors:[...axes,'yaw',...shape,...jointChannels], props:[...axes,'yaw',...shape]
  };
  const degrees=180/Math.PI;
  const finite=Number.isFinite;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const mix=(a,b,u)=>a+(b-a)*u;
  const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const own=(value,k)=>value!=null&&Object.hasOwn(value,k);
  const near=(a,b)=>Math.abs(a-b)<EPS;
  const safeId=id=>typeof id==='string'&&id.length>0&&id.length<=100&&!['__proto__','prototype','constructor'].includes(id);
  function slot(kind,id){
    if(!groups.includes(kind)||!safeId(id))return null;
    if(kind==='shots')return 'camera';
    return id==='camera'||id.startsWith('entity:')?'entity:'+id:id;
  }
  const empty=Object.freeze([]), indexes=new WeakMap(),planPaths=new WeakMap(),previews=new WeakMap(),frameRanges=new WeakMap();
  // Arming belongs to the current editing session. Key data belongs to the saved shot.
  const autoKeys=new WeakMap();
  function autoMode(shot,kind,id){return autoKeys.get(shot)?.get(slot(kind,id));}
  function armAuto(shot,kind,id,value){
    if(!track(shot,kind,id).length)return false;
    if(!autoKeys.has(shot))autoKeys.set(shot,new Map());
    autoKeys.get(shot).set(slot(kind,id),value);return true;
  }
  function track(shot,kind,id){
    const name=slot(kind,id);
    return name&&own(shot?.motion,name)?shot.motion[name]:empty;
  }
  function noteFrames(shot,frames){
    const stored=frameRanges.get(shot);
    if(!stored||stored.duration!==shot.duration||stored.frames!==frames)frameRanges.set(shot,{duration:shot.duration,frames});
  }
  function frameCount(shot){
    const stored=frameRanges.get(shot);
    return stored?.duration===shot.duration?stored.frames:Math.max(1,Math.round(shot.duration*24));
  }
  // A full minute of unfiltered input can contain one sample on each of 1440 frames.
  // A previously retimed track may still legitimately hold more keys than its new frame count.
  const capacity=shot=>Math.min(maxKeys,Math.max(256,frameCount(shot)));
  function nearest(keys,shot,u){
    const exact=keys.findIndex(k=>near(k.u,u));
    if(exact!==-1)return exact;
    const n=frameCount(shot)-1,at=Math.round(u*n);
    let best=-1,distance=Infinity;
    for(let i=0;i<keys.length;i++){
      const d=Math.abs(keys[i].u-u);
      if(Math.round(keys[i].u*n)===at&&d<distance){best=i;distance=d;}
    }
    return best;
  }
  function uAt(scene,shot,time){
    const span=scope.JJFilmTimeline.bounds(scene,shot);
    if(!span||span.frames<=1||!finite(time))return 0;
    return clamp(Math.round(time*24)-span.startFrame,0,span.frames-1)/(span.frames-1);
  }
  function timeAt(scene,shot,u){
    const span=scope.JJFilmTimeline.bounds(scene,shot);
    return span?(span.startFrame+Math.round(clamp(finite(u)?u:0,0,1)*(span.frames-1)))/24:0;
  }
  function atSpan(span,time){
    if(!Number.isFinite(span.frames))return clamp(span.u||0,0,1);
    if(span.frames<=1)return 0;
    return clamp((time*24-span.startFrame)/(span.frames-1),0,1);
  }
  function limit(k,val){
    if(!finite(val))return false;
    if(k.startsWith('scale'))return val>=.02&&val<=100;
    if(k==='pitch')return Math.abs(val)<=90;
    if(k==='fov')return val>=1&&val<=160;
    // The control polygon can cross outside the scene when a wide arc is cropped.
    return Math.abs(val)<= (axes.includes(k)?16384:360);
  }
  function validHandle(h){
    return record(h)&&Object.keys(h).length>0&&Object.entries(h).every(([k,v])=>axes.includes(k)&&finite(v)&&Math.abs(v)<=32768);
  }
  function validRows(keys,kind){
    const fields=allowed[kind];
    return Array.isArray(keys)&&keys.length>0&&keys.length<=maxKeys&&keys.every((key,i)=>{
      if(!record(key)||!finite(key.u)||key.u<0||key.u>1||i>0&&keys[i-1].u>=key.u-EPS)return false;
      if(!fields.some(k=>own(key,k)))return false;
      return Object.entries(key).every(([k,v])=>k==='u'||(k==='in'||k==='out'
        ?validHandle(v)&&Object.keys(v).every(axis=>own(key,axis)&&Math.abs(key[axis]+v[axis])<=16384+EPS)
        :fields.includes(k)&&limit(k,v)));
    });
  }
  function valid(shot,scene){
    if(!own(shot,'motion'))return true;
    if(!record(shot.motion))return false;
    const ids=new Map([['camera','shots']]);
    for(const group of ['actors','props','lights'])for(const item of scene[group])ids.set(slot(group,item.id),group);
    return Object.entries(shot.motion).every(([id,rows])=>ids.has(id)&&validRows(rows,ids.get(id)));
  }
  function save(shot,kind,id,keys){
    const name=slot(kind,id);
    if(!name||!shot||keys.length&&!validRows(keys,kind))return false;
    if(keys.length){shot.motion??={};shot.motion[name]=keys;}
    else if(own(shot.motion,name)){
      delete shot.motion[name];
      if(!Object.keys(shot.motion).length)delete shot.motion;
    }
    return true;
  }
  function set(shot,kind,id,u,patch){
    if(!shot||!record(patch)||!finite(u)||u<0||u>1||!slot(kind,id))return null;
    const keys=track(shot,kind,id),index=nearest(keys,shot,u);
    if(index<0&&keys.length>=capacity(shot))return null;
    const updated={...(index<0?{u}:keys[index])};
    for(const name of allowed[kind])if(own(patch,name)){
      if(!limit(name,patch[name]))return null;
      updated[name]=patch[name];
    }
    for(const side of ['in','out'])if(own(patch,side)){
      if(!validHandle(patch[side]))return null;
      updated[side]={...updated[side],...patch[side]};
    }
    const next=keys.slice();
    if(index<0){next.push(updated);next.sort((a,b)=>a.u-b.u);}else next[index]=updated;
    return save(shot,kind,id,next)?updated:null;
  }
  function setAuto(shot,kind,id,u,patch,base){
    const keys=track(shot,kind,id);
    if(!keys.length||autoMode(shot,kind,id)!==true)return false;
    const trial={...shot,motion:{...shot.motion}};
    noteFrames(trial,frameCount(shot));
    const anchor=keys.filter(key=>key.u<u-EPS).at(-1)||keys.find(key=>key.u>u+EPS);
    if(anchor){
      const initial={};
      for(const k of Object.keys(patch))if(finite(base[k])&&!keys.some(key=>own(key,k)))initial[k]=base[k];
      if(Object.keys(initial).length&&!set(trial,kind,id,anchor.u,initial))return false;
    }
    return !!set(trial,kind,id,u,patch)&&save(shot,kind,id,track(trial,kind,id));
  }
  function remove(shot,kind,id,u){
    const keys=track(shot,kind,id),index=nearest(keys,shot,u);
    return index>=0&&save(shot,kind,id,keys.filter((_,i)=>i!==index));
  }
  function clear(shot,kind,id){return !!track(shot,kind,id).length&&save(shot,kind,id,[]);}
  function dropObject(scene,kind,id){
    if(kind!=='shots')for(const shot of scene.shots)clear(shot,kind,id);
  }
  function columns(keys){
    let indexed=indexes.get(keys);
    if(!indexed){
      indexed=Object.fromEntries(channels.map(c=>[c,keys.filter(k=>own(k,c))]));
      indexes.set(keys,indexed);
    }
    return indexed;
  }
  // First key greater than or equal to the requested time.
  function lower(keys,u){
    let a=0,b=keys.length;
    while(a<b){const m=(a+b)>>>1;if(keys[m].u<u-EPS)a=m+1;else b=m;}
    return a;
  }
  function shortDelta(a,b){
    const delta=((b-a)%360+540)%360-180;
    return delta===-180&&b>a?180:delta;
  }
  function wrap(angle){
    const reduced=((angle+180)%360+360)%360-180;
    return reduced===-180&&angle>0?180:reduced;
  }
  function cubic(a,b,c,d,t){
    const p=mix(a,b,t),q=mix(b,c,t),r=mix(c,d,t);
    return mix(mix(p,q,t),mix(q,r,t),t);
  }
  function offset(key,other,axis,side){
    return key[side]?.[axis]??(other[axis]-key[axis])/3;
  }
  function evaluateSegment(a,b,field,u,derivative){
    const width=b.u-a.u,t=clamp((u-a.u)/width,0,1),p=a[field],s=b[field];
    if(!axes.includes(field)){
      const angle=circular(field),delta=angle?shortDelta(p,s):s-p;
      if(derivative)return delta/width;
      return angle?wrap(p+delta*t):p+delta*t;
    }
    const q=p+offset(a,b,field,'out'),r=s+offset(b,a,field,'in');
    if(!derivative)return cubic(p,q,r,s,t);
    return 3*((1-t)*(1-t)*(q-p)+2*(1-t)*t*(r-q)+t*t*(s-r))/width;
  }
  function valueAt(keys,field,u){
    const index=lower(keys,u),end=keys[index];
    if(!end)return keys[keys.length-1][field];
    if(!index||near(end.u,u))return end[field];
    return evaluateSegment(keys[index-1],end,field,u,false);
  }
  // Reuse the ground path between redraws; aim and height keys do not introduce
  // a new bend. Include each positional knot even on short handwritten corners.
  function planPath(shot,kind,id){
    const keys=track(shot,kind,id);
    if(!keys.length)return empty;
    let path=planPaths.get(keys);
    if(path)return path;
    const {x,z}=columns(keys);
    if(!x.length&&!z.length)return empty;
    const stops=[...new Set([0,1,...x.map(k=>k.u),...z.map(k=>k.u)])].sort((a,b)=>a-b);
    function point(u){
      return {u,x:x.length?valueAt(x,'x',u):undefined,z:z.length?valueAt(z,'z',u):undefined};
    }
    path=[point(0)];
    for(let i=1;i<stops.length;i++){
      const start=stops[i-1],end=stops[i],count=Math.max(4,Math.ceil((end-start)*32));
      for(let j=1;j<=count;j++)path.push(point(j===count?end:mix(start,end,j/count)));
    }
    planPaths.set(keys,path);
    return path;
  }
  function sample(shot,kind,id,u){
    const keys=track(shot,kind,id),out={};
    if(keys.length)for(const [field,column] of Object.entries(columns(keys))){
      if(column.length)out[field]=valueAt(column,field,u);
    }
    const live=previews.get(shot)?.get(slot(kind,id));
    if(live&&Math.round(u*(frameCount(shot)-1))===live.frame)Object.assign(out,live.values);
    return out;
  }
  function preview(shot,kind,id,u,patch){
    const name=slot(kind,id);if(!shot||!name)return false;
    let items=previews.get(shot);
    if(!patch){items?.delete(name);if(!items?.size)previews.delete(shot);return true;}
    if(!finite(u)||!record(patch))return false;
    const values={};
    for(const k of allowed[kind])if(own(patch,k)&&limit(k,patch[k]))values[k]=patch[k];
    if(!items){items=new Map();previews.set(shot,items);}
    items.set(name,{frame:Math.round(clamp(u,0,1)*(frameCount(shot)-1)),values});
    return true;
  }
  function has(shot,kind,id){return track(shot,kind,id).length>0||!!previews.get(shot)?.has(slot(kind,id));}
  function handle(shot,kind,id,u,side){
    const keys=track(shot,kind,id),index=nearest(keys,shot,u),result={x:0,y:0,z:0};
    if(index<0||!['in','out'].includes(side))return null;
    const key=keys[index],step=side==='in'?-1:1;
    for(const field of axes)if(own(key,field)){
      const items=columns(keys)[field],other=items[items.indexOf(key)+step];
      if(other)result[field]=offset(key,other,field,side);
    }
    return result;
  }
  function setHandle(shot,kind,id,u,side,value){
    if(!['in','out'].includes(side)||!validHandle(value))return false;
    const keys=track(shot,kind,id),i=nearest(keys,shot,u);
    if(i<0)return false;
    const filtered=Object.fromEntries(Object.entries(value).filter(([k])=>own(keys[i],k)));
    if(!Object.keys(filtered).length)return false;
    return !!set(shot,kind,id,keys[i].u,{[side]:filtered});
  }
  // Match the velocity on both sides of each positional key, in world units per shot.
  // A stationary interval keeps zero tangents at both ends. Rotation and pose keys are untouched.
  function smoothPath(shot,kind,id){
    const keys=track(shot,kind,id);
    if(keys.filter(k=>axes.some(axis=>own(k,axis))).length<3)return false;
    const out=keys.map(k=>({...k,...(k.in?{in:{...k.in}}:{}),...(k.out?{out:{...k.out}}:{})}));
    let changed=false;
    for(const axis of axes){
      const points=out.filter(k=>own(k,axis));
      for(let i=0;i<points.length;i++){
        const p=points[i],left=points[i-1],right=points[i+1];if(!left&&!right)continue;
        const a=left?(p[axis]-left[axis])/(p.u-left.u):0;
        const b=right?(right[axis]-p[axis])/(right.u-p.u):0;
        let speed=left&&right?(right[axis]-left[axis])/(right.u-left.u):left?a:b;
        if(left&&right){
          const distance=(v)=>Math.hypot(...axes.map(f=>finite(p[f])&&finite(v[f])?p[f]-v[f]:0));
          const limit=2*Math.min(distance(left)/(p.u-left.u),distance(right)/(right.u-p.u));
          speed=clamp(speed,-limit,limit);
          // Height stays within its adjacent values, including flat floor segments.
          if(axis==='y')speed=a*b>0?Math.sign(a)*Math.min(Math.abs(speed),3*Math.abs(a),3*Math.abs(b)):0;
        }
        for(const [side,other] of [['in',left],['out',right]]){
          if(!other)continue;
          const v=clamp(speed*(other.u-p.u)/3,-16384-p[axis],16384-p[axis]);
          if(Math.abs(offset(p,other,axis,side)-v)>EPS){
            (p[side]??={})[axis]=v;changed=true;
          }
        }
      }
    }
    return changed&&save(shot,kind,id,out);
  }
  function orientation(o){
    const dx=o.aimX-o.x,dy=o.aimY-o.y,dz=o.aimZ-o.z;
    const flat=Math.hypot(dx,dz);
    return {yaw:flat<1e-8&&finite(o.heading)?o.heading:Math.atan2(dx,dz)*degrees,pitch:Math.atan2(dy,flat)*degrees};
  }
  function pose(scene,kind,id,time){
    const R=scope.JJPrevisRender,obj=scene[kind]?.find(o=>o.id===id);
    if(!obj||!R)return null;
    let o;
    if(kind==='shots'){
      const span=scope.JJFilmTimeline.bounds(scene,id);
      o=R.cameraAt(scene,clamp(time,span.start,(span.endFrame-1)/24));
    }else if(kind==='lights')o=R.lights(scene,time).find(l=>l.id===id);
    else o=kind==='actors'?R.actorAt(scene,obj,time):R.propAt(scene,obj,time);
    if(!o)return null;
    if(kind==='shots'||kind==='lights'){
      const result={x:o.x,y:o.y,z:o.z,...orientation(o)};
      if(kind==='shots')Object.assign(result,{roll:o.roll,fov:o.fov});
      return result;
    }
    return {x:o.x,y:o.y,z:o.z,yaw:o.yaw,stageTiltX:o.stageTiltX??0,stageTiltZ:o.stageTiltZ??0,
      scaleX:o.stageScale?.[0]??1,scaleY:o.stageScale?.[1]??1,scaleZ:o.stageScale?.[2]??1};
  }
  function directed(base,patch){
    if(!Object.keys(patch).length)return base;
    const {yaw,pitch,...other}=patch,result={...base,...other};
    let distance=Math.hypot(result.aimX-result.x,result.aimY-result.y,result.aimZ-result.z);
    if(distance<.0001){
      const dx=base.aimX-base.x,dy=base.aimY-base.y,dz=base.aimZ-base.z;
      distance=Math.hypot(dx,dy,dz);
      result.aimX=result.x+(distance>0?dx:0);result.aimY=result.y+(distance>0?dy:0);result.aimZ=result.z+(distance>0?dz:.05);
      distance=Math.max(.05,distance);
    }
    if(finite(yaw)||finite(pitch)){
      const angle=orientation(result);
      const horizontal=(yaw??angle.yaw)/degrees,elevation=(pitch??angle.pitch)/degrees;
      const d=Math.max(.01,distance);result.heading=yaw??angle.yaw;
      result.aimX=result.x+d*Math.cos(elevation)*Math.sin(horizontal);
      result.aimY=result.y+d*Math.sin(elevation);
      result.aimZ=result.z+d*Math.cos(elevation)*Math.cos(horizontal);
    }
    return result;
  }

  function addPoint(rows,u){
    const time=clamp(u,0,1),id=time.toFixed(12);
    if(!rows.has(id))rows.set(id,{u:time});
    return rows.get(id);
  }
  function merge(rows,point,fields){
    const row=addPoint(rows,point.u);
    for(const k of fields)if(own(point,k)){
      row[k]=point[k];
      for(const side of ['in','out'])if(own(point[side],k)){
        row[side]??={};row[side][k]=point[side][k];
      }
    }
  }
  const sorted=rows=>[...rows.values()].filter(k=>channels.some(c=>own(k,c))).sort((a,b)=>a.u-b.u);
  function slope(column,field,u,side){
    let i=lower(column,u);
    if(column[i]&&near(column[i].u,u)&&side==='out')i++;
    if(i===0||i===column.length)return 0;
    return evaluateSegment(column[i-1],column[i],field,u,true);
  }
  // Derivatives at each new boundary give the exact control polygon of the
  // restricted cubic. Interpolation stays unchanged at every source frame.
  function section(keys,lo,hi,fields,normalize,forceLo=false,forceHi=false){
    const result=new Map(),indexed=columns(keys);
    for(const field of fields){
      const col=indexed[field];if(!col.length)continue;
      const first=col[0].u,last=col[col.length-1].u;
      const a=forceLo?lo:clamp(first,lo,hi),b=forceHi?hi:clamp(last,lo,hi);
      const samples=[a,...col.filter(k=>k.u>a+EPS&&k.u<b-EPS).map(k=>k.u)];
      if(b>a+EPS)samples.push(b);
      const rows=samples.map(u=>{
        const row=addPoint(result,normalize?(hi-lo>EPS?(u-lo)/(hi-lo):0):u);
        row[field]=valueAt(col,field,u);return row;
      });
      if(!axes.includes(field))continue;
      for(let i=1;i<samples.length;i++){
        const width=samples[i]-samples[i-1],left=rows[i-1],right=rows[i];
        const spanOffset=(right[field]-left[field])/3;
        const outgoing=slope(col,field,samples[i-1],'out')*width/3;
        const incoming=-slope(col,field,samples[i],'in')*width/3;
        if(!near(outgoing,spanOffset)){left.out??={};left.out[field]=outgoing;}
        if(!near(incoming,-spanOffset)){right.in??={};right.in[field]=incoming;}
      }
    }
    return sorted(result);
  }
  function split(shot,fullFrames,headFrames){
    if(!shot.motion)return {left:null,right:null};
    const left={},right={};
    for(const [id,keys] of Object.entries(shot.motion)){
      left[id]=section(keys,0,(headFrames-1)/(fullFrames-1),channels,true);
      right[id]=section(keys,headFrames/(fullFrames-1),1,channels,true);
      if(left[id].length>maxKeys||right[id].length>maxKeys)return null;
    }
    return {left,right};
  }
  function eraseChannels(shot,kind,id,lo,hi,fields){
    if(!slot(kind,id)||!Array.isArray(fields)||!finite(lo)||!finite(hi)||lo>hi)return false;
    const result=new Map(),keep=allowed[kind].filter(k=>!fields.includes(k));
    for(const point of track(shot,kind,id))merge(result,point,
      point.u>=lo-EPS&&point.u<=hi+EPS?keep:allowed[kind]);
    return save(shot,kind,id,sorted(result));
  }
  function replaceRange(shot,kind,id,lo,hi,fields,points,guards={}){
    if(!slot(kind,id)||!finite(lo)||!finite(hi)||lo<0||lo>hi||hi>1||
        !Array.isArray(fields)||!fields.length||!fields.every(f=>allowed[kind].includes(f))||
        !Array.isArray(points)||!points.length||points.some(p=>!record(p)||!finite(p.u)||p.u<lo-EPS||p.u>hi+EPS))return false;
    const old=track(shot,kind,id),next=new Map(),others=allowed[kind].filter(k=>!fields.includes(k));
    for(const point of old)merge(next,point,others);
    const gap=1/Math.max(1,frameCount(shot)-1);
    const head=Math.max(0,lo-gap),tail=Math.min(1,hi+gap);
    if(lo>EPS)for(const point of section(old,0,head,fields,false,false,true))merge(next,point,fields);
    if(hi<1-EPS)for(const point of section(old,tail,1,fields,false,true,false))merge(next,point,fields);
    const unkeyed=fields.filter(k=>!columns(old)[k].length);
    for(const side of ['before','after']){
      const value=guards?.[side],list=Array.isArray(value)?value:value?[value]:[];
      for(const point of list){
        if(!record(point)||!finite(point.u)||point.u<0||point.u>1)return false;
        if(side==='before'?point.u<lo-EPS:point.u>hi+EPS)merge(next,point,unkeyed);
      }
    }
    for(const point of points)merge(next,point,fields);
    return save(shot,kind,id,sorted(next));
  }

  const fitLevels=Object.freeze({
    raw:{label:'原始',metres:0,degrees:0,radius:0},
    light:{label:'轻度',metres:.035,degrees:.6,radius:2},
    standard:{label:'标准',metres:.08,degrees:1.35,radius:3},
    strong:{label:'强',metres:.16,degrees:2.75,radius:5}
  });
  const circular=k=>k==='yaw'||k==='roll'||k==='stageTiltX'||k==='stageTiltZ';
  const magnitude=(fields,delta)=>Math.hypot(...fields.map(delta));

  function lineAnchors(rows,fields,tolerance){
    const last=rows.length-1,kept=new Set([0,last]),stack=[[0,last]];
    while(stack.length){
      const [lo,hi]=stack.pop(),a=rows[lo],b=rows[hi];
      let peak=tolerance,index=-1;
      for(let i=lo+1;i<hi;i++){
        const t=(rows[i].u-a.u)/(b.u-a.u);
        const error=magnitude(fields,k=>rows[i][k]-mix(a[k],b[k],t));
        if(error>peak){peak=error;index=i;}
      }
      if(index>=0){kept.add(index);stack.push([lo,index],[index,hi]);}
    }
    return [...kept].sort((a,b)=>a-b);
  }
  function fixedSamples(rows,fields,tolerance){
    const last=rows.length-1,kept=new Set([0,last]);
    // Exact holds have a definite arrival and departure. Keep both, including a two-frame pause.
    let start=0;
    for(let i=1;i<=rows.length;i++){
      if(i<=last&&fields.every(k=>Math.abs(rows[i][k]-rows[start][k])<1e-10))continue;
      if(i-start>=2){kept.add(start);kept.add(i-1);}
      start=i;
    }
    if(tolerance>0){
      const corners=lineAnchors(rows,fields,tolerance*1.7);
      for(let j=1;j<corners.length-1;j++){
        const a=rows[corners[j-1]],b=rows[corners[j]],c=rows[corners[j+1]];
        const left=magnitude(fields,k=>b[k]-a[k]),right=magnitude(fields,k=>c[k]-b[k]);
        const dot=fields.reduce((sum,k)=>sum+(b[k]-a[k])*(c[k]-b[k]),0);
        if(Math.min(left,right)>tolerance*1.4&&dot<.1*left*right)kept.add(corners[j]);
      }
    }
    return [...kept].sort((a,b)=>a-b);
  }
  // Local linear regression preserves a constant-speed move even with fractional imported key times.
  function deJitter(rows,fields,pins,radius,tolerance){
    const smooth=rows.map(p=>({...p}));if(!radius)return smooth;
    for(let edge=1;edge<pins.length;edge++){
      const lo=pins[edge-1],hi=pins[edge];
      for(let i=lo+1;i<hi;i++){
        const origin=rows[i],first=Math.max(lo,i-radius),last=Math.min(hi,i+radius);
        const bounds=Math.max(origin.u-rows[first].u,rows[last].u-origin.u);
        let w=0,wx=0,wxx=0;const sy={},sxy={};
        for(const k of fields){sy[k]=0;sxy[k]=0;}
        for(let j=first;j<=last;j++){
          const x=(rows[j].u-origin.u)/bounds,weight=1.2-Math.abs(x);
          w+=weight;wx+=weight*x;wxx+=weight*x*x;
          for(const k of fields){const y=rows[j][k]-origin[k];sy[k]+=y*weight;sxy[k]+=x*y*weight;}
        }
        const determinant=w*wxx-wx*wx;if(determinant<=1e-12)continue;
        const offsets={};for(const k of fields)offsets[k]=(sy[k]*wxx-sxy[k]*wx)/determinant;
        const scale=Math.min(1,.60*tolerance/(magnitude(fields,k=>offsets[k])||1));
        for(const k of fields){
          const neighbours=rows.slice(first,last+1).map(p=>p[k]);
          smooth[i][k]=clamp(origin[k]+offsets[k]*scale,Math.min(...neighbours),Math.max(...neighbours));
        }
      }
    }
    return smooth;
  }
  // Fit both cubic controls against samples at their actual times. A straight line is an exact
  // solution for constant speed. Subtracting that line keeps the solve stable on large stages.
  function fitSegment(rows,fields,lo,hi){
    const a={...rows[lo]},b={...rows[hi]},width=b.u-a.u;
    if(!axes.includes(fields[0])||hi-lo<2)return [a,b];
    let aa=0,ab=0,bb=0;const rhsA={},rhsB={};
    for(const k of fields){rhsA[k]=0;rhsB[k]=0;}
    for(let i=lo+1;i<hi;i++){
      const t=(rows[i].u-a.u)/width,v=1-t,f=3*v*v*t,h=3*v*t*t;
      aa+=f*f;ab+=f*h;bb+=h*h;
      for(const k of fields){const diff=rows[i][k]-mix(a[k],b[k],t);rhsA[k]+=f*diff;rhsB[k]+=h*diff;}
    }
    for(const k of fields){
      const det=aa*bb-ab*ab,third=(b[k]-a[k])/3;
      // One interior sample determines a quadratic, represented here as a cubic with equal offsets.
      const mid=(rhsA[k]+rhsB[k])/(aa+2*ab+bb||1);
      const start=det>1e-10?(bb*rhsA[k]-ab*rhsB[k])/det:mid;
      const end=det>1e-10?(aa*rhsB[k]-ab*rhsA[k])/det:mid;
      const c1=clamp(a[k]+third+start,-16384,16384),c2=clamp(b[k]-third+end,-16384,16384);
      if(Math.abs(c1-(a[k]+third))>1e-12){a.out??={};a.out[k]=c1-a[k];}
      if(Math.abs(c2-(b[k]-third))>1e-12){b.in??={};b.in[k]=c2-b[k];}
    }
    return [a,b];
  }
  function curveFit(input,fields,tolerance,radius){
    const rows=[];let previous;
    for(const item of input){
      const row={u:item.u};
      for(const k of fields)row[k]=circular(k)&&previous?previous[k]+shortDelta(previous[k],item[k]):item[k];
      previous=row;rows.push(row);
    }
    if(rows.length<=1){
      for(const row of rows)for(const k of fields)if(circular(k))row[k]=wrap(row[k]);
      return {points:rows,peak:0};
    }
    const pins=fixedSamples(rows,fields,tolerance),target=deJitter(rows,fields,pins,radius,tolerance);
    const selected=new Map(),pending=pins.slice(1).map((right,i)=>[pins[i],right]);
    let peak=0;
    while(pending.length){
      const [lo,hi]=pending.pop(),[a,b]=fitSegment(target,fields,lo,hi);
      let worst=0,chosen=lo;
      for(let i=lo;i<=hi;i++){
        const u=rows[i].u,t=(u-a.u)/(b.u-a.u);
        const d=magnitude(fields,k=>rows[i][k]-(axes.includes(k)?evaluateSegment(a,b,k,u,false):mix(a[k],b[k],t)));
        if(d>worst){worst=d;chosen=i;}
      }
      // Angular channels use shortest-arc playback. Split full turns before wrapping the keys.
      const turns=fields.some(k=>circular(k)&&Math.abs(b[k]-a[k])>=179.999999);
      if(hi-lo>1&&(worst>tolerance||turns)){
        if(chosen<=lo||chosen>=hi||turns)chosen=(lo+hi)>>1;
        pending.push([lo,chosen],[chosen,hi]);continue;
      }
      peak=Math.max(peak,worst);
      if(radius&&axes.includes(fields[0]))for(const k of fields){
        a.out??={};b.in??={};
        a.out[k]??=(b[k]-a[k])/3;b.in[k]??=(a[k]-b[k])/3;
      }
      for(const [i,p] of [[lo,a],[hi,b]]){
        if(!selected.has(i))selected.set(i,{...target[i]});
        const key=selected.get(i);if(p.in)key.in=p.in;if(p.out)key.out=p.out;
      }
    }
    const points=[...selected].sort((a,b)=>a[0]-b[0]).map(([,row])=>{
      for(const k of fields)if(circular(k))row[k]=wrap(row[k]);
      return row;
    });
    return {points,peak};
  }
  function fitRecording(rows,fields,level='standard'){
    if(!Array.isArray(rows)||!rows.length||!Array.isArray(fields)||!fields.length||
      !fields.every(f=>axes.includes(f))&&!fields.every(f=>channels.includes(f)&&!axes.includes(f)))return null;
    if(rows.some((p,i)=>!p||!finite(p.u)||p.u<0||p.u>1||i&&p.u<=rows[i-1].u||!fields.every(f=>finite(p[f]))))return null;
    if(!own(fitLevels,level))return null;const style=fitLevels[level];
    const position=axes.includes(fields[0]),tolerance=position?style.metres:style.degrees;
    let result;
    if(level==='raw'){
      const points=rows.map(row=>Object.fromEntries([['u',row.u],...fields.map(k=>[k,circular(k)?wrap(row[k]):row[k]])]));
      result={points,peak:0};
    }else result=curveFit(rows,fields,tolerance,style.radius);
    return {...result,sourceCount:rows.length,position,level,tolerance};
  }
  // Outside a new punch-in, former procedural motion has no keys. Sample its actual pose;
  // hold its screen-frame values to numerical precision, with dense samples available for hard curves.
  function guardPath(rows,fields){
    return rows.length?curveFit(rows,fields,1e-10,0).points:[];
  }
  function optimizeTrack(shot,kind,id,level='standard',before){
    const original=track(shot,kind,id),style=fitLevels[level],outcome={changed:false,before:original.length,after:original.length,metres:0,degrees:0};
    if(!own(fitLevels,level)||level==='raw'||original.length<3)return outcome;
    const cols=columns(original),groups=new Map();
    // Keep sparse height and direction columns independent; do not manufacture height or yaw keys
    // on a planar path. Only group axes that were already keyed at the same times.
    for(const field of allowed[kind]){
      const col=cols[field];if(!col.length)continue;
      const signature=(axes.includes(field)?'position':field)+'/'+col.map(k=>k.u).join(',');
      if(!groups.has(signature))groups.set(signature,[]);groups.get(signature).push(field);
    }
    const positionGroups=[...groups.values()].filter(group=>axes.includes(group[0])&&cols[group[0]].length>=3).length;
    const rows=new Map(),n=Math.max(1,frameCount(shot)-1);let altered=false;
    for(const fields of groups.values()){
      const col=cols[fields[0]],position=axes.includes(fields[0]),lo=col[0].u,hi=col.at(-1).u;
      let next=col;
      if(position&&col.length>=3&&hi-lo>EPS){
        const times=new Set(col.map(k=>k.u));
        for(let i=Math.ceil(lo*n);i<=Math.floor(hi*n);i++)times.add(i/n);
        const ordered=[...times].sort((a,b)=>a-b).filter((v,i,list)=>!i||v-list[i-1]>EPS);
        const samples=ordered.map(u=>Object.fromEntries([['u',u],...fields.map(k=>[k,valueAt(cols[k],k,u)])]));
        const tolerance=position?style.metres/Math.sqrt(positionGroups):style.degrees;
        const result=curveFit(samples,fields,tolerance,style.radius);
        if(result.points.length<col.length&&result.peak<=tolerance+EPS){next=result.points;altered=true;}
      }
      for(const p of next)merge(rows,p,fields);
    }
    const candidate=sorted(rows);
    if(!altered||candidate.length>original.length||!validRows(candidate,kind))return outcome;
    const positionRows=rows=>rows.filter(key=>axes.some(field=>Number.isFinite(key[field]))).length;
    outcome.positionBefore=positionRows(original);outcome.positionAfter=positionRows(candidate);
    // Recheck the actual stored interpolation across all sparse channels together, including wrapped angles.
    const proposed=columns(candidate),times=new Set(original.map(k=>k.u));for(let frame=0;frame<=n;frame++)times.add(frame/n);
    for(const u of times){
      const delta=k=>{const a=valueAt(cols[k],k,u),b=valueAt(proposed[k],k,u);return circular(k)?shortDelta(a,b):b-a;};
      const available=allowed[kind].filter(k=>cols[k].length);
      outcome.metres=Math.max(outcome.metres,magnitude(available.filter(k=>axes.includes(k)),delta));
      for(const k of available)if(!axes.includes(k))outcome.degrees=Math.max(outcome.degrees,Math.abs(delta(k)));
    }
    if(outcome.metres>style.metres+EPS||outcome.degrees>style.degrees+EPS)return {...outcome,metres:0,degrees:0};
    before?.();outcome.changed=save(shot,kind,id,candidate);outcome.after=candidate.length;return outcome;
  }

  scope.JJMotion=Object.freeze({jointChannels,maxKeys,capacity,track,pose,set,remove,clear,setHandle,handle,smoothPath,dropObject,
    uAt,timeAt,noteFrames,armAuto,autoMode,setAuto,sample,planPath,preview,replaceRange,eraseChannels,valid,atSpan,has,directed,split,
    fitLevels,fitRecording,guardPath,optimizeTrack,restoreTrack:(shot,kind,id,keys)=>Array.isArray(keys)&&save(shot,kind,id,keys)});
})(globalThis);
