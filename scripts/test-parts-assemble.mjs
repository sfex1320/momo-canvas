import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-assemble");
await mkdir(evidence,{recursive:true});
const bundle=await build({entryPoints:['src/core/partsAssemble.ts'],bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const {alphaBounds,sheetReferenceBounds,referenceBoundsFor,placementFor,visibleBox,placementFromVisible}=api;
const geometry=await build({entryPoints:['src/core/layerGeometry.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {layerRect}=await import('data:text/javascript;base64,'+Buffer.from(geometry.outputFiles[0].text).toString('base64'));
let count=0;const checks=[];const ok=(name,fn)=>{fn();count++;checks.push(name);console.log('通过：'+name);};
const pixels=(w,h,rgb=[253,253,253],a=255)=>{const d=new Uint8ClampedArray(w*h*4);for(let p=0;p<d.length;p+=4)d.set([...rgb,a],p);return d;};
const paint=(d,w,x,y,bw,bh,rgb,a=255)=>{for(let j=y;j<y+bh;j++)for(let i=x;i<x+bw;i++)d.set([...rgb,a],(j*w+i)*4);};
ok('Alpha 空图及阈值16边界',()=>{const d=pixels(8,6,[0,0,0],0);assert.equal(alphaBounds(d,8,6),null);paint(d,8,2,1,3,4,[1,2,3],16);paint(d,8,0,0,1,1,[0,0,0],15);assert.deepEqual(alphaBounds(d,8,6),{x:2,y:1,w:3,h:4});assert.equal(alphaBounds(d,8,6,17),null);});
ok('总稿紧阈值10包含色差12的描边，忽略±6背景噪声',()=>{const d=pixels(20,12);paint(d,20,3,2,12,8,[241,241,241]);paint(d,20,4,3,10,6,[40,90,10]);paint(d,20,0,0,1,1,[247,249,255]);assert.deepEqual(sheetReferenceBounds(d,20,12,[0,0,1,1],[253,253,253]),{x:3,y:2,w:12,h:8});});
ok('透明总稿只以Alpha判断；检测范围向外取整且截在图内',()=>{const d=pixels(10,10,[0,0,0],0);paint(d,10,9,9,1,1,[255,255,255]);assert.deepEqual(sheetReferenceBounds(d,10,10,[.91,.91,.2,.2],'transparent'),{x:9,y:9,w:1,h:1});});
ok('参考兜底：紧阈值→fgBox→box；不纯背景拒绝像素参考',()=>{const d=pixels(20,10);const item={box:[.1,.1,.7,.8],fgBox:[.2,.2,.3,.4]};paint(d,20,5,3,2,2,[20,30,40]);assert.deepEqual(referenceBoundsFor(d,20,10,item,[253,253,253]),{x:5,y:3,w:2,h:2});assert.deepEqual(referenceBoundsFor(d,20,10,item,null),{x:4,y:2,w:6,h:4});assert.deepEqual(referenceBoundsFor(pixels(20,10),20,10,item,[253,253,253]),{x:4,y:2,w:6,h:4});assert.deepEqual(referenceBoundsFor(d,20,10,{box:item.box},null),{x:2,y:1,w:14,h:8});});
const base={hdSize:{width:240,height:120},hdAlpha:{x:20,y:10,w:200,h:100},ref:{x:100,y:50,w:100,h:100},sheetSize:{width:500,height:250}};
ok('contain默认等比居中，整图包括透明留白',()=>{const p=placementFor(base);assert.deepEqual(p.box,[.18,.28,.24,.24]);assert.equal(p.fit,'contain');assert.equal(p.deviation,1);});
ok('stretch仅显式选择，分别缩放两个方向',()=>{const p=placementFor({...base,fit:'stretch'});assert.deepEqual(p.box,[.18,.16,.24,.48]);assert.equal(p.fit,'stretch');assert.equal(p.deviation,1);});
ok('偏差3%判定和完美Alpha比例',()=>{for(const [width,flag] of [[102.9,false],[103.1,true],[100,false]]){const p=placementFor({...base,hdAlpha:{x:0,y:0,w:width,h:100}});assert.equal(p.deviation>.03,flag);}});
ok('四周透明留白不改变前景位置或尺寸',()=>{const p=placementFor({...base,hdSize:{width:260,height:160},hdAlpha:{x:30,y:30,w:200,h:100},ref:{x:123,y:45,w:100,h:50}});const r=layerRect(p.box,500,250);assert.deepEqual(r,{left:108,top:30,width:130,height:80});assert.equal(r.left+30*.5,123);assert.equal(r.top+30*.5,45);assert.equal(p.deviation,0);});
ok('边界取整使用终点差，与layerRect同源且允许透明留白出界',()=>{const p=placementFor({...base,ref:{x:0,y:0,w:101,h:50.5}});const r=layerRect(p.box,997,499);assert.equal(r.left,Math.round(p.box[0]*997));assert.equal(r.width,Math.round((p.box[0]+p.box[2])*997)-r.left);assert.ok(p.box[0]<0);});
ok('无前景或无效尺寸拒绝生成虚假位置',()=>{assert.throws(()=>placementFor({...base,hdAlpha:null}),/前景/);assert.throws(()=>alphaBounds(new Uint8ClampedArray(1),2,2),/像素/);});
ok('contain/stretch 可见框双向换算误差不超过1e-9',()=>{for(const fit of ['contain','stretch'])for(const x of [-.2,0,.123456789]){const p=placementFor({...base,fit,ref:{...base.ref,x}}),alpha=[20/240,10/120,200/240,100/120];const v=visibleBox(p.box,alpha),round=placementFromVisible(v,alpha);round.forEach((n,i)=>assert.ok(Math.abs(n-p.box[i])<=1e-9));assert.ok(Math.abs(v[2]-p.box[2]*alpha[2])<=1e-9);const moved=[v[0]+.1,v[1]-.05,v[2]*1.3,v[3]*1.3];visibleBox(placementFromVisible(moved,alpha),alpha).forEach((n,i)=>assert.ok(Math.abs(n-moved[i])<=1e-9));}});
ok('旧放置没有alpha时回退整图框',()=>{const b=[-.1,.2,.3,.4];assert.deepEqual(visibleBox(b),b);assert.deepEqual(placementFromVisible(b),b);});
// 指纹调用真实模块，只隔离与纯指纹无关的桌面/画布依赖。
// P16：排版边界已移至独立模块，只替换清单内的完整模块名。
const assemblyStubs={ './stores/boardStore':['useBoard'],'./nodeEdit':['nodeMainImage'],'./quickElements':['quickElementsBusy'],'./quickElementRules':['quickElementReady','quickElementTextOnly','quickElementPixelBox'],'./imagePixels':['imagePng'],'./partsPixelClient':['runPartsPixelTask','retainPartsPixelSheet'],'./partsAssemble':['placementFor'],'./layerGeometry':['layerOutputSize','layerRect'],'./elementSplit':['layerGroupForExport'],'./layering':['composePositionedLayers','layeredPsdBytes','exportPhotoshopTiff'],'./utils':['dataUrlToBytes','isTauri','sanitizeFilename','uid'],'./productionTools':['productionPrefs','productionRun'],'./partsTextLayout':['partBitmapSrc','partTextState','partTextActive','preparePartText','cachePartTextRendered'],'./partsFontMatch':['partFontIsOpen','partFontDisplayName'],'./services/posterLocal':['posterFonts'],'./partsVector':['partMember','readPartVector','buildPartsSvg']};
// 收录属于执行边界；纯指纹测试不得加载图库与持久化宿主。
assemblyStubs['./localEditLandingAssets']=['collectLocalEditLanding'];assemblyStubs['./stores/uiStore']=['pushError'];
const fpBundle=await build({stdin:{contents:"export {partsAssemblyFingerprint} from './src/core/partsAssembly';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'fingerprint-only',setup(b){b.onResolve({filter:/.*/},a=>a.importer.endsWith('partsAssembly.ts')&&Object.hasOwn(assemblyStubs,a.path)?{path:a.path,namespace:'fp'}:undefined);b.onLoad({filter:/.*/,namespace:'fp'},a=>{const names=assemblyStubs[a.path];return {contents:names.map(n=>`export const ${n}=${n==='partTextState'?'i=>i.textConversion':n==='quickElementReady'?'i=>true':'()=>{}'};`).join(''),loader:'js'};});}}]});
const {partsAssemblyFingerprint}=await import('data:text/javascript;base64,'+Buffer.from(fpBundle.outputFiles[0].text).toString('base64'));
ok('alpha不纳入组装指纹，旧组不因补充边界过期',()=>{const job={sourceSrc:'sheet',sourceSize:{width:500,height:250},items:[{id:'A',selected:true,result:{src:'hd'},placement:{box:[.1,.2,.3,.4],fit:'contain',deviation:0}}]};const old=partsAssemblyFingerprint(job);job.items[0].placement.alpha=[.1,.1,.8,.8];assert.equal(partsAssemblyFingerprint(job),old);job.items[0].placement.box[0]+=.01;assert.notEqual(partsAssemblyFingerprint(job),old);});
await writeFile(resolve(evidence,'results.json'),JSON.stringify({count,checks},null,2));console.log(`拆件组装纯函数：${count}项通过`);
