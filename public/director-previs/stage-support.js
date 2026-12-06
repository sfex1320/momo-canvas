(function(scope){
  'use strict';
  // The catalogue fits upright props into these same local width/height/depth
  // dimensions. Only flat tops are usable; a sofa back or shelf air is not a top.
  const flatTops=new Set(['table','counter','bench','box','roadcase','washer','fridge','platform','books']);
  const tolerance=.045,rad=Math.PI/180;
  function footprint(item){
    const scale=item.stageScale||[1,1,1];
    return {w:Math.abs((item.w??.32)*scale[0]),d:Math.abs((item.d??.32)*scale[2]),yaw:(item.yaw||0)*rad};
  }
  function surfaces(scene,time,kind,moving){
    if(kind!=='actors'&&kind!=='props')return [];
    return scene.props.flatMap(item=>{
      if(item.id===moving.id||!flatTops.has(item.kind)||kind==='actors'&&item.kind!=='platform')return [];
      const pose=scope.JJPrevisRender.propAt(scene,item,time);
      if(!pose.visible||pose.stageTiltX||pose.stageTiltZ)return [];
      const top=pose.y+(item.kind==='platform'?0:pose.h*(pose.stageScale?.[1]??1));
      return [{...footprint(pose),x:pose.x,z:pose.z,top}];
    }).sort((a,b)=>b.top-a.top);
  }
  function onTop(s,point,body){
    const co=Math.cos(s.yaw),si=Math.sin(s.yaw),dx=point.x-s.x,dz=point.z-s.z;
    const c=Math.abs(Math.cos(body.yaw-s.yaw)),v=Math.abs(Math.sin(body.yaw-s.yaw));
    const mx=(s.w-c*body.w-v*body.d)/2,mz=(s.d-v*body.w-c*body.d)/2;
    if(mx<0||mz<0)return null;
    const x=dx*co-dz*si,z=dx*si+dz*co;
    if(Math.abs(x)>s.w/2+tolerance||Math.abs(z)>s.d/2+tolerance)return null;
    const edge=(value,bound)=>Math.abs(value)>Math.max(0,bound-tolerance)?Math.sign(value)*bound:value;
    const ex=edge(x,mx),ez=edge(z,mz);
    return {x:s.x+ex*co+ez*si,z:s.z+ez*co-ex*si,contactY:s.top};
  }
  function resolve(tops,body,floor,point,ray){
    const hit=y=>ray?scope.JJPrevisRender.groundHit(ray,y):point;
    if(!ray||ray.dy<0){
      for(const surface of tops){
        if(surface.top<floor-.001)continue;
        const p=hit(surface.top),target=p&&onTop(surface,p,body);
        if(target)return target;
      }
    }
    const base=hit(floor);
    return base&&{x:base.x,z:base.z,contactY:floor};
  }
  function placement(scene,time,entry){
    const dims=scope.JJSets.propDims[entry.type],item=dims?{w:dims[0],d:dims[2]}:{};
    const body=footprint(item),tops=surfaces(scene,time,entry.kind,item),floor=scene.groundY||0;
    return (point,ray)=>{
      const p=resolve(tops,body,floor,point,ray);
      if(p&&p.contactY===floor){p.x=Math.round(p.x*20)/20;p.z=Math.round(p.z*20)/20;}
      return p;
    };
  }
  function movement(scene,time,kind,item,base){
    if(kind!=='actors'&&kind!=='props')return null;
    const R=scope.JJPrevisRender,pose=(kind==='actors'?R.actorAt:R.propAt)(scene,item,time);
    const body=footprint(pose),tops=surfaces(scene,time,kind,item),floor=scene.groundY||0;
    const lowest=R.lowestPoint(scene,kind,item,time),bottom=Number.isFinite(lowest)?lowest:base.y,offset=base.y-bottom;
    const origin=resolve(tops,body,floor,base);
    const resting=Math.abs(bottom-floor)<tolerance||Math.abs(bottom-origin.contactY)<tolerance;
    return (delta,force)=>{
      const horizontal=!!(delta.x||delta.z);
      if(!force&&(!horizontal||!resting||Math.abs(delta.y||0)>tolerance))return delta;
      const target=resolve(tops,body,floor,{x:base.x+(delta.x||0),z:base.z+(delta.z||0)});
      const out={...delta,y:target.contactY+offset-base.y};
      // Do not move an inactive horizontal axis during a single-axis gesture.
      if(delta.x)out.x=target.x-base.x;
      if(delta.z)out.z=target.z-base.z;
      return out;
    };
  }
  scope.MomoStageSupport={placement,movement};
})(globalThis);
