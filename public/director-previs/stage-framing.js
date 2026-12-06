/* Composition guides and dialogue are composited after the camera pass. The
   stage, reference images and encoder use separate canvases. */
(function(scope){
  'use strict';
  const layoutCache=new WeakMap();
  function subjectLine(scene,time,track){
    const span=scope.JJFilmTimeline.shotAt(scene,time);
    if(!span)return '';
    const shot=span.shot,group=track?.segments?.[shot.momoSegment];
    if(!group)return shot.block?.line?.trim()||'';
    const original=group.shots.find(row=>row.id===shot.momoShot);
    let at;
    if(original){
      at=original.from+Math.min(span.frame-span.startFrame,span.frames-1)/span.frames*(original.to-original.from);
    }else{
      // A newly rebound shot has no source shot ID. Partition the source
      // segment among the shots assigned to it in this set, in film order.
      const spans=scope.JJFilmTimeline.spans(scene).filter(row=>row.shot.momoSegment===shot.momoSegment);
      const total=spans.reduce((sum,row)=>sum+row.frames,0);
      const prior=spans.filter(row=>row.index<span.index).reduce((sum,row)=>sum+row.frames,0);
      at=group.duration*(prior+span.frame-span.startFrame)/total;
    }
    return group.cues.filter(cue=>cue.startSec<=at+1e-7&&at+1e-7<cue.endSec).map(cue=>cue.text).join('\n');
  }

  function guides(ctx,w,h,top){
    const pen=Math.max(.7,Math.min(w,h)/650);
    ctx.lineWidth=pen;
    for(const [inset,color] of [[.05,'#68e7ff'],[.1,'#ffd373']]){
      ctx.setLineDash([]);ctx.strokeStyle='#172028da';ctx.lineWidth=pen*2.5;
      ctx.strokeRect(w*inset,h*inset,w*(1-2*inset),h*(1-2*inset));
      ctx.lineWidth=pen;ctx.strokeStyle=color;ctx.setLineDash(inset===.05?[]:[5*pen,3*pen]);
      ctx.strokeRect(w*inset,h*inset,w*(1-2*inset),h*(1-2*inset));
    }
    const y=h*(top ? .1 : .9);
    ctx.setLineDash([]);ctx.lineWidth=pen*2;ctx.strokeStyle='#ffd373';ctx.beginPath();
    ctx.moveTo(w*.36,y);ctx.lineTo(w*.64,y);ctx.stroke();
  }
  // Work in a 720-unit short edge for identical wrapping on the monitor and MP4.
  function write(ctx,w,h,text,size,top,sharedWrap){
    const lines=[],maxWidth=w*.8;
    function wrap(){
      lines.length=0;ctx.font='600 '+size+'px "Microsoft YaHei", sans-serif';
      const formatted=sharedWrap?sharedWrap(text,w,h,size/7.2):text;
      for(const paragraph of formatted.split(/\r?\n/)){
        let line='';
        for(const token of Array.from(paragraph)){
          if(line&&ctx.measureText(line+token).width>maxWidth){lines.push(line.trimEnd());line=token.trimStart();}
          else line+=token;
        }
        if(line)lines.push(line);
      }
    }
    const key=[text,w,h,size].join('\u0000'),cached=layoutCache.get(ctx);
    if(cached?.key===key){
      lines.push(...cached.lines);size=cached.size;
    }else{
      wrap();
      while(lines.length*size*1.27>h*.8&&size>1){size=Math.max(1,size*.85);wrap();}
      layoutCache.set(ctx,{key,lines,size});
    }
    ctx.font='600 '+size+'px "Microsoft YaHei", sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.strokeStyle='#18191ceb';ctx.fillStyle='#fff';ctx.lineWidth=Math.max(1.5,size*.105);
    const lineHeight=size*1.27,start=top?h*.1+lineHeight/2:h*.9-(lines.length-.5)*lineHeight;
    lines.forEach((line,i)=>{const y=start+i*lineHeight;ctx.strokeText(line,w/2,y);ctx.fillText(line,w/2,y);});
  }
  function overlay(canvas,scene,time,track,showGuides,showText){
    if(!showGuides&&!showText)return;
    const text=showText?subjectLine(scene,time,track):'';
    if(!showGuides&&!text)return;
    const ctx=canvas.getContext('2d'),scale=Math.min(canvas.width,canvas.height)/720;
    const w=canvas.width/scale,h=canvas.height/scale,style=track?.style,top=style?.position==='top';
    ctx.save();ctx.setTransform(scale,0,0,scale,0,0);
    if(showGuides)guides(ctx,w,h,top);
    if(text)write(ctx,w,h,text,7.2*(style?.fontPercent||4),top,track?.wrap);
    ctx.restore();
  }
  scope.MomoFraming={overlay,subjectLine};
})(window);
