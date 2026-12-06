/* 预演、关键帧和逐帧编码在同一个画布上合成。 */
(() => {
  'use strict';
  const kinds={ink:'水墨晕边',bloom:'柔光晕',flash:'闪白',cool:'冷调',warm:'暖调'};
  const en={ink:'ink bleeding in from the edges',bloom:'a soft bloom',flash:'a brief white flash',cool:'cool blue grading',warm:'warm amber grading'};
  function paint(ctx,scene,t){
    const b=window.JJFilmTimeline?.shotAt(scene,t),f=b?.shot.block?.vfx;if(!f||!Object.hasOwn(kinds,f.kind))return;
    const lo=f.from??0,hi=f.to??1;if(hi<=lo||b.u<lo||b.u>=hi)return;
    const phase=(b.u-lo)/(hi-lo),u=(f.phaseFrom??0)+phase*((f.phaseTo??1)-(f.phaseFrom??0)),a=Math.max(0,Math.min(1,f.strength??.65));if(!a)return;
    const w=ctx.canvas.width,h=ctx.canvas.height;ctx.save();ctx.setTransform(1,0,0,1,0,0);
    if(f.kind==='warm'||f.kind==='cool'){ctx.globalCompositeOperation='soft-light';ctx.globalAlpha=a*.9;ctx.fillStyle=f.kind==='warm'?'#ffa94d':'#3276d4';ctx.fillRect(0,0,w,h);}
    if(f.kind==='flash'){ctx.globalAlpha=a*Math.exp(-u*6);ctx.fillStyle='white';ctx.fillRect(0,0,w,h);}
    if(f.kind==='bloom'){ctx.globalCompositeOperation='screen';const g=ctx.createRadialGradient(w*.41,h*.34,0,w*.41,h*.34,w*.7);g.addColorStop(0,'rgba(255,239,190,.8)');g.addColorStop(1,'rgba(216,232,213,0)');ctx.globalAlpha=a*(.62+.38*Math.sin(Math.PI*u));ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}
    if(f.kind==='ink'){
      ctx.globalAlpha=a*(.45+.55*Math.sin(Math.PI*u));const g=ctx.createRadialGradient(w*.5,h*.49,h*.22,w*.5,h*.49,w*.63);
      g.addColorStop(0,'rgba(23,36,33,0)');g.addColorStop(.56,'rgba(18,30,29,.18)');g.addColorStop(1,'rgba(13,24,22,.98)');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
      for(let i=0;i<32;i++){const side=i%4,k=((i*137)%101)/100,alpha=.07+(i%4)*.02,r=h*(.025+((i*37)%27)/210)*(.7+.3*Math.sin(Math.PI*u));const x=side===0?0:side===1?w:k*w,y=side===2?0:side===3?h:k*h;const d=ctx.createRadialGradient(x,y,0,x,y,r);d.addColorStop(0,'rgba(7,20,17,'+(alpha*3.7)+')');d.addColorStop(1,'rgba(7,20,17,0)');ctx.fillStyle=d;ctx.fillRect(x-r,y-r,r*2,r*2);}
    }ctx.restore();
  }
  function describe(shot,english,start=0){const f=shot?.block?.vfx;if(!f||!Object.hasOwn(kinds,f.kind))return '';
    const s=v=>Number((start+v*shot.duration).toFixed(3)),when=s(f.from??0)+'–'+s(f.to??1),pct=Math.round((f.strength??.65)*100);
    return english?when+' s: '+en[f.kind]+' at '+pct+'% strength.':when+' 秒出现'+kinds[f.kind]+'，强度 '+pct+'%。';}
  window.JJStageFX={kinds,paint,describe};
})();
