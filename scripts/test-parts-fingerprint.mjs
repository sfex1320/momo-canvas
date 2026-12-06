/** P10a：保留旧算法作为兼容性基准，直接打包真实指纹/迁移/放行函数。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {readFile,writeFile,mkdir,copyFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-fingerprint"),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p11-w6/fingerprint');await mkdir(evidence,{recursive:true});await mkdir(cache,{recursive:true});
// 仅隔离与这些纯函数无关的桌面、像素和持久化依赖；三个判断函数保持生产实现。
const deps=new Map();
// 排版状态仍执行真实纯函数；像素、字体和渲染依赖继续以抛错桩守门。
for(const name of ['partsAssembly','partsText','partsTextLayout']){
 const source=await readFile(`src/core/${name}.ts`,'utf8');
 for(const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)){
  if(['./quickElementRules','./partsText','./partsTextLayout','./imageKey'].includes(match[2]))continue;
  deps.set(`${name}.ts:${match[2]}`,match[1].split(',').map(s=>s.trim()).filter(s=>!s.startsWith('type ')).map(s=>s.split(/\s+as\s+/)[0]));
 }
}
// 新增的成品收录不属于纯指纹/迁移判断，仍以拒绝执行桩守门。
deps.set('partsAssembly.ts:./localEditLandingAssets',['collectLocalEditLanding']);
deps.set('partsAssembly.ts:./stores/uiStore',['pushError']);
const entry=`export * from './src/core/quickElementRules';export {partsAssemblyFingerprint,partsAssemblyCurrent} from './src/core/partsAssembly';export {partTextState,partTextActive,partBitmapSrc,partTextCanUseResult} from './src/core/partsText';export {imageFingerprint as sceneImageFingerprint} from './src/core/sceneComposite/fingerprint';${existsSync('src/core/imageKey.ts')?"export * from './src/core/imageKey';":''}`;
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'pure-parts',setup(b){
 b.onResolve({filter:/.*/},a=>{const key=a.importer.split(/[\\/]/).at(-1)+':'+a.path;return deps.has(key)?{path:key,namespace:'pure-parts'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'pure-parts'},a=>({contents:deps.get(a.path).map(n=>`export const ${n}=${n==='useBoard'?'{getState:()=>globalThis.__partsState}':['readPartVector','partMember'].includes(n)?'()=>undefined':n==='isTauri'?'false':`()=>{throw Error('纯函数意外调用 ${n}');}`};`).join(''),loader:'js'}));
}}]});
const bundled=join(cache,'fingerprint-api.mjs');await writeFile(bundled,bundle.outputFiles[0].text);const api=await import(pathToFileURL(bundled).href);
const {quickElementFingerprint,quickElementReady,partsAssemblyFingerprint,partsAssemblyCurrent,partTextState,partTextActive,partBitmapSrc,partTextCanUseResult}=api;
export function legacyQuickElementFingerprint(job,item){
 return JSON.stringify([job.sourceSrc,job.sourceSize,job.requirements,{...job.config,...item.config},item.name,item.role,item.description,item.text,item.box,
  ...(job.origin?[{origin:job.origin.src,ref:job.useOriginRef!==false}]:[]),
  ...(item.spec?[{spec:[item.spec.appearance,item.spec.colors,item.spec.shape,item.spec.material,item.spec.text,item.spec.completion,item.spec.extra,item.spec.source]}]:[]),
  ...(item.textMode==='editable'?[{textMode:'editable'}]:[])]);
}
const legacyReady=(job,item)=>!!item.result&&item.result.inputFingerprint===legacyQuickElementFingerprint(job,item)&&item.result.alpha.kind!=='empty';
const legacyChosen=job=>job.items.filter(i=>i.selected&&legacyReady(job,i));
export function legacyPartsAssemblyFingerprint(job){
 const c={outputScale:2,background:'sampled',fingerprint:'',...job.assembly};
 return JSON.stringify([job.sourceSrc,job.sourceSize,legacyChosen(job).map(i=>{const placement=i.placement?Object.fromEntries(Object.entries(i.placement).filter(([key])=>key!=='alpha')):undefined,base=[i.id,i.result?.src,placement],t=partTextState(i);return t?[...base,{baseSrc:t.baseSrc,mode:t.mode,texts:t.texts,candidate:t.candidate}]:base;}),c.outputScale,c.background,c.backgroundColor]);
}
function legacyCurrent(job){
 const s=globalThis.__partsState,c=job.assembly,items=legacyChosen(job);
 if(s.activeId!==job.boardId||!c?.groupId||!items.length||c.fingerprint!==legacyPartsAssemblyFingerprint(job))return false;
 const group=s.nodes.find(n=>n.id===c.groupId&&n.type==='group'),data=group?.data;
 if(!data?.layerGroup||data.layerOutputScale!==c.outputScale||data.layerCanvasSize?.width!==job.sourceSize.width||data.layerCanvasSize.height!==job.sourceSize.height)return false;
 const members=s.nodes.filter(n=>n.parentId===c.groupId),expected=[...(c.background==='sampled'?[{id:'__background__'}]:[]),...items.flatMap(item=>[{id:item.id,src:partBitmapSrc(item),box:item.placement?.box},...(partTextActive(item)?(partTextState(item)?.rendered??[]).map(r=>({id:item.id+'::text::'+r.text.id,src:r.src,box:r.box,text:r.text})):[])])];
 return members.length===expected.length&&members.every((n,index)=>{const d=n.data,e=expected[index];return d.partsSource?.sourceNodeId===job.sourceNodeId&&d.partsSource.itemId===e.id&&(e.id==='__background__'||d.src===e.src&&JSON.stringify(d.elemMeta?.box)===JSON.stringify(e.box)&&JSON.stringify(d.posterText)===JSON.stringify(e.text));});
}
const checks=[],ok=(name,fn)=>{fn();checks.push(name);console.log('通过：'+name);};
const data='data:image/png;base64,'+'A'.repeat(1024*1024),origin=data+'B',candidate=data+'C';
function fixture(){
 let job={version:1,id:'J',boardId:'B',sourceNodeId:'S',sourceSrc:data,origin:{nodeId:'O',src:origin},useOriginRef:false,sourceSize:{width:3840,height:2160},revision:7,requirements:'保持轮廓',config:{resolution:'2K',quality:'auto',view:'front'},items:[]};
 const item={id:'I',name:'装饰',role:'text',description:'文字保形',text:'文字',box:[.1,.2,.3,.4],selected:true,status:'done',spec:{appearance:'金色',colors:'黄',shape:'方',material:'金属',text:'文字',completion:'补齐',extra:'细节',source:'user'},placement:{box:[.1,.2,.3,.4],fit:'contain',deviation:0},config:{quality:'high'}};
 job={...job,items:[item,{...item,id:'editable',textMode:'editable'},{...item,id:'raster',textMode:'raster'},{...item,id:'fallback',textMode:'editable'},{...item,id:'stale'},{...item,id:'empty'}]};
 job={...job,items:job.items.map((i,n)=>({...i,result:{src:'result-'+i.id,rawSrc:'raw-'+i.id,width:64,height:64,alpha:{kind:n===5?'empty':'transparent'},method:'redraw',meetsTarget:true,inputFingerprint:legacyQuickElementFingerprint(job,n===3?{...i,textMode:'raster'}:n===4?{...i,name:'旧名'}:i)},previousResults:[{inputFingerprint:legacyQuickElementFingerprint(job,i),src:'history-'+i.id}]}))};
 job={...job,items:job.items.map((i,n)=>n===1?{...i,textConversion:{baseSrc:i.result.src,mode:'editable',texts:[],candidate:{src:candidate,adopted:true,residuals:[]}}}:i),assembly:{groupId:'G',outputScale:2,background:'transparent',fingerprint:''}};
 return {...job,assembly:{...job.assembly,fingerprint:legacyPartsAssemblyFingerprint(job)}};
}
function stateFor(job){return {activeId:job.boardId,nodes:[{id:'G',type:'group',data:{layerGroup:true,layerOutputScale:2,layerCanvasSize:job.sourceSize}},...legacyChosen(job).map((i,n)=>({id:'member-'+n,parentId:'G',type:'image',data:{src:partBitmapSrc(i),partsSource:{sourceNodeId:job.sourceNodeId,itemId:i.id},elemMeta:{box:i.placement.box}}}))]};}

