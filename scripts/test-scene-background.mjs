import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=await mkdtemp(join(tmpdir(),'momo-scene-background-'));
try {
  const result=await build({stdin:{contents:'export * from "./src/core/sceneComposite/background"; export * from "./src/core/sceneComposite/state"; export * from "./src/core/sceneComposite/bindings";',resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false});
  const file=join(dir,'test.cjs');await writeFile(file,result.outputFiles[0].contents);const s=require(file);
  const input=(src,nodeId)=>({src,label:src,nodeId});
  const base=s.normalizeScene({background:input('a','a'),extraBackgrounds:[input('b','b')]});
  assert.deepEqual(s.sceneBackgrounds(base).map(s=>s.src),['a','b']);
  assert.equal(s.backgroundSourceKey(base),s.backgroundSourceKey({...base,backgroundMode:undefined,backgroundLayout:undefined}));
  assert.equal(s.sceneSignature(base),s.sceneSignature({...base,backgroundMode:undefined,backgroundLayout:undefined}));
  const old=s.normalizeScene({background:input('single')});
  assert.equal(s.sceneSignature(old),s.sceneSignature({...old,extraBackgrounds:undefined,backgroundMode:undefined,backgroundLayout:undefined}));
  for(const patch of [{extraBackgrounds:[input('c','b')]},{extraBackgrounds:[input('b','c')]},{extraBackgrounds:[{...input('b','b'),slot:'other'}]},{backgroundMode:'layout'},{backgroundLayout:'vertical'},{fusionModelId:'new'}]) {
    assert.notEqual(s.backgroundSourceKey(base),s.backgroundSourceKey({...base,...patch}));
    assert.notEqual(s.sceneSignature(base),s.sceneSignature({...base,...patch}));
  }
  const fused={...base,fusedBackground:{src:'fused',key:s.backgroundSourceKey(base),width:200,height:100}};
  assert.equal(s.hasCurrentFusion(fused),true);assert.equal(s.effectiveBackgroundSrc(fused),'fused');
  assert.equal(s.effectiveBackgroundSrc(base),undefined);assert.equal(s.effectiveBackgroundSrc(old),'single');
  assert.notEqual(s.sceneSignature(fused),s.sceneSignature(base));
  for(const patch of [{extraBackgrounds:[input('new','b')]},{backgroundMode:'layout'},{fusionModelId:'new'},{background:input('b','b'),extraBackgrounds:[input('a','a')]}]) assert.equal(s.hasCurrentFusion({...fused,...patch}),false);
  assert.equal(s.backgroundSourceKey(base),s.backgroundSourceKey(fused));
  assert.ok(s.backgroundSourceKey({...base,background:input('x'.repeat(50000))}).length<100);
  for(const extraBackgrounds of [null,{},[null],[{label:'broken'}]]) {
    const invalid=s.normalizeScene({...base,extraBackgrounds});assert.match(invalid.error,/数据无效/);
    assert.match(s.normalizeScene(s.resolveSceneInputs(invalid,[])).error,/数据无效/,'刷新和重新归一化不能抹去损坏背景错误');
    if(Array.isArray(extraBackgrounds))assert.deepEqual(invalid.extraBackgrounds,extraBackgrounds,'损坏条目保留并阻断，不默默少一张背景');
  }
  const layer={...s.createSceneLayer(input('product','p')),manual:true,placementKey:'old',regionId:'old',quad:[[0,0],[1,0],[1,1],[0,1]]};
  const current={...fused,layers:[layer],inputsBound:true,regions:[{id:'old'}],analysis:{regions:[],summary:'old'}};
  const refreshed=s.resolveSceneInputs(current,[input('a','a'),input('new-b','b'),input('product','p')]);
  assert.deepEqual(refreshed.extraBackgrounds.map(s=>s.src),['new-b']);assert.equal(refreshed.background.src,'a');
  assert.deepEqual(refreshed.regions,[]);assert.equal(refreshed.analysis,undefined);assert.equal(refreshed.fusedBackground,undefined);
  assert.equal(refreshed.layers[0].placementKey,undefined);assert.equal(refreshed.layers[0].regionId,undefined);
  assert.equal(refreshed.layers[0].manual,true);assert.deepEqual(refreshed.layers[0].quad,layer.quad);assert.equal(refreshed.needsCalibration,true);
  assert.match(s.resolveSceneInputs(current,[input('a','a'),input('product','p')]).error,/背景来源.*断开/);
  const sizes=[{width:20,height:10},{width:10,height:10},{width:30,height:10}];
  const horizontal=s.backgroundLayout(sizes);assert.deepEqual([horizontal.width,horizontal.height],[60,10]);
  assert.deepEqual(horizontal.tiles.map(t=>t.x),[0,20,30]);
  const row=new Array(horizontal.width).fill(0);horizontal.tiles.forEach((t,i)=>{for(let x=t.x;x<t.x+t.width;x++)row[x]=i+1;});
  assert.deepEqual(row,[...new Array(20).fill(1),...new Array(10).fill(2),...new Array(30).fill(3)],'背景顺序、范围和接缝覆盖一致');
  const vertical=s.backgroundLayout(sizes,'vertical');assert.deepEqual([vertical.width,vertical.height],[30,55]);assert.deepEqual(vertical.tiles.map(t=>t.y),[0,15,45]);
  const grid=s.backgroundLayout(sizes,'grid');assert.deepEqual([grid.width,grid.height],[60,20]);
  assert.ok(grid.tiles.every(t=>t.x>=0&&t.y>=0&&t.x+t.width<=grid.width&&t.y+t.height<=grid.height));
  assert.deepEqual(s.backgroundLayout([sizes[0]]),{width:20,height:10,tiles:[{width:20,height:10,x:0,y:0}]});
  // 浏览器 ImageBitmap 的尺寸来自原型 getter，不能依赖对象展开复制。
  const decoded=Object.create({get width(){return 1536;},get height(){return 1024;}});
  assert.deepEqual(s.backgroundLayout([decoded]),{width:1536,height:1024,tiles:[{width:1536,height:1024,x:0,y:0}]});
  assert.throws(()=>s.backgroundLayout([{width:0,height:10}]),/尺寸/);
  console.log('多背景来源、失效、绑定与横纵网格布局回归通过');
} finally {await rm(dir,{recursive:true,force:true});}
