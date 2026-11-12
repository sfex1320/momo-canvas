// 真实交付/时间线/渲染计划/项目包模块；只隔离状态与磁盘IO、Tauri以及FFmpeg端口。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, relative } from 'node:path';
const root = resolve('.');
const checkout = resolve(process.env.MOMO_DELIVERY_CHECKOUT || root);
const source = name => name === 'src/core/directorProjectIO.ts' ? join(root, name) : existsSync(join(checkout, name)) ? join(checkout, name) : join(root, name);
assert.ok(existsSync(source('src/core/directorDelivery.ts')), '共享交付命令尚未实现，不能安全更新当前成片');
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve(join(root, 'node_modules/vite/package.json')))('esbuild');
const dir = await mkdtemp(join(tmpdir(), 'momo-director-delivery-'));
let checks = 0;
const eq = (a,b,msg) => { assert.deepEqual(a,b,msg); checks++; };
const ok = (v,msg) => { assert.ok(v,msg); checks++; };
const reject = async (p,re) => { await assert.rejects(p,re); checks++; };
const ports = `
export const useAssets={getState:()=>globalThis.__deliveryHarness.assets};
export const useDirector={getState:()=>globalThis.__deliveryHarness.director};
export const useBoard={getState:()=>globalThis.__deliveryHarness.board};
export const NODE_LABEL={};
export const NODE_INPUTS={};
export async function flushBoards(){}
export async function flushAssets(){}
export function edgeClassFor(){return ''}
export function wouldCycle(){return false}
export function outPortType(){throw Error('交付不应调用节点执行器')}
export function defaultData(){throw Error('交付不应创建其他节点')}
export function convertFileSrc(path){return path}
export const useComfy={getState:()=>({templates:[],upsert:()=>{}})};
export async function flushDirectorProjects(){await globalThis.__deliveryHarness.flush?.()}
export async function mirrorProjectAsset(input){globalThis.__deliveryHarness.mirrors.push(input)}
export class Channel {onmessage;}
export async function invoke(command,input){return await globalThis.__deliveryHarness.invoke(command,input)}
export async function exists(path){return await globalThis.__deliveryHarness.exists(path)}
export async function mkdir(){}
export async function stat(){throw Error('本交付测试未配置文件元数据读取')}
export async function readFile(){throw Error('本交付测试未配置文件读取')}
export async function writeFile(){throw Error('本交付测试未开放拆件文件写入')}
export async function remove(){throw Error('本交付测试未开放拆件文件删除')}
export async function appDataDir(){return 'C:/AppData/Momo'}
export async function tempDir(){return 'C:/Temp'}
export async function join(...parts){return parts.join('/')}
export async function open(){return 'C:/Pack'}
export async function save(){throw Error('本交付测试禁止打开拆件保存框')}
export async function assetToDataUrl(){return 'data:video/mp4;base64,AA=='}
`;
try {
  globalThis.window = {__TAURI_INTERNALS__:{}};
  const result = await build({stdin:{contents:`export * from ${JSON.stringify(source('src/core/directorDelivery.ts'))}; export * from ${JSON.stringify(source('src/core/directorDeliveryInputs.ts'))}; export * from ${JSON.stringify(source('src/core/directorProjectIO.ts'))};`,resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',loader:{'.md':'text'},define:{'import.meta.env.DEV':'false'},plugins:[{name:'external-io',setup(b){
    b.onResolve({filter:/.*/},a=>{
      if (/stores[\\/](assetStore|directorStore|boardStore|comfyStore)$/.test(a.path) || /studio[\\/]projectAssetRouter$/.test(a.path) || /services[\\/]assetFiles$/.test(a.path) && a.importer.endsWith('directorProjectIO.ts') || a.path.startsWith('@tauri-apps/')) return {path:a.path,namespace:'ports'};
      if(a.path.startsWith('.') || /^[A-Za-z]:[\\/]/.test(a.path)) {
        let file=resolve(a.resolveDir,a.path);
        const candidates=[file,`${file}.ts`,`${file}.tsx`,join(file,'index.ts')];
        const isFile=p=>existsSync(p)&&statSync(p).isFile();
        let found=candidates.find(isFile);
        if(!found && file.startsWith(checkout)) found=[...candidates.map(p=>join(root,relative(checkout,p)))].find(isFile);
        if(found) return {path:found,sideEffects:false};
      }
    }); b.onLoad({filter:/.*/,namespace:'ports'},()=>({contents:ports,loader:'js'}));
  }}]});
  const file=join(dir,'delivery.cjs'); await writeFile(file,result.outputFiles[0].contents);
  const api=require(file);
  function project(){return {id:'p',boardId:'origin-board',nodeId:'director-node',name:'短片',createdAt:1,updatedAt:2,targetDurationSec:8,aspect:'16:9',script:'',characters:[],recipes:[],globalSlots:[],timeline:[],scenes:[{id:'scene',location:'室内',segments:[1,2].map(n=>({id:`s${n}`,sceneId:'scene',durationSec:4,summary:`镜头${n}`,dialogue:[],shots:[],approvedTakeId:`t${n}`,takes:[{id:`t${n}`,segmentId:`s${n}`,kind:'video',target:'clip',status:'done',assetId:`a${n}`,promptSnapshot:'',createdAt:1}]}))}],postTimeline:{clipOverrides:{},titleCards:[],subtitles:[],fit:'contain'}};}
  function harness(p=project()) {
    const h={p,renderCalls:[],collectCalls:[],writes:[],mirrors:[],cancelled:[],existing:new Set(),next:0,output:{durationSec:8,width:1920,height:1088,fps:30,hasAudio:true,corrupt:false}};
    h.assets={items:[1,2].map(n=>({id:`a${n}`,kind:'video',path:`C:/input${n}.mp4`,contentHash:`hash${n}`,createdAt:1})),collect:async input=>{h.collectCalls.push(input); await h.onCollect?.();const asset={id:`out${++h.next}`,kind:'video',path:`C:/assets/out${h.next}.mp4`,createdAt:Date.now(),...input};h.assets.items.push(asset);return asset;}};
    h.director={getById:id=>h.p?.id===id?h.p:undefined,updateProject:(id,patch)=>{if(h.p?.id===id)h.p={...h.p,...patch};},addImportedProject:p=>{h.imported=p;},mediaTool:{}};
    h.board={activeId:'other-board',nodes:[],boards:{'origin-board':{meta:{id:'origin-board'},nodes:[{id:'director-node',type:'director',data:{projectId:'p'}}]}},updateData:(id,patch)=>h.writes.push({id,patch})};
    h.exists=async path=>h.existing.has(path)||/^C:\/input/.test(path);
    h.invoke=async(command,input)=>{if(command==='media_render'){h.renderCalls.push(input);h.output.width=input.plan.width;h.output.height=input.plan.height;h.output.fps=input.plan.fps;await h.onRender?.();return {outPath:input.outPath};}if(command==='media_probe'){await h.onProbe?.();return h.output;}if(command==='media_render_cancel'){h.cancelled.push(input.taskId);return;}if(command==='pack_export'){h.packExport=input;return {dir:'C:/Pack/p.momoproject',fileCount:input.assets.length};}if(command==='pack_import')return h.pack;throw Error(`未预期IO ${command}`);};
    globalThis.__deliveryHarness=h;return h;
  }
  let h=harness(),p=h.p;
  const sig=api.directorProjectSignature(p);
  for(const mutate of [x=>x.updatedAt++,x=>x.name='重命名',x=>x.script='改剧本',x=>x.scenes[0].segments[0].takes.push({id:'unused',assetId:'other',status:'done'}),x=>x.qualityReports=[{takeId:'unrelated',assetId:'other',durationSec:40,probedAt:3}]]){const x=structuredClone(p);mutate(x);eq(api.directorProjectSignature(x),sig,'未采用候选与编辑日志不使成片过期');}
  for(const mutate of [x=>x.scenes[0].segments.reverse(),x=>x.scenes[0].segments[0].takes[0].assetId='other',x=>x.scenes[0].segments[0].approvedTakeId='other',x=>x.scenes[0].segments[0].durationSec=3,x=>x.scenes[0].segments[0].agentSource={runId:'r',taskId:'t',pending:true},x=>x.postTimeline.clipOverrides.s1={segmentId:'s1',inSec:1},x=>x.postTimeline.subtitles=[{id:'sub',startSec:0,endSec:1,text:'字幕'}],x=>x.postTimeline.titleCards=[{id:'title',kind:'title',text:'片名',atSec:0,durSec:1}],x=>x.audioTracks=[{id:'voice',kind:'narration',text:'旁白',assetId:'voice'}],x=>x.aspect='9:16',x=>x.resolutionMP=2,x=>x.ruleSet={generation:{fps:24}},x=>x.qualityReports=[{segmentId:'s1',takeId:'t1',assetId:'a1',durationSec:3,probedAt:3}]]) {const x=structuredClone(p);mutate(x);ok(api.directorProjectSignature(x)!==sig,'实际交付输入改变会使成片过期');}
  for(const report of [{segmentId:'s1',takeId:'t1',assetId:'wrong',durationSec:3,probedAt:3},{segmentId:'s1',takeId:'t1',assetId:'a1',durationSec:NaN,probedAt:3},{segmentId:'s1',takeId:'t1',assetId:'a1',durationSec:3,corrupt:true,probedAt:3}]){eq(api.directorProjectSignature({...p,qualityReports:[report]}),sig,'不匹配或无效实测时长不进入签名');}
  const measured={...structuredClone(p),qualityReports:[{segmentId:'s1',takeId:'t1',assetId:'a1',durationSec:3,probedAt:3}]};const measured2=structuredClone(measured);measured2.scenes[0].segments[0].durationSec=9;eq(api.directorProjectSignature(measured),api.directorProjectSignature(measured2),'有效实测时长遮盖计划时长');
  h=harness();h.p.scenes[0].segments[1].approvedTakeId=null;await reject(api.renderDirectorDelivery('p','C:/new.mp4'),/缺|采用|片段/);eq(h.renderCalls.length,0,'缺片零提交');
  h=harness();h.p.scenes[0].segments[0].agentSource={runId:'r',taskId:'t',pending:true};await reject(api.renderDirectorDelivery('p','C:/new.mp4'),/返工|待|pending/);eq(h.renderCalls.length,0);
  h=harness();h.assets.items.pop();await reject(api.renderDirectorDelivery('p','C:/new.mp4'),/资产|缺/);eq(h.renderCalls.length,0);
  h=harness();h.assets.items[0].deletedAt=1;await reject(api.renderDirectorDelivery('p','C:/deleted-input.mp4'),/资产|删除/);eq(h.renderCalls.length,0);
  h=harness();h.p.scenes[0].segments[0].takes[0].kind='image';await reject(api.renderDirectorDelivery('p','C:/image-input.mp4'),/视频|片段/);eq(h.renderCalls.length,0);
  h=harness();h.exists=async()=>false;await reject(api.renderDirectorDelivery('p','C:/missing-input.mp4'),/文件|缺失/);eq(h.renderCalls.length,0);
  h=harness();h.p.audioTracks=[{id:'music',kind:'music',text:'',assetId:'missing-audio'}];await reject(api.renderDirectorDelivery('p','C:/missing-audio.mp4'),/音轨|资产|缺/);eq(h.renderCalls.length,0);
  h=harness();h.p.postTimeline.titleCards=[{id:'title',kind:'image',assetId:'missing-image',atSec:0,durSec:1}];await reject(api.renderDirectorDelivery('p','C:/missing-title.mp4'),/标题|资产|缺/);eq(h.renderCalls.length,0);
  h=harness();h.p.audioTracks=[{id:'music',kind:'music',text:'',assetId:'audio-deleted'}];h.assets.items.push({id:'audio-deleted',kind:'audio',deletedAt:1,path:'C:/input-sound.wav'});await reject(api.renderDirectorDelivery('p','C:/deleted-audio.mp4'),/音轨|资产|删除/);eq(h.renderCalls.length,0);
  h=harness();h.p.postTimeline.clipOverrides.s1={segmentId:'s1',inSec:9,outSec:1};await reject(api.renderDirectorDelivery('p','C:/new.mp4'),/裁|入|出|无效/);eq(h.renderCalls.length,0);
  h=harness();h.existing.add('C:/existing.mp4');await reject(api.renderDirectorDelivery('p','C:/existing.mp4'),/存在|覆盖/);eq(h.renderCalls.length,0);
  h=harness();const old={id:'old-delivery',assetId:'old-asset',status:'current',projectSignature:api.directorProjectSignature(h.p),renderSignature:'old',createdAt:1,sourceTakeIds:['t1','t2'],sourceAssetIds:['a1','a2'],quality:[]};h.p.deliveries=[old];h.p.exportAssetId='old-asset';
  const delivered=await api.renderDirectorDelivery('p','C:/new.mp4','1080h',undefined,'render-new');eq(delivered.status,'current');eq(delivered.sourceTakeIds,['t1','t2']);eq(delivered.sourceAssetIds,['a1','a2']);eq(delivered.parentDeliveryId,'old-delivery');eq(h.p.deliveries.length,2,'保留旧成片');eq(h.p.deliveries.find(x=>x.id==='old-delivery').assetId,'old-asset');eq(h.p.exportAssetId,delivered.assetId);ok(api.isDirectorDeliveryCurrent(h.p));eq(h.collectCalls[0].boardId,'origin-board');eq(h.collectCalls[0].nodeId,'director-node');eq(h.collectCalls[0].director,{projectId:'p',role:'export'});eq(h.writes[0].id,'director-node');h.p.exportAssetId='other';eq(api.isDirectorDeliveryCurrent(h.p),false,'当前资产必须匹配版本记录');
  // 实际资产索引独立于项目字段变化：路径、存活与输出归属都必须有冻结证据。
  const liveAssetRaces=[];
  h=harness();h.p.exportAssetId='old';h.onRender=()=>{h.assets.items[0].path='C:/replacement.mp4';};const replaced=await api.renderDirectorDelivery('p','C:/source-replaced.mp4');liveAssetRaces.push([replaced.status,h.p.exportAssetId,h.writes.length,api.isDirectorDeliveryCurrent(h.p)]);
  h=harness();h.p.exportAssetId='old';h.onProbe=()=>{h.assets.items[0].deletedAt=99;};const removedSource=await api.renderDirectorDelivery('p','C:/source-deleted-during-probe.mp4');liveAssetRaces.push([removedSource.status,h.p.exportAssetId,h.writes.length,api.isDirectorDeliveryCurrent(h.p)]);
  h=harness();h.p.exportAssetId='old';h.onProbe=()=>{h.assets.items.find(a=>a.id==='out1').deletedAt=100;};const removedOutput=await api.renderDirectorDelivery('p','C:/output-deleted-during-probe.mp4');liveAssetRaces.push([removedOutput.status,h.p.exportAssetId,h.writes.length,api.isDirectorDeliveryCurrent(h.p)]);
  eq(liveAssetRaces,[['stale','old',0,false],['stale','old',0,false],['stale','old',0,false]],'渲染/探测期间源资产换路径、源资产删除、输出资产删除均不得发布当前成片');
  h=harness();await api.renderDirectorDelivery('p','C:/identity-check.mp4');const liveBaseline=structuredClone(h.assets.items);
  for(const [field,mutate] of [
    ['path',a=>{a.path='C:/replacement.mp4';}],['kind',a=>{a.kind='image';}],['contentHash',a=>{a.contentHash='replacement-hash';}],['deletedAt',a=>{a.deletedAt=99;}],
    ['boardId',a=>{a.boardId='another-board';}],['nodeId',a=>{a.nodeId='another-node';}],['director',a=>{a.director={projectId:'another-project',role:'generated'};}],
  ]) {
    h.assets.items=structuredClone(liveBaseline);mutate(h.assets.items.find(a=>a.id==='a1'));eq(api.isDirectorDeliveryCurrent(h.p),false,`源资产${field}改变不能仍为当前成片`);
    h.assets.items=structuredClone(liveBaseline);mutate(h.assets.items.find(a=>a.id==='out1'));eq(api.isDirectorDeliveryCurrent(h.p),false,`输出资产${field}改变不能仍为当前成片`);
  }
  h.assets.items=structuredClone(liveBaseline).filter(a=>a.id!=='a1');eq(api.isDirectorDeliveryCurrent(h.p),false,'源资产索引缺失须过期');
  h.assets.items=structuredClone(liveBaseline).filter(a=>a.id!=='out1');eq(api.isDirectorDeliveryCurrent(h.p),false,'重启后输出资产索引缺失须过期');
  h.assets.items=structuredClone(liveBaseline);h.assets.items.find(a=>a.id==='a1').name='改名';h.assets.items.find(a=>a.id==='out1').thumb='新缩略图';h.assets.items.push({id:'unrelated',kind:'image',path:'C:/unrelated.png'});ok(api.isDirectorDeliveryCurrent(h.p),'名称、缩略图与未采用资产不会影响当前成片');
  const legacy=structuredClone(h.p);delete legacy.deliveries[0].sourceAssetSignature;delete legacy.deliveries[0].outputAssetSignature;eq(api.isDirectorDeliveryCurrent(legacy),false,'无资产指纹的旧成片须保守待重新校验');
  h=harness();let assetExistsCalls=0;h.exists=async path=>{if(++assetExistsCalls===2)h.assets.items[0].contentHash='changed-before-submit';return /^C:\/input/.test(path);};await reject(api.renderDirectorDelivery('p','C:/before-source-edit.mp4'),/输入|资产|变更/);eq(h.renderCalls.length,0,'预检期间资产变化零渲染提交');
  h=harness();h.onCollect=()=>{h.assets.items[0].contentHash='changed-during-collect';};eq((await api.renderDirectorDelivery('p','C:/collect-source-edit.mp4')).status,'stale');eq(h.writes.length,0,'收录期间源资产变化不能发布');
  h=harness();h.p.exportAssetId='old';let assetSaves=0;h.flush=async()=>{if(++assetSaves===2)h.assets.items[0].kind='image';};eq((await api.renderDirectorDelivery('p','C:/publish-source-edit.mp4')).status,'stale');eq(h.p.exportAssetId,'old');eq(h.writes.length,0,'发布落盘期间源资产变化须撤回指针');
  h=harness();h.p.exportAssetId='old';assetSaves=0;h.flush=async()=>{if(++assetSaves===2)h.assets.items.find(a=>a.id==='out1').path='C:/output-replaced.mp4';};eq((await api.renderDirectorDelivery('p','C:/publish-output-edit.mp4')).status,'stale');eq(h.p.exportAssetId,'old');eq(h.writes.length,0,'发布落盘期间输出资产变化须撤回指针');
  h=harness();h.p.exportAssetId='old';h.onRender=()=>{h.p={...h.p,aspect:'9:16'};};const stale=await api.renderDirectorDelivery('p','C:/stale.mp4');eq(stale.status,'stale');eq(h.p.exportAssetId,'old');eq(h.writes.length,0,'渲染中编辑不能发布旧版本');eq(h.p.deliveries[0].assetId,stale.assetId);
  h=harness();h.p.postTimeline.titleCards=[{id:'card',kind:'image',assetId:'card-image',atSec:0,durSec:1}];h.p.audioTracks=[{id:'music',kind:'music',text:'',assetId:'audio'},{id:'muted',kind:'music',text:'',assetId:'ignored',muted:true}];h.assets.items.push({id:'card-image',kind:'image',path:'C:/input-card.png'},{id:'audio',kind:'audio',path:'C:/input-sound.wav'});h.output.durationSec=9;eq((await api.renderDirectorDelivery('p','C:/with-audio.mp4')).sourceAssetIds,['a1','a2','audio','card-image'],'仅记录实际生效的声音和图片来源');
  h=harness();let existsCalls=0;h.exists=async path=>{if(++existsCalls===2)h.p={...h.p,aspect:'9:16'};return /^C:\/input/.test(path);};await reject(api.renderDirectorDelivery('p','C:/before-change.mp4'),/输入已变更/);eq(h.renderCalls.length,0,'预检异步期间改稿零提交');
  h=harness();h.onCollect=()=>{h.p={...h.p,resolutionMP:8};};const late=await api.renderDirectorDelivery('p','C:/late.mp4');eq(late.status,'stale');eq(h.p.exportAssetId,undefined);eq(h.writes.length,0,'异步收录后再检查签名');
  h=harness();h.onProbe=()=>{h.p={...h.p,aspect:'9:16'};};eq((await api.renderDirectorDelivery('p','C:/probe-late.mp4')).status,'stale');eq(h.writes.length,0);
  h=harness();h.output.corrupt=true;h.p.exportAssetId='old';const failed=await api.renderDirectorDelivery('p','C:/failed.mp4');eq(failed.status,'failed');eq(h.p.exportAssetId,'old');ok(failed.quality.some(q=>!q.passed));eq(h.writes.length,0);
  h=harness();const abort=new AbortController();h.onRender=()=>abort.abort();await reject(api.renderDirectorDelivery('p','C:/cancel.mp4',undefined,undefined,'cancel-own',abort.signal),/取消|abort/i);eq(h.collectCalls.length,0);eq(h.cancelled,['cancel-own']);eq(h.writes.length,0);
  h=harness();const before=new AbortController();before.abort();await reject(api.renderDirectorDelivery('p','C:/before.mp4',undefined,undefined,'before',before.signal),/取消|abort/i);eq(h.renderCalls.length,0);
  h=harness();const collectAbort=new AbortController();h.onCollect=()=>collectAbort.abort();await reject(api.renderDirectorDelivery('p','C:/collect-cancel.mp4',undefined,undefined,'collect-cancel',collectAbort.signal),/取消|abort/i);eq(h.p.exportAssetId,undefined);eq(h.writes.length,0);
  h=harness();let release;h.onRender=()=>new Promise(r=>release=r);const first=api.renderDirectorDelivery('p','C:/one.mp4');for(let wait=0;!release&&wait<100;wait++)await new Promise(r=>setImmediate(r));assert.ok(release,'首个渲染必须进入真实调用');await reject(api.renderDirectorDelivery('p','C:/two.mp4'),/正在|任务|渲染/);release();await first;eq(h.renderCalls.length,1,'同项目并发仅一次实际提交');
  h=harness();h.onRender=()=>{h.p=undefined;};await reject(api.renderDirectorDelivery('p','C:/deleted.mp4'),/项目|归档|删除/);eq(h.collectCalls.length,0);eq(h.writes.length,0);
  h=harness();h.p.exportAssetId='old';h.flush=async()=>{throw Error('磁盘失败');};await reject(api.renderDirectorDelivery('p','C:/save-error.mp4'),/磁盘失败/);eq(h.writes.length,0,'项目持久化失败不能更新画布当前指针');eq(h.p.exportAssetId,'old','持久化失败不能改变当前成片');ok(h.p.deliveries.every(d=>d.status!=='current'),'未落盘成片不标current');
  h=harness();h.p.exportAssetId='old';let saves=0;const flushAbort=new AbortController();h.flush=async()=>{if(++saves===2)flushAbort.abort();};await reject(api.renderDirectorDelivery('p','C:/flush-cancel.mp4',undefined,undefined,'flush-cancel',flushAbort.signal),/取消|abort/i);eq(h.p.exportAssetId,'old','发布落盘期间取消要回滚当前指针');eq(h.writes.length,0);ok(h.p.deliveries.every(d=>d.status!=='current'));
  h=harness();h.p.exportAssetId='old';saves=0;h.flush=async()=>{if(++saves===2)h.p={...h.p,aspect:'9:16'};};eq((await api.renderDirectorDelivery('p','C:/flush-change.mp4')).status,'stale');eq(h.p.exportAssetId,'old');eq(h.writes.length,0,'发布落盘期间编辑不能更新当前画布');
  h=harness();await api.renderManagedDirectorDelivery('p','1080h');ok(h.renderCalls[0].outPath.startsWith('C:/AppData/Momo/deliveries/'));ok(h.renderCalls[0].outPath.endsWith('.mp4'));
  h=harness();h.p.deliveries=[{...old,assetId:'history-asset',sourceAssetIds:['source-only']}];h.assets.items.push({id:'history-asset',path:'C:/history.mp4',kind:'video',contentHash:'history-hash'},{id:'source-only',path:'C:/source.mp4',kind:'video',contentHash:'source-hash'});await api.exportProjectPackage(h.p);ok(h.packExport.assets.some(a=>a.assetId==='history-asset'),'项目包收集历史成片');ok(h.packExport.assets.some(a=>a.assetId==='source-only'),'项目包收集历史源资产');
  const exported=structuredClone(h.p);exported.qualityReports=[{segmentId:'s1',takeId:'t1',assetId:'a1',durationSec:5,probedAt:4}];exported.postTimeline.clipOverrides.s1={segmentId:'s1',outSec:5};h.pack={projectJson:JSON.stringify(exported),templatesJson:null,manifest:{assets:h.assets.items.map(a=>({assetId:a.id,rel:a.id,hash:a.contentHash,kind:a.kind})),templateIds:[]},dir:'C:/Pack'};h.assets.items=h.assets.items.map(a=>({...a,id:`new-${a.id}`}));const imported=await api.importProjectPackage();eq(imported.importedProject.deliveries[0].assetId,'new-history-asset');eq(imported.importedProject.deliveries[0].sourceAssetIds,['new-source-only']);eq(imported.importedProject.deliveries[0].status,'stale','导入重链接后历史签名不冒充当前版本');
  eq(imported.importedProject.qualityReports[0].assetId,'new-a1','实测报告必须与重链接后的Take资产同源');h.p=imported.importedProject;h.output.durationSec=9;eq((await api.renderDirectorDelivery(h.p.id,'C:/imported-real-duration.mp4')).status,'current','实测5秒超过计划4秒的合法裁切，项目包回读后仍可再渲染');
  h=harness();let revoked=false;h.exists=async path=>{revoked=true;return /^C:\/input/.test(path);};await reject(api.renderDirectorDelivery('p','C:/agent-revoked.mp4',undefined,undefined,'agent-revoked',undefined,()=>{if(revoked)throw Error('Agent已取消或输入变化')}),/取消|变化/);eq(h.renderCalls.length,0,'异步准备期间Agent凭证撤回零渲染');
  h=harness();revoked=false;h.onRender=()=>{revoked=true;};await reject(api.renderDirectorDelivery('p','C:/agent-late-revoked.mp4',undefined,undefined,'agent-late-revoked',undefined,()=>{if(revoked)throw Error('Agent已取消或输入变化')}),/取消|变化/);eq(h.collectCalls.length,0,'提交后Agent凭证变化不发布旧结果');
  console.log(`通过 ${checks} 项：真实交付命令、输入签名、完整片段/返工/裁切守卫、项目锁、取消、迟到保护、归属、历史版本、输出去覆盖与项目包重链接（仅隔离IO/Tauri/FFmpeg）。`);
} finally {delete globalThis.__deliveryHarness;delete globalThis.window;await rm(dir,{recursive:true,force:true});}
