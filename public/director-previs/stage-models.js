/* 一套可拾取的低面白模零件同时供 GPU、软件渲染和影片导出使用。 */
(function(scope){
  'use strict';
  const clay='#dadbd2',trim='#a1aaa4',dark='#69756f',light='#ebebe3',glass='#819b9c';
  const DEG=Math.PI/180;
  function drawProp(frame,o){
    const w=Math.max(.025,o.w),h=Math.max(.015,o.h),d=Math.max(.018,o.d),a=o.yaw*DEG,cs=Math.cos(a),sn=Math.sin(a);
    const world=([x,y,z])=>[o.x+cs*x*w+sn*z*d,(o.y||0)+y*h,o.z+cs*z*d-sn*x*w];
    const shape=(k,x,y,z,dx,dy,dz,color=clay)=>frame.formed(k,[x,y,z],[dx,dy,dz],color,world);
    const box=(...args)=>shape('box',...args),ball=(...args)=>shape('oval',...args),cyl=(...args)=>shape('cylinder',...args);
    const scale=Math.min(w,h,d),bar=(a,b,t=.055,c=trim)=>frame.link(world(a),world(b),t,t,c,'rod');
    const sides=[-1,1],color=/^#[\da-f]{6}$/i.test(o.color||'')?o.color:clay;
    function legs(y,max,x=.43,z=.40,t=.07){for(const i of sides)for(const j of sides)box(i*x,(max+y)/2,j*z,t,max-y,t,trim);}
    function wheels(x,y,z,r,thick){
      // Axles run along X. Use world metres to keep tires circular when the footprint changes.
      const at=world([x,y,z]),radius=r*Math.min(h,d);
      const point=(angle,offset)=>[at[0]+Math.cos(a)*offset+sn*radius*Math.cos(angle),at[1]+radius*Math.sin(angle),at[2]-sn*offset+cs*radius*Math.cos(angle)];
      for(let i=0;i<16;i++){const t=i*Math.PI/8,n=(i+1)*Math.PI/8;
        frame.link(point(t,0),point(n,0),thick,thick,dark,'cylinder');if(i%4===0)frame.link(at,point(t,0),thick*.42,thick*.42,trim,'cylinder');}
      frame.add('oval',at,[thick*1.60,thick*1.60,thick*1.60],trim);
    }
    switch(o.kind){
    case 'chair':
      legs(0,.48,.37,.38,.095);box(0,.50,0,.96,.095,.90,color);
      for(const x of sides)box(x*.37,.75,-.39,.075,.50,.075,trim);
      box(0,.86,-.41,.94,.25,.11,color);break;
    case 'sofa':
      legs(0,.16,.40,.34,.05);box(0,.27,0,.96,.30,.92,trim);
      for(const x of sides){shape('carriage',x*.205,.50,.055,.39,.20,.73,color);shape('carriage',x*.205,.77,-.35,.40,.42,.21,color);box(x*.45,.53,0,.1,.45,.89,color);}break;
    case 'bed':
      legs(0,.31,.44,.44,.07);box(0,.35,0,.96,.18,.98,trim);box(0,.53,0,.96,.19,.94,light);box(0,.65,-.46,1,.70,.065,color);
      for(const x of sides)ball(x*.23,.67,-.31,.39,.13,.19,light);box(0,.65,.15,.96,.07,.61,color);break;
    case 'shelf':
      for(const x of sides)box(x*.475,.50,0,.05,1,.98,trim);
      box(0,.51,-.46,.95,.93,.045,color);
      for(let i=0;i<5;i++)box(0,.028+i*.23,0,.95,.032,1,color);
      for(let row=0;row<3;row++)for(let i=0;i<6;i++){const dx=-.39+.12*i;
        box(dx,.130+row*.23,((i+row)%3-1)*.05,.068+.009*(i%2),.13+.022*(i%3),.53+.08*(i%2),[trim,clay,'#c5c7b9'][i%3]);}break;
    case 'counter':
      box(0,.49,0,.96,.90,.91,color);box(0,.96,0,1,.08,1,light);
      for(const x of [-.32,0,.32]){box(x,.5,.468,.306,.76,.025,trim);box(x,.51,.486,.29,.73,.018,color);box(x,.81,.50,.09,.018,.018,dark);}break;
    case 'board':
      for(const x of sides){box(x*.43,.44,0,.035,.86,.06,trim);box(x*.43,.034,0,.075,.05,.80,trim);}
      box(0,.67,0,1,.65,.11,clay);box(0,.67,.065,.96,.60,.018,'#828f88');box(0,.34,.1,.98,.025,.22,trim);break;
    case 'window':
      for(const x of [-.48,0,.48])box(x,.5,0,.042,1,.9,color);
      for(const y of [.024,.54,.976])box(0,y,0,.97,.047,.9,color);box(0,.025,.025,1.03,.05,1.10,trim);break;
    case 'stairs':
      for(let i=0;i<6;i++){const hh=(i+1)/6;box(0,hh/2,-.5+(i+.5)/6,1,hh,1/6,color);box(0,hh-.014,-.5+(i+.1)/6,1.005,.028,.03,trim);}break;
    case 'fridge':
      shape('carriage',0,.50,0,.97,.99,.91,color);box(0,.34,.46,.95,.63,.06,clay);box(0,.82,.46,.95,.30,.07,light);
      box(-.34,.51,.49,.04,.20,.045,dark);box(-.34,.76,.49,.04,.11,.045,dark);break;
    case 'stove':
      box(0,.46,0,.98,.9,.95,color);box(0,.95,0,1,.08,1,trim);box(0,.45,.48,.73,.46,.04,dark);box(0,.43,.505,.62,.31,.015,glass);
      for(const x of sides)for(const z of sides)cyl(x*.24,.994,z*.23,.25,.012,.26,dark);
      for(const x of [-.33,-.11,.11,.33])ball(x,.76,.507,.058,.057,.04,dark);break;
    case 'sink':
      box(0,.46,0,.88,.86,.86,color);box(0,.88,0,1,.13,.98,trim);ball(-.06,.945,.04,.67,.04,.53,dark);
      bar([.24,.90,-.32],[.24,1.06,-.32],.028);bar([.24,1.06,-.32],[.24,1.06,-.08],.028);break;
    case 'books':
      for(let i=0;i<3;i++){const x=i%2*.03,z=-i*.016;box(x,.14+i*.315,z,.94-i*.045,.21,.82+i*.05,light);
        for(const sign of sides)box(x,.14+i*.315+sign*.105,z,.98-i*.045,.045,.88+i*.05,i===1?trim:clay);box(x-.46+i*.02,.14+i*.315,z,.038,.23,.86,trim);}break;
    case 'cup':
      cyl(-.11,.48,0,.73,.91,.86,color);cyl(-.11,.942,0,.71,.02,.84,trim);cyl(-.11,.95,0,.57,.018,.70,dark);
      bar([.16,.77,0],[.41,.72,0],scale*.1);bar([.41,.72,0],[.41,.37,0],scale*.1);bar([.41,.37,0],[.18,.28,0],scale*.1);break;
    case 'bottle':
      cyl(0,.37,0,.89,.72,.89,color);ball(0,.72,0,.9,.26,.9,color);cyl(0,.85,0,.43,.17,.43,light);cyl(0,.96,0,.48,.08,.48,trim);break;
    case 'phone':
      box(0,.42,0,.98,.80,.98,dark);box(0,.87,.015,.88,.11,.88,glass);box(0,.97,-.435,.26,.03,.022,dark);break;
    case 'laptop':
      box(0,.037,0,1,.073,.97,trim);box(0,.082,-.04,.80,.021,.43,dark);box(0,.084,.30,.33,.016,.20,color);
      box(0,.54,-.47,.98,.89,.04,dark);box(0,.55,-.442,.90,.77,.013,glass);break;
    case 'deskLamp':
      cyl(0,.05,.12,.78,.1,.65,trim);bar([0,.08,.14],[0,.54,-.25],.028);bar([0,.54,-.25],[0,.88,.07],.026);
      shape('rod',0,.80,.17,.71,.30,.63,color);cyl(0,.666,.17,.63,.017,.54,light);break;
    case 'bag':
      shape('carriage',0,.45,.02,.88,.84,.72,color);shape('carriage',0,.34,.34,.70,.43,.32,trim);
      for(const x of sides){bar([x*.20,.79,-.20],[x*.32,.50,-.45],.038);bar([x*.32,.50,-.45],[x*.30,.11,-.25],.03);}
      bar([-.15,.82,0],[-.09,.96,0],.026);bar([-.09,.96,0],[.13,.96,0],.026);bar([.13,.96,0],[.16,.82,0],.026);break;
    case 'case':
      shape('carriage',0,.41,0,.94,.72,.88,color);for(const x of sides){bar([x*.215,.72,-.32],[x*.215,.97,-.32],.018);
        for(const z of sides)ball(x*.33,.044,z*.31,.115,.078,.17,dark);}
      box(0,.97,-.32,.47,.047,.15,dark);for(const x of [-.28,0,.28])box(x,.40,.455,.023,.51,.025,trim);break;
    case 'bowl':
      shape('rod',0,.5,0,1,.9,1,color);cyl(0,.974,0,.83,.034,.84,trim);cyl(0,.987,0,.65,.025,.67,dark);break;
    case 'basket':
      shape('carriage',0,.37,0,.98,.66,.95,color);box(0,.69,0,.84,.024,.77,trim);
      for(const x of sides)bar([x*.44,.65,0],[x*.25,.96,0],.028);bar([-.25,.96,0],[.25,.96,0],.028);break;
    case 'car':case 'van':{
      const van=o.kind==='van';shape('carriage',0,.41,0,.93,.38,.97,color);shape('carriage',0,van?.68:.65,van?-.035:-.06,.82,van?.56:.40,van?.83:.55,glass);
      box(0,van?.967:.85,van?-.035:-.06,.78,.055,van?.77:.45,color);
      for(const x of sides){for(const z of [-.30,.30])wheels(x*.45,.22,z,.205,.055);for(const z of [-.20,.03,.25])box(x*.414,van?.7:.66,z,.023,van?.36:.27,.02,trim);
        for(const z of sides)box(x*.33,.43,z*.488,.20,.09,.024,z===1?light:trim);}
      box(0,.31,.50,.45,.10,.018,dark);break;}
    case 'bike':{
      const a=[0,.40,-.30],b=[0,.40,.30],crank=[0,.36,.04],saddle=[0,.82,-.05],stem=[0,.80,.25];wheels(0,.34,-.30,.32,.043);wheels(0,.34,.30,.32,.043);
      for(const ends of [[a,saddle],[a,crank],[saddle,crank],[saddle,stem],[crank,stem],[stem,b]])bar(...ends,.036,trim);
      box(0,.84,-.06,.34,.05,.17,dark);bar(stem,[0,.97,.27],.028);bar([-.48,.97,.26],[.48,.97,.26],.03,dark);bar([-.25,.34,.04],[.25,.34,.04],.026);break;}
    case 'tree':
      shape('rod',0,.28,0,.135,.57,.15,trim);for(const sign of sides)bar([0,.35,0],[sign*.24,.61,sign*.10],.07,trim);
      for(const one of [[0,.75,0,.73,.50,.8],[-.22,.68,.11,.54,.37,.57],[.23,.68,-.07,.53,.41,.61],[.04,.92,.05,.42,.16,.46]])ball(...one,'#b7bfaf');break;
    case 'planter':
      shape('carriage',0,.30,0,.96,.55,.92,trim);box(0,.57,0,.86,.04,.8,dark);for(const i of [-1,0,1])ball(i*.26,.74,(i%2)*.08,.44,.45,.57,'#b9c2af');break;
    case 'fence':
      for(const x of [-.48,-.24,0,.24,.48]){box(x,.50,0,.045,.90,.72,color);shape('ear',x,.95,0,.046,.10,.72,color);}
      for(const y of [.32,.72])box(0,y,-.21,.99,.105,.39,trim);break;
    case 'streetlamp':
      cyl(-.19,.031,0,.47,.062,.82,trim);cyl(-.19,.49,0,.13,.92,.18,trim);bar([-.19,.92,0],[.27,.97,0],.066);ball(.26,.94,0,.50,.09,.78,color);break;
    case 'sign':
      cyl(0,.028,0,.57,.056,.78,trim);cyl(0,.53,0,.08,.90,.15,trim);box(0,.80,0,1,.36,.12,color);box(0,.87,.073,.78,.045,.025,trim);box(0,.76,.073,.58,.028,.018,trim);break;
    case 'cart':
      for(const x of sides)for(const z of sides)ball(x*.40,.08,z*.38,.16,.15,.11,dark);
      box(0,.20,0,1,.09,.98,trim);box(0,.61,0,.99,.07,.96,color);legs(.20,.63,.42,.40,.035);
      for(const x of sides)bar([x*.41,.62,-.39],[x*.41,.95,-.45],.028);bar([-.41,.95,-.45],[.41,.95,-.45],.034,dark);break;
    case 'tent':
      for(const s of sides){const transform=([x,y,z])=>world([s*(.48-.45*y)+x,y,z]);frame.formed('box',[0,.52,0],[.027,.97,.98],s>0?clay:trim,transform);
        bar([s*.47,.02,.47],[0,.99,.47],.035);bar([s*.47,.02,-.47],[0,.99,-.47],.035);}
      box(0,.027,0,.99,.045,.98,trim);bar([0,1,-.5],[0,1,.5],.042);break;
    case 'tripodCamera':
      for(const [x,z] of [[-.45,-.35],[.45,-.35],[0,.48]])bar([x,.01,z],[0,.65,0],.043);
      cyl(0,.69,0,.23,.12,.22,trim);box(0,.84,-.06,.49,.20,.46,dark);box(.10,.978,-.02,.27,.04,.18,trim);
      bar([0,.84,.11],[0,.84,.44],.15,dark);bar([0,.84,.38],[0,.84,.45],.18,trim);break;
    case 'boom':
      for(const [x,z] of [[-.46,.33],[-.05,.4],[-.27,-.45]])bar([x,.01,z],[-.28,.14,0],.025);bar([-.28,.04,0],[-.28,.85,0],.027);
      bar([-.46,.75,0],[.39,.98,0],.024);bar([.37,.98,-.03],[.47,.95,.18],.094,dark);break;
    case 'clapper':
      box(0,.43,0,.99,.76,.60,dark);box(0,.88,0,.98,.15,.86,color);
      for(const x of [-.36,-.09,.18,.41])box(x,.88,.44,.10,.15,.025,dark);
      for(const y of [.25,.44,.60])box(0,y,.31,.81,.018,.016,light);break;
    case 'roadcase':
      box(0,.53,0,.94,.84,.91,trim);for(const t of [.12,.67,.94])box(0,t,0,1,.037,1,light);
      for(const x of sides)for(const z of sides){box(x*.467,.52,z*.45,.04,.81,.07,light);ball(x*.35,.055,z*.34,.10,.10,.11,dark);}
      for(const x of sides)box(x*.30,.69,.47,.09,.09,.035,dark);break;
    case 'screen':
      for(const [x,z] of [[-.39,.41],[.39,.41],[0,-.40]])bar([x,.01,z],[0,.17,0],.024);bar([0,.06,0],[0,.82,0],.026);
      ball(0,.65,0,.97,.68,.09,trim);ball(0,.65,.027,.91,.63,.06,light);break;
    default:return false;
    }return true;
  }

  function drawAnimal(frame,a,time,index){
    if(!['horse','deer','rabbit','bird'].includes(a.model))return false;
    const h=scope.JJSets.heights[a.model]*a.physicalScale/(a.model==='deer'?1.18:1),headTurn=(a.rig.headYaw||0)*DEG,tilt=(a.rig.headPitch||0)*DEG;
    const c=Math.cos(a.yaw*DEG),s=Math.sin(a.yaw*DEG),color=a.color||clay;
    const world=([x,y,z])=>[a.x+(x*c+z*s)*h,a.y+y*h,a.z+(z*c-x*s)*h];
    
    const body=(kind,x,y,z,dx,dy,dz,tint=color)=>frame.formed(kind,[x,y,z],[dx,dy,dz],tint,world);
    const link=(p,q,t,alt=color)=>frame.link(world(p),world(q),t*h,t*h,alt,'rod');
    const walk=a.pose==='walk'?Math.sin(time*5.2+index):0,sides=[-1,1];
    const pin=(key,p)=>frame.pin(a.id,key,world(p));
    const rabbit=a.model==='rabbit',bird=a.model==='bird',horse=a.model==='horse';
    const neck=bird?[0,.59,.12]:rabbit?[0,.52,.16]:[0,.70,.17];
    const headSpace=p=>{const x=p[0]-neck[0],y=p[1]-neck[1],z=p[2]-neck[2],y1=y*Math.cos(tilt)-z*Math.sin(tilt),z1=z*Math.cos(tilt)+y*Math.sin(tilt);
      const dip=(a.neckDip||0)/h;return [neck[0]+x*Math.cos(headTurn)+z1*Math.sin(headTurn),neck[1]+y1-dip,neck[2]+z1*Math.cos(headTurn)-x*Math.sin(headTurn)+dip*.24];};
    const hf=(k,x,y,z,dx,dy,dz,col=color)=>frame.formed(k,[x,y,z],[dx,dy,dz],col,p=>world(headSpace(p)));
    const hl=(p,q,t,col=color)=>link(headSpace(p),headSpace(q),t,col);
    if(bird){
      body('oval',0,.44,0,.49,.49,.85);hf('oval',0,.72,.23,.39,.41,.40);frame.formed('ear',[0,0,0],[.13,.26,.10],trim,([x,y,z])=>world(headSpace([x,.71+z,.46+y])));
      for(const sign of sides){body('flank',sign*.20,.45,-.08,.08,.33,.65,trim);hf('oval',sign*.15,.76,.34,.061,.060,.050,dark);
        link([sign*.09,.31,0],[sign*.10,.064,.02+walk*sign*.08],.035,trim);for(const n of [-1,0,1])link([sign*.1,.058,.02+walk*sign*.08],[sign*.1+n*.07,.025,.14+walk*sign*.08],.022,trim);}
      link([0,.48,-.30],[0,.56,-.68],.12,trim);
    }else if(rabbit){
      body('oval',0,.34,-.045,.51,.56,.83);hf('oval',0,.54,.28,.42,.42,.41);
      for(const sign of sides){hf('oval',sign*.11,.78,.23,.12,.44,.102);hf('oval',sign*.11,.79,.277,.072,.34,.033,trim);
        hf('oval',sign*.147,.595,.38,.050,.05,.047,dark);body('oval',sign*.194,.23,-.24,.24,.39,.51);
        body('oval',sign*.18,.08,-.07+walk*sign*.08,.17,.13,.43);body('oval',sign*.106,.078,.29-walk*sign*.07,.14,.12,.28);}
      hf('oval',0,.49,.48,.078,.045,.056,dark);body('oval',0,.36,-.44,.18,.18,.16,light);
    }else{
      const length=horse?.83:.66,hip=horse?.53:.48,front=horse?.30:.23;
      body('flank',0,.57,0,horse?.31:.23,horse?.36:.29,length);link([0,.65,.18],headSpace([0,.85,.29]),horse?.18:.13);
      hf('oval',0,.865,.33,horse?.19:.18,.20,horse?.29:.24);hf('oval',0,.80,.46,horse?.14:.115,horse?.17:.112,horse?.25:.17);
      hf('oval',0,.785,.558,horse?.12:.095,.074,.075,trim);
      for(const sign of sides){hf('ear',sign*.06,.962,.28,.075,.12,.062);hf('oval',sign*.081,.89,.391,.029,.032,.025,dark);
        const k=sign===1?'R':'L';
        for(const fore of [false,true]){
          const z=fore?front:-front,j=fore?'arm':'hip',bend=(a.rig[(fore?'elbow':'knee')+k]||0)*DEG,shift=walk*sign*(fore?1:-1);
          const shoulder=[sign*.10,fore?.62:hip,z],knee=[sign*.11,.32,z+(fore?-.045:.105)+shift*.058],ankle=[sign*.11,.084+Math.max(0,shift)*.05,z+shift*.12+Math.sin(bend)*.075];
          link(shoulder,knee,horse?.087:.066);link(knee,ankle,horse?.050:.041,trim);body('carriage',ankle[0],ankle[1]-.045,ankle[2]+.012,.068,.070,.098,dark);
          pin(j+k,shoulder);pin((fore?'elbow':'knee')+k,knee);pin((fore?'hand':'ankle')+k,ankle);
        }
        if(!horse){const start=[sign*.055,.935,.28],tip=[sign*.18,1.12,.17];hl(start,tip,.021,trim);hl([sign*.12,1.03,.21],[sign*.17,1.10,.32],.016,trim);hl(tip,[sign*.20,1.18,.21],.016,trim);}
      }
      if(horse){for(let i=0;i<4;i++)body('oval',0,.71+i*.034,.14+i*.027,.10,.17,.13,trim);link([0,.66,-.34],[.025,.32,-.47],.086,trim);body('oval',.025,.32,-.47,.115,.25,.11,trim);}
      else link([0,.59,-.28],[0,.64,-.40],.066,light);
    }
    pin('lean',[0,.41,0]);frame.pin(a.id,'headYaw',world(headSpace(bird?[0,.72,.36]:rabbit?[0,.56,.40]:[0,.86,.44])));frame.pin(a.id,'headPitch',world(neck));return true;
  }
  // Two-bone reach: the target is bounded by the upper-arm and forearm lengths.
  function reachArm(frame,a,shoulder,elbow,wrist,ms,color,joint){
    const cue=a.reach;if(!cue||cue.w<=0)return false;
    const norm=v=>Math.hypot(...v),diff=(p,q)=>p.map((x,i)=>x-q[i]);
    const L=norm(diff(elbow,shoulder)),F=norm(diff(wrist,elbow)),dest=[cue.x,cue.y,cue.z];
    const v=dest.map((x,i)=>wrist[i]+(x-wrist[i])*cue.w-shoulder[i]),distance=norm(v);
    if(distance<.00001)return false;const u=v.map(x=>x/distance),d=Math.max(Math.abs(L-F)+.0001,Math.min(L+F-.00001,distance));
    const end=shoulder.map((x,i)=>x+u[i]*d);
    let side=diff(elbow,shoulder),dot=side.reduce((n,x,i)=>n+x*u[i],0);side=side.map((x,i)=>x-u[i]*dot);
    if(norm(side)<.0001){const ref=Math.abs(u[1])<.85?[0,-1,0]:[1,0,0];dot=ref.reduce((n,x,i)=>n+x*u[i],0);side=ref.map((x,i)=>x-u[i]*dot);}
    const n=norm(side),along=(L*L-F*F+d*d)/(2*d),arc=Math.sqrt(Math.max(0,L*L-along*along));
    const mid=shoulder.map((x,i)=>x+u[i]*along+side[i]*arc/n);
    frame.add('oval',shoulder,[.134*ms,.128*ms,.12*ms],color,a.yaw);frame.link(shoulder,mid,.105*ms,.111*ms,color);
    frame.add('oval',mid,[.075*ms,.074*ms,.077*ms],joint,a.yaw);frame.link(mid,end,.09*ms,.093*ms,color);
    frame.add('oval',end,[.081*ms,.063*ms,.122*ms],color,a.yaw);
    frame.pin(a.id,'armR',shoulder);frame.pin(a.id,'elbowR',mid);frame.pin(a.id,'handR',end);return true;
  }
  scope.JJStageModels=Object.freeze({drawProp,drawAnimal,reachArm});
})(window);
