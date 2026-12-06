/* Describe the poses actually rendered on the 24 fps timeline. */
(function(scope) {
  'use strict';

  const finite = Number.isFinite;
  const number = x => String(Math.round(x * 100) / 100);
  const seconds = x => String(Math.round(x * 1000) / 1000);
  const angleStep = (a,b) => ((b-a+540)%360+360)%360-180;
  const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);

  function takeSamples(scene,shot,kind,obj,keys) {
    const motion=scope.JJMotion, fps=scope.JJFilmTimeline.FPS;
    const first=Math.round(motion.timeAt(scene,shot,0)*fps),last=Math.round(motion.timeAt(scene,shot,1)*fps);
    const frames=new Set([first,last]);
    for(const key of keys)frames.add(Math.round(motion.timeAt(scene,shot,key.u)*fps));
    const anchors=[...frames].sort((a,b)=>a-b);
    // Subdivide even two-key takes. A cubic can bow out and return to its chord.
    for(let i=1;i<anchors.length;i++){
      const a=anchors[i-1],b=anchors[i],pieces=Math.min(b-a,anchors.length<7?8:4);
      for(let j=1;j<pieces;j++)frames.add(Math.round(a+(b-a)*j/pieces));
    }
    return [...frames].sort((a,b)=>a-b).map(f=>{
      const time=f/fps;
      return {...motion.pose(scene,kind,obj.id,time),time};
    });
  }

  // Chunks separated by a hold or a genuine change of direction get their own timing.
  function movingRuns(points,sign) {
    const runs=[];
    let begin=0,lastSign=0;
    for(let i=1;i<points.length;i++){
      const direction=sign(points[i-1],points[i]);
      if(direction!==lastSign){
        if(lastSign)runs.push(points.slice(begin,i));
        begin=i-1;
        lastSign=direction;
      }
    }
    if(lastSign)runs.push(points.slice(begin));
    return runs;
  }

  function headingAt(scene,time) {
    const cam=scope.JJPrevisRender.cameraAt(scene,time);
    return Math.atan2(cam.aimX-cam.x,cam.aimZ-cam.z);
  }

  function planeDescription(points,yaw,en) {
    const a=points[0],b=points.at(-1),chord=distance(a,b);
    let length=0,far=a;
    for(let i=1;i<points.length;i++){
      length+=distance(points[i-1],points[i]);
      if(distance(a,points[i])>distance(a,far))far=points[i];
    }
    if(length<.025)return '';
    const span=distance(a,far),axis=chord>span*.15?b:far,axisLength=distance(a,axis);
    if(axisLength<.012)return '';
    const ux=(axis.x-a.x)/axisLength,uz=(axis.z-a.z)/axisLength;
    let left=0,right=0,leftPeak=a,rightPeak=a,turn=null,dir=0;
    for(let i=1;i<points.length;i++){
      const p=points[i],side=(p.x-a.x)*uz-(p.z-a.z)*ux;
      if(side<left){left=side;leftPeak=p;}
      if(side>right){right=side;rightPeak=p;}
      const travel=(p.x-points[i-1].x)*ux+(p.z-points[i-1].z)*uz;
      if(Math.abs(travel)>.001){
        const next=Math.sign(travel);
        if(dir&&next!==dir&&!turn)turn=points[i-1];
        dir=next;
      }
    }
    // All directions refer to the opening camera so a panning camera cannot invert the labels.
    function offset(point,relative=false) {
      const x=point.x-a.x,z=point.z-a.z,across=x*Math.cos(yaw)-z*Math.sin(yaw),depth=x*Math.sin(yaw)+z*Math.cos(yaw);
      const threshold=Math.max(.015,Math.hypot(x,z)*.08),bits=[];
      if(Math.abs(across)>threshold){
        const amount=number(Math.abs(across));
        bits.push(en?amount+' m '+(across>0?'right':'left'):relative?(across>0?'右侧 ':'左侧 ')+amount+' 米':(across>0?'向右横移 ':'向左横移 ')+amount+' 米');
      }
      if(Math.abs(depth)>threshold){
        const amount=number(Math.abs(depth));
        bits.push(en?amount+' m '+(depth>0?'forward':'back'):relative?(depth>0?'前方 ':'后方 ')+amount+' 米':(depth>0?'沿视线前移 ':'逆视线后移 ')+amount+' 米');
      }
      return bits.join(en?' and ':'、');
    }
    const tolerance=Math.max(.035,span*.035);
    const bends=[...(left < -tolerance?[leftPeak]:[]),...(right > tolerance?[rightPeak]:[])].sort((x,y)=>x.time-y.time);
    const closed=chord<Math.max(.018,span*.035);
    if(bends.length || (turn&&length>chord+.03)){
      const via=bends.length?bends:[turn];
      const markers=via.filter(p=>p!==a&&p!==b).map(p=>en?
        offset(p,true)+' from the start at '+seconds(p.time)+' s':
        seconds(p.time)+' 秒经过起点'+offset(p,true)+'处');
      const path=bends.length?(en?'follow a curved path':'沿弧线移动'):(en?'reverse along the same line':'沿原线折返');
      const finish=closed?(en?'returning to the start':'收在起点'):(en?'finishing '+offset(b,true)+' from the start':'收在起点'+offset(b,true)+'处');
      if(en)return path+(markers.length?' via '+markers.join(' and '):'')+', '+finish;
      return [path,...markers,finish].join('，');
    }
    const destination=offset(b);
    return destination?(en?'move ':'')+destination:'';
  }

  function laneEvents(samples,axis,kind,row,en) {
    const angle=axis==='yaw'||axis==='roll',resolution=axis==='y'?.005:.15;
    if(!samples.every(p=>finite(p[axis])))return;
    let last=samples[0][axis];
    const points=samples.map((p,i)=>{
      if(i)last=angle ? last+angleStep(samples[i-1][axis],p[axis]) : p[axis];
      return {v:last,time:p.time};
    });
    const runs=movingRuns(points,(a,b)=>Math.abs(b.v-a.v)>.00001?Math.sign(b.v-a.v):0)
      .filter(run=>Math.abs(run.at(-1).v-run[0].v)>resolution);
    if(!runs.length)return;
    const measure=axis==='y'?(en?' m':' 米'):'°';
    function action(a,b){
      const up=b.v>a.v,amount=number(Math.abs(b.v-a.v))+'°',from=number(a.v),to=number(b.v);
      if(axis==='y')return en?(up?'rise':'descend')+' from '+from+' to '+to+' m':'从 '+from+' 米'+(up?'升至 ':'降至 ')+to+' 米';
      if(axis==='yaw'){
        const absolute=((b.v+540)%360+360)%360-180;
        const heading=Math.abs(absolute)<.05?(en?' to face along the set axis':'，转回场地纵深方向'):
          (en?' to face '+number(Math.abs(absolute))+'° '+(absolute>0?'right':'left')+' of the set axis':'，末端朝场地纵轴'+(absolute>0?'右侧 ':'左侧 ')+number(Math.abs(absolute))+'°');
        if(kind==='shots')return (en?'pan '+(up?'right ':'left ')+amount:(up?'向右摇':'向左摇')+amount)+heading;
        if(kind==='lights')return (en?'swing the beam '+(up?'right ':'left ')+amount:'光束'+(up?'向右转':'向左转')+amount)+heading;
        return en?'turn '+(up?'right ':'left ')+amount:(up?'向右转':'向左转')+amount;
      }
      if(axis==='pitch')return en?(kind==='lights'?'tilt the beam ':'tilt ')+(up?'up ':'down ')+amount:
        (kind==='lights'?'光束': '镜头')+(up?'上仰':'下俯')+amount;
      if(axis==='fov')return en?(up?'widen':'narrow')+' the vertical field of view from '+from+'° to '+to+'°':'垂直视角由 '+from+'°'+(up?'放宽到 ':'收窄到 ')+to+'°';
      return en?'roll '+(up?'+':'−')+amount:'光轴滚转 '+(up?'+':'−')+amount;
    }
    if(runs.length<=4){
      for(const run of runs)row(run[0].time,run.at(-1).time,action(run[0],run.at(-1)));
      return;
    }
    const a=runs[0][0],b=runs.at(-1).at(-1),low=number(Math.min(...points.map(p=>p.v))),high=number(Math.max(...points.map(p=>p.v)));
    const label=({y:['高度','height'],yaw:['水平朝向','heading'],pitch:['俯仰角','pitch'],roll:['滚转角','roll'],fov:['垂直视角','vertical field of view']})[axis][en?1:0];
    row(a.time,b.time,en?'vary '+label+' between '+low+' and '+high+measure+', ending at '+number(b.v)+measure:label+'在 '+low+'–'+high+measure+' 之间变化，末值 '+number(b.v)+measure);
  }

  function tell(scene,shot,english=false,nameFor) {
    const motion=scope.JJMotion,timeline=scope.JJFilmTimeline;
    if(!motion||!timeline||!shot)return '';
    const events=[],en=!!english,span=timeline.bounds(scene,shot);
    if(scope.JJShotLighting)scene=scope.JJShotLighting.view(scene,shot);
    if(!span)return '';
    let heading;
    const name=(kind,obj)=>{
      if(kind==='shots')return en?'the camera':'摄影机';
      const parts=String(obj.name||'').split(/\s*\|\|\s*/);
      let label=nameFor?.(kind,obj)||(en?(parts[1]||scope.JJPrevis?.word?.(parts[0])||parts[0]):parts[0]);
      if(kind==='lights'){
        if(en&&/^(key light|fill light|rim light|point light|spotlight)$/i.test(label))label='the '+label;
        if(scene.lights.filter(l=>l.name===obj.name).length>1){
          const ordinal=1+scene.lights.findIndex(l=>l.id===obj.id);
          label+=en?' (lamp '+ordinal+')':'（灯 '+ordinal+'）';
        }
      }
      return label;
    };
    for(const kind of ['shots','lights','actors','props']){
      for(const obj of kind==='shots'?[shot]:scene[kind]||[]){
        const keys=motion.track(shot,kind,obj.id);
        if(!keys?.length || (kind==='lights'&&obj.power===0))continue;
        if((kind==='actors'||kind==='props')&&timeline.endpoints(scene,shot,obj)?.start.visible===false)continue;
        const samples=takeSamples(scene,shot,kind,obj,keys),who=name(kind,obj),segments=new Map();
        const row=(start,end,words)=>{
          if(!words)return;
          const key=start+'|'+end;
          if(!segments.has(key))segments.set(key,{start,end,who,bits:[]});
          segments.get(key).bits.push(words);
        };
        const runs=movingRuns(samples,(a,b)=>distance(a,b)>.00001?1:0);
        if(runs.length){
          heading??=headingAt(scene,span.start);
          const describe=run=>{
            const move=planeDescription(run,heading,en);
            return move ? (en?move+' in the opening camera’s horizontal axes':'按起幅机位的水平方向，'+move) : '';
          };
          if(runs.length<=4){
            for(const run of runs)row(run[0].time,run.at(-1).time,describe(run));
          }else{
            const active=runs.flat(),summary=describe(active);
            row(active[0].time,active.at(-1).time,summary+(en?', pausing between moves':'，移动间有停顿'));
          }
        }
        laneEvents(samples,'y',kind,row,en);
        if(kind!=='lights'||obj.kind!=='point')laneEvents(samples,'yaw',kind,row,en);
        if(kind==='shots'||kind==='lights'&&obj.kind!=='point')laneEvents(samples,'pitch',kind,row,en);
        if(kind==='shots'){
          laneEvents(samples,'roll',kind,row,en);
          laneEvents(samples,'fov',kind,row,en);
        }
        if(!segments.size){
          const first=samples[0],last=samples.at(-1),fields=new Set(keys.flatMap(Object.keys)),fixed=[];
          if(fields.has('x')||fields.has('z'))fixed.push((en?'floor position':'地面位置')+' (X '+number(first.x)+', Z '+number(first.z)+(en?' m)':' 米)'));
          if(fields.has('y'))fixed.push((en?'height ':'高度 ')+number(first.y)+(en?' m':' 米'));
          if(fields.has('yaw')&&!(kind==='lights'&&obj.kind==='point'))fixed.push((en?'heading ':'水平朝向 ')+number(first.yaw)+'°');
          if(fields.has('pitch')&&!(kind==='lights'&&obj.kind==='point'))fixed.push((en?'pitch ':'仰俯角 ')+number(first.pitch)+'°');
          if(fields.has('roll'))fixed.push((en?'roll ':'滚转 ')+number(first.roll)+'°');
          if(fields.has('fov'))fixed.push((en?'vertical field of view ':'垂直视角 ')+number(first.fov)+'°');
          if(fixed.length)row(first.time,last.time,(en?'hold ':'保持')+fixed.join(en?', ':'、'));
        }
        events.push(...segments.values());
      }
    }
    return events.sort((a,b)=>a.start-b.start||a.end-b.end).map(({start,end,who,bits})=>{
      const at=start===end?seconds(start):seconds(start)+'–'+seconds(end);
      if(!en)return at+' 秒，'+who+bits.join('，')+'。';
      const combined=bits.length>2?bits.slice(0,-1).join(', ')+', and '+bits.at(-1):bits.join(' and ');
      return at+' s, have '+who+' '+combined+'.';
    }).join(en?' ':'');
  }

  scope.JJMotionDescription=Object.freeze({tell});
})(globalThis);
