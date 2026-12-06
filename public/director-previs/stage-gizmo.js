/* Screen-space controls use the same stage projection as the picked surface. */
(function(scope){
  'use strict';
  const axes=['x','y','z'], colors=['#bb3944','#237642','#275fc0'],rad=Math.PI/180;
  const basis=[[1,0,0],[0,1,0],[0,0,1]];
  const plus=(p,v,length)=>({x:p.x+v[0]*length,y:p.y+v[1]*length,z:p.z+v[2]*length});
  function rotate(v,p){
    // Convert the renderer's XYZ Euler basis from Three.js back to stage coordinates.
    const a=-(p.stageTiltX||0)*rad,b=-(p.yaw||0)*rad,c=(p.stageTiltZ||0)*rad;
    const [x,y,z]=[v[0],v[1],-v[2]];
    const u=x*Math.cos(c)-y*Math.sin(c),q=x*Math.sin(c)+y*Math.cos(c);
    const k=-u*Math.sin(b)+z*Math.cos(b);
    return [u*Math.cos(b)+z*Math.sin(b),q*Math.cos(a)-k*Math.sin(a),-q*Math.sin(a)-k*Math.cos(a)];
  }
  function layout(p,mode,project,camera,height){
    const center=project(p);if(!center.visible)return [];
    const span=2*center.depth*Math.tan(camera.fov*rad/2)*Math.min(78,height*.18)/height;
    const rotated=basis.map(v=>rotate(v,p));
    return axes.map((axis,i)=>{
      if(mode!=='rotate'){
        const vector=mode==='scale'?rotated[i]:basis[i],tip=project(plus(p,vector,span));
        return {axis,mode,points:[center,tip],anchor:tip,span};
      }
      // In XYZ order the X parameter is world X, Y is rotated by X, Z by X and Y.
      const orient={stageTiltX:i>0?p.stageTiltX:0,yaw:i>1?p.yaw:0};
      const u=rotate(basis[(i+1)%3],orient),v=rotate(basis[(i+2)%3],orient);
      const points=Array.from({length:73},(_,n)=>{
        const t=n*Math.PI/36;
        return project(plus(plus(p,u,.78*span*Math.cos(t)),v,.78*span*Math.sin(t)));
      });
      return {axis,mode,points,span};
    }).map((h,i,all)=>{
      if(mode==='rotate'){
        // Place labels away from the other rings so all three stay individually hittable.
        const others=all.filter(a=>a!==h);
        let best=-Infinity,index=0;
        h.points.slice(0,-1).forEach((p,j)=>{
          if(!p.visible)return;
          let squared=Infinity;
          for(const ring of others)for(let k=0;k<72;k+=3){
            const q=ring.points[k],x=q.x-p.x,y=q.y-p.y;
            squared=Math.min(squared,x*x+y*y);
          }
          const score=Math.sqrt(squared)+.015*Math.hypot(p.x-center.x,p.y-center.y);
          if(score>best){best=score;index=j;}
        });
        h.anchor=h.points[index];h.index=index;
      }
      h.color=colors[i];return h;
    });
  }
  function draw(ctx,handles,active,mask='free'){
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
    if(mask.length===2&&handles.length===3){
      const pair=handles.filter(h=>mask.includes(h.axis)),p=pair[0].points[0];
      const [a,b]=pair.map(h=>({x:(h.anchor.x-p.x)*.32,y:(h.anchor.y-p.y)*.32}));
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+a.x,p.y+a.y);ctx.lineTo(p.x+a.x+b.x,p.y+a.y+b.y);ctx.lineTo(p.x+b.x,p.y+b.y);ctx.closePath();
      ctx.fillStyle='rgba(245,183,66,.52)';ctx.fill();ctx.strokeStyle='#874e04';ctx.lineWidth=1.6;ctx.stroke();
    }
    for(const h of handles){
      const enabled=mask==='free'||mask.includes(h.axis);
      ctx.globalAlpha=(active?active===h.axis:enabled)?1:.25;
      const pts=h.points;ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
      ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=active===h.axis||mask!=='free'&&enabled?6:4;ctx.stroke();
      ctx.strokeStyle=h.color;ctx.lineWidth=active===h.axis||mask!=='free'&&enabled?3.5:2;ctx.stroke();
      if(h.mode==='move'){
        const [a,b]=pts,angle=Math.atan2(b.y-a.y,b.x-a.x);
        ctx.beginPath();ctx.moveTo(b.x,b.y);
        for(const k of [-.5,.5])ctx.lineTo(b.x-12*Math.cos(angle+k),b.y-12*Math.sin(angle+k));
        ctx.closePath();ctx.fillStyle=h.color;ctx.fill();
      }else if(h.mode==='scale'){ctx.fillStyle=h.color;ctx.fillRect(h.anchor.x-4,h.anchor.y-4,8,8);}
    }
    ctx.restore();
  }
  function nearest(handles,point,axis){
    let best=null;
    for(const h of handles){
      if(axis&&axis!==h.axis)continue;
      for(let i=0;i<h.points.length-1;i++){
        const a=h.points[i],b=h.points[i+1],x=b.x-a.x,y=b.y-a.y,l=x*x+y*y;
        if(l<.0001)continue;
        const t=Math.max(0,Math.min(1,((point.x-a.x)*x+(point.y-a.y)*y)/l));
        // Leave the common pivot free for planar movement and picking.
        if(!axis&&h.mode!=='rotate'&&Math.hypot(t*x,t*y)<12)continue;
        const d=Math.hypot(point.x-a.x-t*x,point.y-a.y-t*y);
        if((axis||d<=8)&&(!best||d<best.d))best={h,d,index:i+t};
      }
    }
    return best;
  }
  function drag(handle,start){
    const {h}=handle;let last=handle.index,accum=0;
    if(h.mode==='rotate'){
      return point=>{
        // Follow the picked side of a projected ellipse, including nearly edge-on rings.
        let closest=Infinity,next=last;
        for(let j=Math.floor(last)-17;j<=Math.ceil(last)+17;j++){
          const i=(j%72+72)%72,a=h.points[i],b=h.points[i+1],x=b.x-a.x,y=b.y-a.y;
          const t=Math.max(0,Math.min(1,((point.x-a.x)*x+(point.y-a.y)*y)/(x*x+y*y||1)));
          const cost=Math.hypot(point.x-a.x-t*x,point.y-a.y-t*y)+.03*Math.abs(j+t-last);
          if(cost<closest){closest=cost;next=j+t;}
        }
        accum+=(next-last)*5;last=next;return accum;
      };
    }
    const [a,b]=h.points,dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
    return point=>{
      const fraction=len>64?((point.x-start.x)*dx+(point.y-start.y)*dy)/len:(start.y-point.y)/60;
      return h.mode==='scale'?Math.exp(Math.max(-4,Math.min(4,fraction))):fraction*h.span;
    };
  }
  scope.JJStageGizmo={layout,draw,nearest,drag};
})(globalThis);