if(process.argv.includes('--real')){
 const folder=join(cache,'real');await mkdir(folder,{recursive:true});const app='C:/Users/96311/AppData/Roaming/site.jinpengi.momo',source=join(app,'boards.json'),copy=join(folder,'boards.json');
 const beforeStat=await stat(source);await copyFile(source,copy);const raw=await readFile(copy,'utf8'),shape=JSON.parse(raw),blobs=new Map();
 const hydrate=async value=>{if(typeof value==='string'&&value.startsWith('momoblob:')){if(!blobs.has(value)){assert.match(value,/^momoblob:[a-f0-9]+$/);blobs.set(value,await readFile(join(app,'blobs',value.slice(9)+'.txt'),'utf8'));}return blobs.get(value);}if(Array.isArray(value))return Promise.all(value.map(hydrate));if(value&&typeof value==='object'){const out={};for(const[k,v]of Object.entries(value))out[k]=await hydrate(v);return out;}return value;};
 const payload=shape.v1??shape,rows=[];let changed=0;
 for(const collection of [payload.boards,payload.archived])for(const [boardId,board]of Object.entries(collection??{})){
  for(const node of board.nodes??[]){const stored=node.data?.quickElementJob;if(!stored)continue;const job=await hydrate(stored),groupNodes=await hydrate((board.nodes??[]).filter(n=>n.parentId===job.assembly?.groupId||n.id===job.assembly?.groupId));globalThis.__partsState={activeId:boardId,nodes:groupNodes};
   const compacted=api.compactQuickElementJob(job),before=job.items.map(i=>legacyReady(job,i)),after=compacted.items.map(i=>quickElementReady(compacted,i)),assemblyBefore=legacyCurrent(job),assemblyAfter=partsAssemblyCurrent(compacted);
   assert.deepEqual(after,before);assert.equal(assemblyAfter,assemblyBefore);
   const persisted=api.compactQuickElementJob(stored);if(persisted!==stored){node.data={...node.data,quickElementJob:persisted};changed++;}
   rows.push({boardId,nodeId:node.id,itemCount:job.items.length,items:job.items.map((i,n)=>({id:i.id,before:before[n],after:after[n]})),assemblyBefore,assemblyAfter,jobBytesBefore:Buffer.byteLength(JSON.stringify(stored)),jobBytesAfter:Buffer.byteLength(JSON.stringify(persisted))});
  }
 }
 assert.ok(rows.length,'用户副本须找到真实拆件草稿');const output=JSON.stringify(shape);await writeFile(join(folder,'boards.compacted.json'),output);
 const afterStat=await stat(source);assert.equal(afterStat.size,beforeStat.size);assert.equal(afterStat.mtimeMs,beforeStat.mtimeMs);
 const result={fileBytesBefore:Buffer.byteLength(raw),fileBytesAfter:Buffer.byteLength(output),changedJobs:changed,readOnlyBlobCount:blobs.size,allDecisionsEqual:true,appDataUnchanged:true,rows};await writeFile(join(evidence,'real-migration.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}else{
 ok('整图、原效果图和spec指纹小于4KB',()=>{const j=fixture();for(const i of j.items)assert.ok(quickElementFingerprint(j,i).length<4096,'指纹不得嵌入总稿 dataURL');});
 ok('共享摘要与sceneComposite旧算法逐字相同，含短串与缓存淘汰',()=>{const oldSource=execFileSync('git',['show','13ae4fb:src/core/sceneComposite/fingerprint.ts'],{encoding:'utf8'}),legacy=new Function(oldSource.replace('export function imageFingerprint(value:string|undefined):string|undefined','function imageFingerprint(value)').replace('new Map<string,string>()','new Map()')+';return imageFingerprint;')();for(const s of [undefined,'短串','x'.repeat(255),'x'.repeat(256),data,origin,...Array.from({length:34},(_,n)=>data+n),data]){assert.equal(api.imageFingerprint(s),legacy(s));assert.equal(api.sceneImageFingerprint(s),legacy(s));}});
 ok('递归仅替换长data值；不改原数组、对象及非普通对象',()=>{const date=new Date(0),short='data:'+'a'.repeat(250),long=short+'b',obj={a:[data,{short,long,url:'https://example.test/'+data}],date,nil:null,undef:undefined};const out=api.keyedForFingerprint(obj);assert.notEqual(out,obj);assert.notEqual(out.a,obj.a);assert.equal(obj.a[0],data);assert.equal(out.a[0],'imgkey:'+api.imageFingerprint(data));assert.equal(out.a[1].short,short);assert.equal(out.a[1].long,'imgkey:'+api.imageFingerprint(long));assert.equal(out.a[1].url,obj.a[1].url);assert.equal(out.date,date);assert.equal(out.nil,null);assert.equal(out.undef,undefined);});
 ok('旧结果、历史和raster变体压缩后严格等于新指纹，旧组装指纹保留兼容',()=>{const j=fixture(),next=api.compactQuickElementJob(j);for(let n=0;n<j.items.length;n++){const i=j.items[n],ni=next.items[n];assert.equal(ni.previousResults[0].inputFingerprint,quickElementFingerprint(next,ni));assert.equal(ni.result.inputFingerprint,quickElementFingerprint(next,n===3?{...ni,textMode:'raster'}:n===4?{...ni,name:'旧名'}:ni));}assert.ok(next.assembly.fingerprint.length<4096);assert.equal(j.items[0].result.inputFingerprint,legacyQuickElementFingerprint(j,j.items[0]));});
 ok('组装指纹稳定且感知层序、隐藏、倍率、底色；无关字段不影响，图片只存摘要',()=>{
  const j=api.compactQuickElementJob(fixture()),fingerprint=partsAssemblyFingerprint(j);
  assert.equal(partsAssemblyFingerprint(structuredClone(j)),fingerprint);
  for(const patch of [{order:['raster','I','editable']},{hidden:['I']},{outputScale:4},{background:'sampled'},{backgroundColor:'#123456'}])
   assert.notEqual(partsAssemblyFingerprint({...j,assembly:{...j.assembly,...patch}}),fingerprint,JSON.stringify(patch));
  const unrelated={...j,revision:j.revision+1,assembly:{...j.assembly,groupId:'another-group',fingerprint:'保存状态'},items:j.items.map(i=>({...i,status:'idle',error:'仅提示',position:{x:200,y:100},placement:{...i.placement,alpha:{x:1,y:2,width:3,height:4}}}))};
  assert.equal(partsAssemblyFingerprint(unrelated),fingerprint);
  assert.ok(fingerprint.length<4096);assert.ok(!fingerprint.includes('data:'));assert.ok(fingerprint.includes('imgkey:'+api.imageFingerprint(data)));assert.ok(fingerprint.includes('imgkey:'+api.imageFingerprint(candidate)));
 });
 ok('迁移保留每件ready、raster复用和assembly最新判定',()=>{const j=fixture();globalThis.__partsState=stateFor(j);const next=api.compactQuickElementJob(j);assert.deepEqual(j.items.map(i=>legacyReady(j,i)),[true,true,true,false,false,false]);assert.deepEqual(next.items.map(i=>quickElementReady(next,i)),j.items.map(i=>legacyReady(j,i)));assert.equal(partTextCanUseResult(next,next.items[3]),true);assert.equal(legacyCurrent(j),true);assert.equal(partsAssemblyCurrent(next),true);globalThis.__partsState.nodes=globalThis.__partsState.nodes.slice(0,-1);assert.equal(legacyCurrent(j),false);assert.equal(partsAssemblyCurrent(next),false);});
 ok('迁移幂等、无变化原引用、revision及非指纹字段不变',()=>{const j=fixture(),next=api.compactQuickElementJob(j);assert.equal(next.revision,j.revision);assert.equal(next.config,j.config);assert.equal(next.origin,j.origin);assert.equal(next.items[0].placement,j.items[0].placement);assert.equal(next.items[1].textConversion,j.items[1].textConversion);assert.equal(api.compactQuickElementJob(next),next);const none={...j,items:[],assembly:undefined};assert.equal(api.compactQuickElementJob(none),none);const short={...none,items:[{...j.items[0],result:{...j.items[0].result,inputFingerprint:'[ "data:short" ]'},previousResults:undefined}]};assert.equal(api.compactQuickElementJob(short),short);});
 ok('损坏旧JSON变为短legacy-invalid，过期但不改其他字段',()=>{const j=fixture(),bad='["data:'+data;const input={...j,items:[{...j.items[0],result:{...j.items[0].result,inputFingerprint:bad},previousResults:[{...j.items[0].result,inputFingerprint:bad}]}],assembly:{...j.assembly,fingerprint:bad}};const next=api.compactQuickElementJob(input),want='legacy-invalid:'+api.imageFingerprint(bad);assert.equal(next.items[0].result.inputFingerprint,want);assert.equal(next.items[0].previousResults[0].inputFingerprint,want);assert.equal(next.assembly.fingerprint,want);assert.equal(quickElementReady(next,next.items[0]),false);assert.equal(api.compactQuickElementJob(next),next);});
 ok('身份缓存不重复读取字段；不可变job/item变化重新计算',()=>{const j=api.compactQuickElementJob(fixture());let reads=0;const item={...j.items[0],get description(){reads++;return '读字段';}};const a=quickElementFingerprint(j,item);quickElementFingerprint(j,item);assert.equal(reads,1);const otherJob={...j,requirements:'新要求'};assert.notEqual(quickElementFingerprint(otherJob,item),a);assert.equal(reads,2);assert.notEqual(quickElementFingerprint(j,{...item,name:'新名'}),a);});
 ok('压缩仅历史的旧稿不增加缺省result或assembly字段',()=>{const {assembly,...j}=fixture(),{result,...item}=j.items[0],input={...j,items:[item]},next=api.compactQuickElementJob(input);assert.deepEqual(Object.keys(next).sort(),Object.keys(input).sort());assert.deepEqual(Object.keys(next.items[0]).sort(),Object.keys(item).sort());assert.equal(next.items[0].previousResults[0].inputFingerprint,quickElementFingerprint(next,item));});
 ok('P10b 同一job临时item连续1000次仍正确；内层WeakMap不强持有item',()=>{const j=api.compactQuickElementJob(fixture()),item=j.items[0],want=quickElementFingerprint(j,{...item,textMode:'raster'});for(let n=0;n<1000;n++){const temporary={...item,textMode:'raster'};assert.equal(quickElementFingerprint(j,temporary),want);assert.equal(quickElementFingerprint(j,temporary),want);}const source=require('node:fs').readFileSync('src/core/quickElementRules.ts','utf8');assert.match(source,/WeakMap<QuickElementJob,\s*WeakMap<QuickElementItem,string>>/);assert.match(source,/cache=new WeakMap\(\)/);});
 await writeFile(join(evidence,'fingerprint.json'),JSON.stringify({count:checks.length,checks},null,2));console.log(`P10a 指纹：${checks.length}项通过`);
}
