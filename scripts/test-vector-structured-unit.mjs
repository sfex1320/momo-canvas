/** P2c 单元断言的产品移植版；无本机证据亦可执行，不导入原型实现。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCore,backend} from './vector-structured-test-utils.mjs';
const api=await loadCore();
const {minimumSegments,fitPath,checkG1,cubicAt,pairTangents,continueStrokes,strokePaintOrder,normalizeLabel,mergeDetections,decideOrder,orderParts,validTJunction,voteParts,separateLaces,buildDrawingSources,fitDrawing,layeredSvg,components,extractContours}=api;
const geometry=api,strokeTools=api,metrics=api;
const renderSvg=(svg,w,h)=>backend.renderToPixels(svg,w,h);


test('有符号距离区分面向外和黑剪影向内的单侧 0.3px 限制',()=>{
  assert.equal(typeof geometry.signedPolylineDistance,'function');
  const distance=geometry.signedPolylineDistance([[0,0],[20,0],[20,20],[0,20]],true,1);
  assert.ok(distance([10,.8])>0);assert.ok(distance([10,-.8])<0);
  assert.ok(Math.abs(distance([-1,0])+1)<1e-9,'顶点切线延长线也必须返回真实的有符号距离');
  assert.equal(geometry.sidedFeasible([.8,-.2],'face',1),true);
  assert.equal(geometry.sidedFeasible([.2,-.31],'face',1),false);
  assert.equal(geometry.sidedFeasible([-.8,.2],'silhouette',1),true);
  assert.equal(geometry.sidedFeasible([-.2,.31],'silhouette',1),false);
});

test('实际 DP 对弯曲闭合面执行单侧检查，而非只报告偏差',()=>{
  const source=Array.from({length:180},(_,i)=>{const t=i*Math.PI/90,r=20+.75*Math.sin(5*t);return [30+r*Math.cos(t),30+r*Math.sin(t)];});
  for(const role of ['face','silhouette']) {
    const p=fitPath(source,true,{tolerance:1,sidePolicy:role,materialSide:1});
    assert.ok(p.sidedDeviation, '最终路径必须记录实际单侧测量');
    assert.ok(p.sidedDeviation[role==='face'?'outward':'inward']<=.3+1e-6);
    assert.equal(p.optimizer.sidePolicy,role);
  }
});

test('DP 使用全局最少分段，不被最长可行前缀误导', () => {
  const edges = new Set(['0,1','0,2','0,3','1,4','2,3','3,4','4,5','1,5']);
  const r = minimumSegments(6, (i,j) => edges.has(`${i},${j}`) ? {error:0,from:i,to:j} : null);
  assert.deepEqual(r.edges.map(e=>[e.from,e.to]), [[0,1],[1,5]]);
});
test('直线和椭圆优先采用几何原语', () => {
  const line = fitPath(Array.from({length:41},(_,i)=>[i,2*i]),false,{tolerance:1});
  assert.equal(line.segments.length,1); assert.equal(line.segments[0].type,'line');
  const oval = fitPath(Array.from({length:240},(_,i)=>[50+30*Math.cos(i*Math.PI/120),40+20*Math.sin(i*Math.PI/120)]),true,{tolerance:1});
  assert.equal(oval.primitive.type,'ellipse'); assert.equal(oval.anchors.length,4);
  assert.ok(oval.deviation.max<=1);
});
test('三次曲线拟合保留少量结点和 G1，记录真实双向误差', () => {
  const s={p0:[0,0],c1:[15,50],c2:[65,-30],p1:[80,20]};
  const p=fitPath(Array.from({length:161},(_,i)=>cubicAt(s,i/160)),false,{tolerance:1});
  assert.ok(p.anchors.length<=5); assert.ok(p.deviation.max<=1.05);
  assert.ok(checkG1(p).maxSin<1e-6);
});

test('开放圆弧优先采用圆弧原语，内部结点 G1 连续',()=>{
  const p=fitPath(Array.from({length:121},(_,i)=>[70+40*Math.cos(i*Math.PI/100),60+40*Math.sin(i*Math.PI/100)]),false,{tolerance:1});
  assert.equal(p.primitive.type,'circular-arc');assert.ok(p.anchors.length<=4);
  assert.ok(p.deviation.max<1);assert.ok(p.g1.maxSin<1e-6);
});


test('线宽在中心线邻域按像素 XOR 求解，保留最小值证据',()=>{
  assert.equal(typeof strokeTools.calibrateWidth,'function');
  const w=36,h=24,mask=new Uint8Array(w*h);
  for(let y=9;y<15;y++)for(let x=5;x<31;x++)mask[y*w+x]=1;
  const r=strokeTools.calibrateWidth([[8,12],[28,12]],mask,w,h,{maxWidth:10});
  assert.ok(Math.abs(r.width-6)<.51,JSON.stringify(r));
  assert.equal(r.method,'pixel-xor');assert.ok(r.samples>0);
  assert.equal(r.xor,Math.min(...r.candidates.map(c=>c.xor)));
});

test('沿程线宽变化超过 35% 时选择保留双侧轮廓的填充式笔触',()=>{
  assert.equal(typeof strokeTools.calibrateWidth,'function');
  const w=64,h=32,mask=new Uint8Array(w*h);
  for(let x=4;x<60;x++){const half=x<30?2:5;for(let y=16-half;y<16+half;y++)mask[y*w+x]=1;}
  const r=strokeTools.calibrateWidth([[8,16],[56,16]],mask,w,h,{maxWidth:14});
  assert.ok(r.variation>.35);assert.equal(r.paintMode,'filled');
  assert.ok(r.localWidths.length>=5);
});

test('X 交点按切线连续性配对而非相邻分支',()=>{
  assert.deepEqual(pairTangents([[1,0],[0,1],[-1,0],[0,-1]]).pairs,[[0,2],[1,3]]);
});
test('T 交点保留横笔连续，奇数分支剩一个端点',()=>{
  const p=pairTangents([[1,0],[-1,0],[0,1]]);
  assert.deepEqual(p.pairs,[[0,1]]); assert.deepEqual(p.unpaired,[2]);
});
test('交叉骨架四分支接成两根独立笔画且保留推断层序',()=>{
  const graph={nodes:[{id:0,type:'junction',position:[0,0]}],paths:[
    {from:0,to:null,points:[[0,0],[5,0],[10,0]],pixels:[0]},
    {from:0,to:null,points:[[0,0],[0,5],[0,10]],pixels:[1]},
    {from:0,to:null,points:[[0,0],[-5,0],[-10,0]],pixels:[2]},
    {from:0,to:null,points:[[0,0],[0,-5],[0,-10]],pixels:[3]},
  ]};
  const r=continueStrokes(graph);
  assert.equal(r.strokes.length,2);
  assert.deepEqual(r.strokes.map(s=>s.edgeIds.length),[2,2]);
  assert.equal(r.crossings[0].basis,'推断：后一根在上');
});

test('反向接续时像素样本顺序与笔画方向一致',()=>{
  const r=continueStrokes({nodes:[{id:0,type:'junction',position:[0,0]}],paths:[
    {from:0,to:null,points:[[0,0],[10,0]],pixels:[10,11]},
    {from:0,to:null,points:[[0,0],[0,10]],pixels:[20,21]},
    {from:0,to:null,points:[[0,0],[-10,0]],pixels:[30,31]},
    {from:0,to:null,points:[[0,0],[0,-10]],pixels:[40,41]},
  ]});
  assert.deepEqual(r.strokes[0].pixels,[11,10,30,31]);
});

test('鞋带绘制顺序服从连续像素证据，冲突关系明确舍弃',()=>{
  const r=strokePaintOrder(3,[{strokeIds:[0,1],upperStroke:0,basis:'像素连续性'},{strokeIds:[0,1],upperStroke:1,basis:'推断：后一根在上'},{strokeIds:[1,2],upperStroke:2,basis:'推断：后一根在上'}]);
  assert.deepEqual(r.order,[1,0,2]);assert.equal(r.rejected.length,1);
});


test('超过前景 30% 的掩码不参与竞争，多个主体子块归为一个组',()=>{
  const w=20,h=20,labels=new Int16Array(w*h),mask=new Uint8Array(w*h),a=new Uint8Array(w*h),b=new Uint8Array(w*h);
  for(let y=2;y<18;y++)for(let x=2;x<18;x++){labels[y*w+x]=2;mask[y*w+x]=1;}
  for(let y=6;y<10;y++)for(let x=4;x<8;x++){labels[y*w+x]=1;a[y*w+x]=1;}
  for(let y=12;y<16;y++)for(let x=12;x<16;x++){labels[y*w+x]=1;b[y*w+x]=1;}
  const r=voteParts({labels,palette:[{rgb:[255,255,255]},{rgb:[10,100,220]},{rgb:[0,0,0]}]},[
    {source:'whole',part:'主体',label:'cartoon body',mask,mask_pixels:256,box_xyxy:[2,2,18,18]},
    {source:'a',part:'主体',label:'stripes',mask:a,mask_pixels:16,box_xyxy:[4,6,8,10]},
    {source:'b',part:'主体',label:'stripes',mask:b,mask_pixels:16,box_xyxy:[12,12,16,16]},
  ],w,h);
  assert.equal(r.parts.filter(p=>p.part==='主体').length,1);
  assert.ok(r.diagnostics.fallbackOnlyMasks.includes('whole'));
  assert.ok(r.parts.find(p=>p.part==='主体').subparts.length>=2);
});

test('同标签框 NMS 及文字内部感叹号压制',()=>{
  const r=mergeDetections([
    {label:'text',score:.4,box_xyxy:[0,0,100,100],mask_pixels:6000},
    {label:'exclamation mark',score:.5,box_xyxy:[10,10,30,30],mask_pixels:250},
    {label:'shoe',score:.8,box_xyxy:[120,0,160,40],mask_pixels:1200},
    {label:'sole',score:.6,box_xyxy:[121,0,160,40],mask_pixels:1190},
    {label:'hand',score:.29,box_xyxy:[0,0,1,1],mask_pixels:1},
  ]);
  assert.equal(r.detections.length,3);
  assert.equal(r.detections.find(d=>d.label==='exclamation mark').part,'文字');
  assert.equal(normalizeLabel('three stripes block'),'主体');
});
test('T 接点可靠证据优先于先验，证据不足明确使用先验',()=>{
  const a={id:'hand',part:'手'},b={id:'arm',part:'手臂'};
  assert.equal(decideOrder(a,b,[]).upper,'hand');
  assert.equal(decideOrder(a,b,[{stemPart:'hand',barPart:'arm',confidence:.98,position:[10,10]}]).upper,'hand','骨架置信度不能替代轮廓复核');
  const r=decideOrder(a,b,[{stemPart:'hand',barPart:'arm',confidence:.98,position:[10,10],contourOcclusionConfirmed:true}]);
  assert.equal(r.upper,'arm'); assert.equal(r.basis,'T 接点');
});
test('层序循环时保留已接受证据，记录被舍弃关系',()=>{
  const parts=[{id:'a',part:'主体'},{id:'b',part:'手臂'},{id:'c',part:'手'}];
  const r=orderParts(parts,[{lower:'a',upper:'b',confidence:.9},{lower:'b',upper:'c',confidence:.8},{lower:'c',upper:'a',confidence:.5}]);
  assert.deepEqual(r.ordered.map(p=>p.id),['a','b','c']);
  assert.equal(r.rejected.length,1);
});

test('粗黑块的中轴分支不能冒充细轮廓 T 接点',()=>{
  assert.equal(validTJunction([1,3,8.25],6.32),false);
  assert.equal(validTJunction([2,2,2.2],3),true);
});

test('泛称 stripe 根据同图鞋/腿框归并，不把整鞋误建主体',()=>{
  const r=mergeDetections([{label:'shoe',score:.8,source:'shoe',box_xyxy:[10,10,60,60],mask_pixels:2000},{label:'stripe',score:.4,source:'stripe',box_xyxy:[11,11,59,59],mask_pixels:1900}]);
  assert.equal(r.detections.length,1);
  assert.equal(r.detections[0].part,'鞋');
});


test('X 接点上下两条完整填充笔触，原墨迹并集不丢失且两者都贯穿交点',()=>{
  const w=24,h=24,ink=new Uint8Array(w*h);
  for(let y=3;y<21;y++)for(let x=3;x<21;x++)if(Math.abs(x-12)<=1||Math.abs(y-12)<=1)ink[y*w+x]=1;
  const strokes=[{sourceStrokeIndex:0,width:3,points:[[4,12.5],[20,12.5]]},{sourceStrokeIndex:1,width:3,points:[[12.5,4],[12.5,20]]}],crossings=[{node:0,position:[12.5,12.5],strokeIds:[0,1],upperStroke:1,basis:'推断'}];
  const {entries}=separateLaces({strokes,crossings},ink,w,h);
  for(let i=0;i<ink.length;i++)assert.equal(Number(entries.some(e=>e.mask[i])),ink[i],'墨迹并集严格保持');
  for(const e of entries)for(let d=-1;d<=1;d++)assert.equal(e.mask[(12+d)*w+12],1,'下层交点不能挖断');
});

test('T 端点沿可见切线补入上层，记录真实端点与补全证据',()=>{
  const w=24,h=24,ink=new Uint8Array(w*h);for(let y=3;y<21;y++)for(let x=3;x<21;x++)if(Math.abs(y-12)<2||y>=12&&Math.abs(x-12)<2)ink[y*w+x]=1;
  const strokes=[{sourceStrokeIndex:0,width:3,points:[[12.5,20],[12.5,12.5]]},{sourceStrokeIndex:1,width:3,points:[[4,12.5],[20,12.5]]}],crossings=[{node:0,position:[12.5,12.5],strokeIds:[0,1],upperStroke:1,basis:'像素连续性'}];
  const {entries}=separateLaces({strokes,crossings},ink,w,h),e=entries[0];
  assert.equal(e.hiddenExtensions.length,1);assert.ok(e.centerline.at(-1)[1]<12.5);assert.equal(e.mask[11*w+12],1);
});

test('实际鞋带导出每配对链一个独立 path，隐藏上根后下根 X 交叉仍完整',async()=>{
  const w=48,h=48,N=w*h,labels=new Int16Array(N),owners=new Int16Array(N).fill(-1),coverages=[new Float32Array(N),new Float32Array(N)];
  for(let y=6;y<42;y++)for(let x=6;x<42;x++)if(Math.abs(x-24)<=2||Math.abs(y-24)<=2){const i=y*w+x;labels[i]=1;owners[i]=0;}
  for(let i=0;i<N;i++)coverages[labels[i]][i]=1;
  const palette=[{hex:'#ffffff',rgb:[255,255,255]},{hex:'#000000',rgb:[0,0,0]}],part={index:0,id:'part-lace-test',part:'鞋带',z:1,semanticNotes:[]},sources=buildDrawingSources({labels,coverages,palette},{owners,faces:[],black:1},{ordered:[part]},w,h),parts=fitDrawing(sources,1),plan={width:w,height:h,name:'X',parts,palette,white:0};
  const laces=parts[0].paths.filter(p=>p.role==='lace');assert.equal(laces.length,2);
  const svg=layeredSvg(plan);assert.equal((svg.match(/data-role="lace"/g)||[]).length,2);
  for(const lace of laces){const r=await renderSvg(layeredSvg({...plan,parts:[{...parts[0],paths:[{...lace,color:'#000000'}]}]}),w,h);assert.ok(r.rgba[(24*w+24)*4]<30,'逐根独立渲染在交点有实体');}
});


test('同部件两面间的黑分隔线以实际墨迹在面后绘制，不补成白面',async()=>{
  const w=60,h=44,N=w*h,labels=new Int16Array(N),owners=new Int16Array(N).fill(-1),coverages=[new Float32Array(N),new Float32Array(N)];
  const faces=[{owner:0,color:0,pixels:[]},{owner:0,color:0,pixels:[]}];
  for(let y=4;y<40;y++)for(let x=4;x<56;x++){const i=y*w+x;owners[i]=0;labels[i]=1;if(y>7&&y<36&&(x>7&&x<26||x>33&&x<52)){labels[i]=0;faces[x<30?0:1].pixels.push(i);}}
  for(let i=0;i<N;i++)coverages[labels[i]][i]=1;
  const palette=[{hex:'#ffffff',rgb:[255,255,255]},{hex:'#000000',rgb:[0,0,0]}],part={index:0,id:'part-test',part:'手',z:1,semanticNotes:[]},state={owners,faces,black:1,white:0,parts:[]};
  const source=buildDrawingSources({labels,coverages,palette},state,{ordered:[part]},w,h)[0];
  assert.ok(source.geometries.some(p=>p.role==='silhouette'&&p.description==='原像素墨迹'));
  const parts=fitDrawing([source],1),svg=layeredSvg({width:w,height:h,name:'test',parts,palette,white:0});
  assert.ok(svg.indexOf('data-role="face"')<svg.indexOf('data-role="silhouette"'),'实际墨迹在线色面上方');
  const r=await renderSvg(svg,w,h);assert.ok(r.rgba[(20*w+30)*4]<30);
});


test('核心漏黑、多黑分开计数，边界像素只进入旧漏黑口径',()=>{
  const w=12,h=10,labels=new Int16Array(w*h),rgba=new Uint8ClampedArray(w*h*4),palette=[{rgb:[255,255,255]},{rgb:[0,0,0]}];
  for(let y=2;y<8;y++)for(let x=2;x<8;x++)labels[y*w+x]=1;
  for(let i=0;i<labels.length;i++)rgba.set([...palette[labels[i]].rgb,255],i*4);
  rgba.set([255,255,255,255],(4*w+4)*4); // 核心漏黑
  rgba.set([255,255,255,255],(2*w+4)*4); // 边界漏黑
  rgba.set([0,0,0,255],(5*w+10)*4); // 核心多黑
  const r=metrics.coreBlackMetrics(labels,rgba,palette,1,w,h);
  assert.equal(r.coreMissingBlackPixels,1);assert.equal(r.coreExtraBlackPixels,1);
  assert.equal(r.renderMissingBlackPixels,2);
  assert.equal(r.diff[(4*w+4)*4],255);assert.equal(r.diff[(5*w+10)*4+2],255);
});


test('手的最近面归属不能越出检测局部抢占主体黑条纹',()=>{
  const w=60,h=50,labels=new Int16Array(w*h),hand=new Uint8Array(w*h),body=new Uint8Array(w*h);
  for(let y=6;y<42;y++)for(let x=6;x<54;x++){labels[y*w+x]=1;body[y*w+x]=1;}
  for(let y=22;y<33;y++)for(let x=24;x<36;x++){labels[y*w+x]=0;hand[y*w+x]=1;}
  for(let y=10;y<15;y++)for(let x=8;x<13;x++)labels[y*w+x]=0;
  const s=voteParts({labels,palette:[{rgb:[255,255,255]},{rgb:[0,0,0]}]},[
    {label:'hand',part:'手',source:'hand',box_xyxy:[22,20,38,35],mask_pixels:hand.reduce((a,b)=>a+b),mask:hand},
    {label:'body',part:'主体',source:'body',box_xyxy:[6,6,54,42],mask_pixels:body.reduce((a,b)=>a+b),mask:body},
  ],w,h);
  assert.notEqual(s.allParts[s.owners[10*w+30]].part,'手');
});

test('覆盖率 0.5 等值线含真正小数坐标，非像素台阶',()=>{
  const w=4,h=4,labels=new Int16Array(w*h),cov=new Float32Array(w*h);
  labels[5]=1;cov[5]=.8;cov[6]=.2;
  const cc=components(labels,w,h),region=cc.regions.find(r=>r.color===1);
  const curves=extractContours(region,cc.ids,labels,[new Float32Array(w*h),cov],w,h);
  assert.ok(curves[0].some(p=>Math.abs(p[0]-Math.round(p[0]))>.1));
});
test('没有任何 SAM 掩码时仍归属全部黑像素',()=>{
  const w=9,h=9,labels=new Int16Array(w*h);
  for(let y=2;y<7;y++)for(let x=2;x<7;x++)labels[y*w+x]=x===2||x===6||y===2||y===6?1:0;
  const p={labels,palette:[{rgb:[255,255,255]},{rgb:[0,0,0]}]};
  const s=voteParts(p,[],w,h);
  assert.equal(s.diagnostics.unassignedBlack,0);
  assert.ok(s.parts.length>0);
});

test('实心手臂种子不沿 SAM 边缘抢占手的细轮廓',()=>{
  const w=30,h=20,N=w*h,labels=new Int16Array(N),hand=new Uint8Array(N),arm=new Uint8Array(N);
  for(let y=5;y<=15;y++)for(let x=10;x<=22;x++){labels[y*w+x]=x===10||x===22||y===5||y===15?1:0;if(x>=11&&x<=21)hand[y*w+x]=1;arm[y*w+x]=1;}
  for(let y=8;y<=12;y++)for(let x=3;x<=10;x++){labels[y*w+x]=1;arm[y*w+x]=1;}
  const detections=[{label:'hand',part:'手',source:'h',score:.8,box_xyxy:[10,5,23,16],mask_pixels:121,mask:hand},{label:'arm',part:'手臂',source:'a',score:.7,box_xyxy:[3,5,23,16],mask_pixels:170,mask:arm}];
  const s=voteParts({labels,palette:[{rgb:[255,255,255]},{rgb:[0,0,0]}]},detections,w,h);
  assert.equal(s.allParts[s.owners[10*w+22]].part,'手');
});

test('未检测的实心主体不能全部被邻近的已检测手臂吞并',()=>{
  const w=40,h=20,N=w*h,labels=new Int16Array(N),arm=new Uint8Array(N);
  for(let y=3;y<17;y++)for(let x=3;x<25;x++)labels[y*w+x]=1;
  for(let y=8;y<13;y++)for(let x=25;x<36;x++){labels[y*w+x]=1;arm[y*w+x]=1;}
  const s=voteParts({labels,palette:[{rgb:[255,255,255]},{rgb:[0,0,0]}]},[{label:'arm',part:'手臂',source:'arm',score:.8,box_xyxy:[25,8,36,13],mask_pixels:55,mask:arm}],w,h);
  assert.equal(s.allParts[s.owners[10*w+10]].part,'主体');
  assert.equal(s.allParts[s.owners[10*w+32]].part,'手臂');
});

test('文字掩码漏掉的同一字块黑像素并入文字，不另建主体',()=>{
  const w=20,h=20,N=w*h,labels=new Int16Array(N),mask=new Uint8Array(N);
  for(let y=3;y<17;y++)for(let x=3;x<17;x++){labels[y*w+x]=1;if(x>=10)mask[y*w+x]=1;}
  const s=voteParts({labels,palette:[{rgb:[255,255,255]},{rgb:[0,0,0]}]},[{label:'text',part:'文字',source:'text',score:.8,box_xyxy:[3,3,17,17],mask_pixels:98,mask}],w,h);
  assert.equal(s.allParts[s.owners[10*w+6]].part,'文字');
});

test('无掩码按几何分组，至少两个部件且只输出合法 path',async()=>{
  const w=80,h=64,rgba=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=8;y<50;y++)for(let x=8;x<70;x++)if(x<30||x>46){const c=x===8||x===29||x===47||x===69||y===8||y===49?[0,0,0]:[25,100,220];rgba.set([...c,255],(y*w+x)*4);}
  const progress=[],r=await api.structuredRedraw({rgba,width:w,height:h},backend,p=>progress.push(p.stage));
  assert.ok(r.parts.length>=2);assert.ok(r.parts.every(p=>p.semantic===false&&/^部件 \d+$/.test(p.name)));
  assert.ok(!/<(?:image|use|rect|polygon|text)\b/i.test(r.svg));
  assert.equal((r.svg.match(/data-part-id=/g)||[]).length,r.parts.length,'部件层数量不变，允许内部填色/线条子组');
  assert.deepEqual(progress.filter((stage,i)=>stage!==progress[i-1]),['主色','部件','鞋带','层序','笔触','几何','补全','输出']);
  assert.ok(progress.filter(stage=>stage==='几何').length>1,'几何阶段逐轮廓上报，阶段顺序保持不变');
  assert.ok(r.plan.parts.every(p=>p.paths.length>0));assert.ok(JSON.stringify(r).length>0);
  assert.ok((await renderSvg(r.svg,w,h)).rgba.length===w*h*4);
});
test('参数与序列化预算明确拒绝，不截断结果',async()=>{
  for(const tolerance of [0.49,1.51,NaN,Infinity])await assert.rejects(api.structuredRedraw({rgba:new Uint8ClampedArray(64),width:4,height:4,options:{tolerance}},backend),/容差/);
  await assert.rejects(api.structuredRedraw({rgba:new Uint8ClampedArray(3),width:4,height:4},backend),/像素/);
  assert.throws(()=>api.assertResultSize({svg:'中'.repeat(8*1024*1024)}),/20MB/);
});

test('单色与双色输入不因空主色簇崩溃，回退没有语义先验',async()=>{
  for(const mode of ['white','two']){
    const w=32,h=32,rgba=new Uint8ClampedArray(w*h*4).fill(255);
    if(mode==='two')for(let y=6;y<26;y++)for(let x=6;x<26;x++)rgba.set([0,0,0,255],(y*w+x)*4);
    const r=await api.structuredRedraw({width:w,height:h,rgba},backend);
    assert.ok(r.parts.every(p=>p.semantic===false));
    assert.ok(r.plan.layers.accepted.every(r=>r.basis!=='先验'));
    assert.ok(Number.isFinite(r.metrics.color.maeRGB));
    assert.deepEqual(JSON.parse(JSON.stringify(r)).parts,r.parts);
    if(mode==='two')assert.ok(r.parts.length>=1);
  }
});

test('两遍欧氏距离变换与穷举像素距离一致，保留背景补边语义',()=>{
  const w=9,h=7,mask=Uint8Array.from({length:w*h},(_,i)=>i%11===0||i%13===0?0:1);
  for(const pad of [false,true]){
    const actual=api.distanceTransform(mask,w,h,pad);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let expected=pad?Math.min(x+1,y+1,w-x,h-y):Infinity;
      for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)if(!mask[yy*w+xx])expected=Math.min(expected,Math.hypot(x-xx,y-yy));
      assert.ok(Math.abs(actual[y*w+x]-expected)<1e-6);
    }
  }
});

test('全透明 RGBA 不伪造白色部件，明确拒绝且保留调用方像素',async()=>{
  const rgba=new Uint8ClampedArray(16*16*4),snapshot=rgba.slice();
  await assert.rejects(api.structuredRedraw({width:16,height:16,rgba},backend),/没有 Alpha≥128 的可见前景/);
  assert.deepEqual(rgba,snapshot);
});

test('纯自动缺少相邻接触证据时保留可见部件并报告未补全，不虚构接口',async()=>{
  const width=40,height=32,rgba=new Uint8ClampedArray(width*height*4).fill(255),mask=new Uint8Array(width*height);
  for(let y=8;y<24;y++)for(let x=6;x<34;x++){rgba.set([0,0,0,255],(y*width+x)*4);mask[y*width+x]=1;}
  const r=await api.structuredRedraw({width,height,rgba,masks:[{label:'shoe',score:.9,bbox:[6,8,34,24],mask}]},backend);
  const shoe=r.plan.parts.find(p=>p.part==='鞋');assert.ok(shoe?.paths.length);
  assert.ok(shoe.semanticNotes.some(n=>n.startsWith('未补全')&&n.includes('袜子')));
  assert.equal(r.plan.occlusion.length,0);assert.ok(Number.isFinite(r.metrics.color.maeRGB));
});
