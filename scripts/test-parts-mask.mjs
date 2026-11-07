/** P10b：纯 Node 像素与真实夹具校准，不发送模型请求。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p10b');await mkdir(evidence,{recursive:true});
assert.ok(existsSync('src/core/partsMask.ts'),'应提供独立的纯函数形状蒙版模块');
const bundle=await build({stdin:{contents:"export * from './src/core/partsMask';export * from './src/core/quickElementRules';export {alphaBounds} from './src/core/partsAssemble';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const checks=[],areas=[],fixtures=[],ok=(name,fn)=>{fn();checks.push(name);console.log('通过：'+name);};
const image=(w,h,alpha=255)=>{const data=new Uint8ClampedArray(w*h*4);for(let p=0;p<data.length;p+=4)data.set([53+p%101,91+p%61,136+p%97,alpha],p);return {data,width:w,height:h};};
// 独立几何判断；不调用生产距离公式，以免同错同过。
function inside(mode,x,y,b,r){const u=Math.abs(x-b.x-b.w/2),v=Math.abs(y-b.y-b.h/2);if(mode==='ellipse'||mode==='circle')return (u/(b.w/2))**2+(v/(b.h/2))**2<1;if(u>=b.w/2||v>=b.h/2)return false;return mode!=='roundRect'||Math.hypot(Math.max(0,u-(b.w/2-r)),Math.max(0,v-(b.h/2-r)))<r||r===0;}
for(const mode of ['rect','roundRect','ellipse','circle'])for(const inset of [0,20])for(const radius of [0,12,50])for(const feather of [0,1,8]){
 const a=image(640,480),before=a.data.slice(),options={mode,inset,radius,feather},r=api.shapeMaskPixels(a,options),b=api.shapeMaskFrame(a,options),corner=mode==='roundRect'?Math.min(b.w,b.h)*radius/100:0;
 const pad=(feather+1)/Math.cos(Math.PI/8),probes=Array.from({length:8},(_,n)=>[Math.cos(n*Math.PI/4)*pad,Math.sin(n*Math.PI/4)*pad]);
 let outside=0,soft=0,area=0,interior=0;
 for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){const p=(y*a.width+x)*4,alpha=r.data[p+3];area+=alpha/255;if(alpha>0&&alpha<255)soft++;
  if(!inside(mode,x+.5,y+.5,b,corner)){assert.equal(alpha,0,`${mode} 形状外必须透明`);outside++;}
  // 周围 feather+1 半径的圆盘均在形状内，才检验原 RGBA。
  if(inside(mode,x+.5,y+.5,b,corner)&&probes.every(([dx,dy])=>inside(mode,x+.5+dx,y+.5+dy,b,corner))){for(let c=0;c<4;c++)if(r.data[p+c]!==a.data[p+c])assert.equal(r.data[p+c],a.data[p+c],`${mode} inset=${inset} radius=${radius} feather=${feather} (${x},${y})`);interior++;}
 }
 const expected=(mode==='ellipse'||mode==='circle')?Math.PI*b.w*b.h/4:b.w*b.h-(4-Math.PI)*corner**2,error=Math.abs(area-expected)/expected;
 // 面积以无羽化/默认羽化核对几何；8px 羽化按设计向内收，面积损失另列实测。
 if(feather<=1)assert.ok(error<=.015,`${mode} 面积误差 ${error}`);assert.ok(soft>0,'feather=0 也须有抗锯齿');assert.ok(interior>0);assert.deepEqual(a.data,before);areas.push({mode,inset,radius,feather,area,expected,error,outside,soft,interior});
}
ok('四种形状×内缩/圆角/羽化边界：面积误差≤1.5%、形外透明、内部保真、抗锯齿',()=>assert.equal(areas.length,72));
ok('2K 图上限8px羽化、20%内缩与50%圆角面积误差≤1.5%',()=>{for(const mode of ['rect','roundRect','ellipse','circle']){const a=image(2048,2048),options={mode,inset:20,radius:50,feather:8},r=api.shapeMaskPixels(a,options),b=api.shapeMaskFrame(a,options),radius=mode==='roundRect'?b.w/2:0,expected=mode==='ellipse'||mode==='circle'?Math.PI*b.w*b.h/4:b.w*b.h-(4-Math.PI)*radius**2;let area=0;for(let p=3;p<r.data.length;p+=4)area+=r.data[p]/255;const error=Math.abs(area-expected)/expected;assert.ok(error<=.015,`${mode}: ${error}`);areas.push({mode,inset:20,radius:50,feather:8,width:2048,height:2048,area,expected,error});}});
ok('已有 Alpha 相乘、透明紧框与显式 bounds；空图与非法参数',()=>{
 const a=image(80,60,0);for(let y=10;y<50;y++)for(let x=10;x<70;x++)a.data[(y*80+x)*4+3]=128;
 const r=api.shapeMaskPixels(a,{mode:'circle',feather:0});assert.deepEqual(api.shapeMaskFrame(a,{mode:'circle'},api.alphaBounds(a.data,80,60)),{x:20,y:10,w:40,h:40});assert.ok(r.data.some((v,i)=>i%4===3&&v>0&&v<128));assert.equal(r.data[(30*80+40)*4+3],128);
 const empty=api.shapeMaskPixels(image(20,20,0),{mode:'ellipse'});assert.ok(empty.data.every((v,i)=>i%4!==3||v===0));
 assert.deepEqual(api.normalizePartMask({mode:'roundRect',inset:Infinity,radius:-2,feather:99}),{mode:'roundRect',inset:0,radius:0,feather:8});assert.throws(()=>api.shapeMaskPixels({data:new Uint8ClampedArray(3),width:1,height:1},{mode:'rect'}));
});
ok('蒙版后处理不参与重绘指纹或④放行',()=>{const j={sourceSrc:'source',sourceSize:{width:80,height:60},config:{resolution:'original',quality:'auto',view:'original'},requirements:'',items:[]},i={id:'i',name:'件',role:'decoration',description:'',box:[0,0,1,1],selected:true};const fp=api.quickElementFingerprint(j,i);for(const mode of ['auto','none','rect','roundRect','ellipse','circle']){const next={...i,mask:{mode,inset:20,radius:50,feather:8},result:{inputFingerprint:fp,alpha:{kind:'opaque'}}};assert.equal(api.quickElementFingerprint(j,next),fp);assert.equal(api.quickElementReady(j,next),true);}});
const runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime,'请指定 MOMO_QA_NODE_MODULES 以解码真实 PNG');
const {createCanvas,loadImage,ImageData,Image}=require(join(runtime,'@napi-rs/canvas'));
// 只替换桌面/存储边界，真实 clean 分支、inspectResult、队列及纯像素函数在 Node 原样运行。
globalThis.ImageData=ImageData;globalThis.Image=Image;globalThis.document={createElement:()=>createCanvas(1,1)};
globalThis.FileReader=class {readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onload?.();},()=>this.onerror?.());}};
globalThis.__maskLoad=src=>loadImage(src);
globalThis.__maskState={activeId:'B',nodes:[],boards:{},updateData(id,patch){const node=this.nodes.find(n=>n.id===id);node.data={...node.data,...patch};}};
const stubs={
 './stores/boardStore':`export const useBoard={getState:()=>globalThis.__maskState,subscribe:()=>()=>{}};`,
 './stores/assetStore':`export const useAssets={getState:()=>({collect:async input=>({path:input.src})})};`,
 './stores/settingsStore':`export const providersOfRole=()=>[];export const resolveModelCard=()=>({});export const splitModelKey=()=>({});`,
 './stores/usageStore':`export const useUsage={getState:()=>({record(){}})};`,
 './nodeEdit':`export const nodeMainImage=n=>n?.data.src;`,
 './services/assetFiles':`export const assetUrl=s=>s;export const assetToDataUrl=async s=>s;export const fetchBytes=()=>{throw Error('禁止外部下载');};`,
 './maskCanvas':`export const loadImg=src=>globalThis.__maskLoad(src);`,
 './services/llm':`export const chatStream=()=>{throw Error('禁止模型请求');};`,
 './imageGeneration':`export const generateImage=()=>{throw Error('禁止模型请求');};`,
 './pricing':`export const estimateCost=()=>0;`,
 './capability/budget':`export const budgetGate=()=>({});`,
 './partsText':`export const checkPartResultText=async(_,r)=>r;export const partTextReference=async(_,__,src)=>({src,preprocessed:false});export const supplementMergedPartText=async j=>j;export const autoCleanPartText=async i=>i;`,
 './runControl':`export const beginTask=()=>new AbortController().signal;export const endTask=()=>{};export const updateTask=()=>{};export const abortNode=()=>{};export const acquireSlot=async()=>()=>{};export const useRunTasks={getState:()=>({tasks:{}})};`,
 './utils':`let n=0;export const uid=()=>String(++n);export const errMsg=e=>e.message;export const parseJsonLoose=JSON.parse;export const sanitizeFilename=s=>s;export const isTauri=false;`,
};
const executor=await build({entryPoints:['src/core/quickElements.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'node-boundaries',setup(b){b.onResolve({filter:/.*/},a=>a.importer.endsWith('quickElements.ts')&&stubs[a.path]?{path:a.path,namespace:'node-boundary'}:undefined);b.onLoad({filter:/.*/,namespace:'node-boundary'},a=>({contents:stubs[a.path]}));}}]});
const engine=await import('data:text/javascript;base64,'+Buffer.from(executor.outputFiles[0].text).toString('base64'));
const c=createCanvas(160,100),ctx=c.getContext('2d');ctx.fillStyle='#fefefe';ctx.fillRect(0,0,160,100);ctx.fillStyle='#bb7744';ctx.fillRect(8,8,144,84);const raw=c.toDataURL('image/png');
let draft={version:1,id:'J',boardId:'B',sourceNodeId:'S',sourceSrc:raw,sourceSize:{width:160,height:100},revision:0,requirements:'',config:{resolution:'original',quality:'auto',view:'original'},items:[]};
const element={id:'A',name:'面板',role:'decoration',description:'',box:[0,0,1,1],selected:true,status:'done',mask:{mode:'ellipse',inset:10,feather:1}};
element.result={src:raw,rawSrc:raw,width:160,height:100,alpha:{kind:'opaque'},method:'redraw',meetsTarget:true,inputFingerprint:api.quickElementFingerprint(draft,element)};draft={...draft,items:[element]};globalThis.__maskState.nodes=[{id:'S',data:{src:raw,quickElementJob:draft}}];
const first=await engine.runQuickElements(draft,['A'],'clean',()=>{}),second=await engine.runQuickElements(first,['A'],'clean',()=>{});
ok('真实执行器形状始终从rawSrc重做，两次结果逐字节相同且已透明仍可应用',()=>{assert.equal(first.items[0].result.src,second.items[0].result.src);assert.notEqual(first.items[0].result.src,raw);assert.equal(second.items[0].previousResults.length,2);assert.equal(second.items[0].result.rawSrc,raw);assert.equal(second.items[0].result.inputFingerprint,element.result.inputFingerprint);});
const restore=engine.editQuickElements(second,{items:second.items.map(i=>({...i,mask:{mode:'none'}}))}),none=await engine.runQuickElements(restore,['A'],'clean',()=>{});
ok('真实执行器none恢复rawSrc并重新扫描，不失效重绘或④放行',()=>{const i=none.items[0];assert.equal(i.result.src,raw);assert.equal(i.result.mask.mode,'none');assert.equal(i.result.alpha.kind,'opaque');assert.equal(api.quickElementReady(none,i),true);});
// 本机 Canvas 拒绝带 caBX 元数据的有效 PNG；Sharp 解码保留原夹具及 RGBA 像素。
const sharp=require(join(runtime,'sharp'));
async function decode(path){const {data,info}=await sharp(await readFile(path)).ensureAlpha().raw().toBuffer({resolveWithObject:true});return {data:new Uint8ClampedArray(data),width:info.width,height:info.height};}
const root=resolve('work/build-cache/parts-fixtures'),manifest=JSON.parse(await readFile(join(root,'redraws/manifest.json'),'utf8'));
const sheet=await decode(join(root,'real-sheet-gongfu-sunburst.png'));
const detectionBundle=await build({entryPoints:['src/core/partsDetect.ts'],bundle:true,platform:'node',format:'esm',write:false}),{detectSheetParts}=await import('data:text/javascript;base64,'+Buffer.from(detectionBundle.outputFiles[0].text).toString('base64'));
const detected=detectSheetParts(sheet.data,sheet.width,sheet.height),background=detected.uniform?detected.background:null;
function record(file,a,expect){const r=api.inspectPartPixels(a,background);fixtures.push({file,width:a.width,height:a.height,...r.metrics,alpha:r.alpha.kind,maskHint:r.maskHint??null,expected:expect});assert.equal(r.maskHint==='full-bleed',expect,file);console.log('夹具：'+JSON.stringify(fixtures.at(-1)));}
for(const item of manifest.items){const file=join(root,'redraws',item.file),a=await decode(file);record(item.file,a,false);const flat={...a,data:a.data.slice()},bg=Array.isArray(background)?background:[253,253,253];for(let p=0;p<flat.data.length;p+=4){const alpha=a.data[p+3]/255;for(let c=0;c<3;c++)flat.data[p+c]=Math.round(a.data[p+c]*alpha+bg[c]*(1-alpha));flat.data[p+3]=255;}record(item.file+' 压近底色',flat,true);}
const t6=await decode(resolve('work/build-cache/real-run/t6/notext-p02.png'));record('T6/notext-p02.png',t6,false);
const t6Flat={...t6,data:t6.data.slice()},bg=Array.isArray(background)?background:[254,254,254];for(let p=0;p<t6Flat.data.length;p+=4){const alpha=t6.data[p+3]/255;for(let c=0;c<3;c++)t6Flat.data[p+c]=Math.round(t6.data[p+c]*alpha+bg[c]*(1-alpha));t6Flat.data[p+3]=255;}record('T6/notext-p02.png 压近底色',t6Flat,true);
ok('提示24阈值、50%占比与任意透明像素边界',()=>{const a={data:new Uint8ClampedArray(40*40*4),width:40,height:40};for(let p=0;p<a.data.length;p+=4)a.data.set([100,100,100,255],p);assert.equal(api.inspectPartPixels(a,[124,124,124]).metrics.backgroundMatch,true);assert.equal(api.inspectPartPixels(a,[125,125,125]).metrics.backgroundMatch,false);a.data[3]=254;assert.equal(api.inspectPartPixels(a,[100,100,100]).maskHint,undefined);});
ok('没有总稿背景也按欧氏距离24与50%占比提示，低于50%不提示',()=>{const a={data:new Uint8ClampedArray(40*40*4),width:40,height:40};for(let p=0;p<a.data.length;p+=4)a.data.set([100,100,100,255],p);let changed=0;for(let y=1;y<39;y++)for(let x=1;x<39;x++)if(changed<800){a.data.set([180,180,180,255],(y*40+x)*4);changed++;}assert.equal(api.inspectPartPixels(a).metrics.edgeFraction,.5);assert.equal(api.inspectPartPixels(a).maskHint,'full-bleed');for(let p=0;p<a.data.length;p+=4)if(a.data[p]===100&&p/4%40>0&&p/4%40<39&&p/4>=40&&p/4<1560){a.data[p]=125;break;}assert.equal(api.inspectPartPixels(a).metrics.edgeFraction,799/1600);assert.equal(api.inspectPartPixels(a).maskHint,undefined);});
await writeFile(join(evidence,'mask-pixels.json'),JSON.stringify({checks,areas,uniformBackground:background,thresholds:{delta:api.FULL_BLEED_COLOR_DELTA,fraction:api.FULL_BLEED_EDGE_FRACTION},fixtures},null,2));console.log(`P10b 蒙版纯 Node：${checks.length}组通过`);
