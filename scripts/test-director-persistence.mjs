import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__directorPersist={writes:[],fail:false,boardPatches:[],nodes:[],assets:[]};
const mocks={
 './assetStore':`export const useAssets={getState:()=>({items:globalThis.__directorPersist.assets,trash:[]})};`,
 '../persist':`const q=globalThis.__directorPersist;export const loadJSON=async()=>({projects:[],archived:[]});export const loadJSONChecked=async()=>({ok:true,value:{projects:[],archived:[]}});export const saveJSON=async(file,key,value,options)=>{await new Promise(r=>setTimeout(r,5));if(q.fail){if(options?.throwOnError)throw Error('磁盘拒绝写入');return;}q.writes.push(structuredClone(value));};`,
 '../utils':`export * from ${JSON.stringify(require.resolve('../src/core/utils.ts'))};let n=0;export const uid=()=> 'project-'+(++n);`,
 '../directorMigration':`export const DIRECTOR_SCHEMA_VERSION=3;export const migrateDirectorProjects=p=>p;`,
 '../directorContext':`export const DEFAULT_UI_STATE={};`,
 './boardStore':`export const useBoard={getState:()=>({activeId:'board',nodes:globalThis.__directorPersist.nodes,boards:{},updateData:(id,p)=>{const q=globalThis.__directorPersist;q.boardPatches.push({id,...p});Object.assign(q.nodes.find(n=>n.id===id).data,p)}})};`,
};
try{
 const built=await build({stdin:{contents:`export * from './src/core/stores/directorStore';export * from './src/core/directorDeliveryInputs';`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'隔离文件宿主',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'host'}:undefined);b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:mocks[a.path],loader:'js',resolveDir:process.cwd()}));}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 assert.equal(typeof api.flushDirectorProjects,'function','缺少可等待/可失败报告的导演项目持久化出口');
 await api.useDirector.getState().init();const p=api.useDirector.getState().createProject('node','board');
 api.useDirector.getState().updateProject(p.id,{name:'新名字'});await api.flushDirectorProjects();
 assert.equal(q.writes.at(-1).projects[0].name,'新名字');
 await new Promise(r=>setTimeout(r,20));assert.equal(q.writes.at(-1).projects[0].name,'新名字','迟到的延迟保存不能覆盖flush');
 q.fail=true;await assert.rejects(api.flushDirectorProjects(),/磁盘拒绝/);q.fail=false;
 api.useDirector.getState().updateProject(p.id,{script:'最新正文'});await api.flushDirectorProjects();assert.equal(q.writes.at(-1).projects[0].script,'最新正文','失败后可继续保存');
 const take={id:'take',status:'done',kind:'video',target:'clip',assetId:'video'},segment={id:'seg',sceneId:'scene',summary:'镜头',durationSec:2,takes:[take],approvedTakeId:take.id};
 api.useDirector.getState().updateProject(p.id,{scenes:[{id:'scene',segments:[segment]}]});let current=api.useDirector.getState().getById(p.id);
 // 与交付写回使用同一资产签名函数；URL、资产和节点归属与真实交付一致。
 const asset={id:'export-old',kind:'video',name:'旧成片',path:'G:/fixture/delivery.mp4',boardId:'board',nodeId:'node',createdAt:1};q.assets=[asset];q.nodes=[{id:'node',type:'director',data:{projectId:p.id,outputUrl:asset.path}}];
 api.useDirector.getState().updateProject(p.id,{exportAssetId:'export-old',deliveries:[{id:'delivery',assetId:'export-old',status:'current',projectSignature:api.directorProjectSignature(current),outputAssetSignature:api.directorAssetSignature([asset.id],q.assets)}]});
 api.useDirector.getState().updateProject(p.id,{studioUi:{station:'post'}});assert.equal(api.useDirector.getState().getById(p.id).exportAssetId,'export-old','切换工位不使成片过期');
 api.useDirector.getState().patchSegment(p.id,'seg',{takes:[take,{...take,id:'candidate',assetId:'candidate-video'}]});assert.equal(api.useDirector.getState().getById(p.id).exportAssetId,'export-old','未采用候选不使成片过期');
 api.useDirector.getState().patchSegment(p.id,'seg',{approvedTakeId:'candidate'});assert.equal(api.useDirector.getState().getById(p.id).exportAssetId,undefined,'换采用必须清当前交付');assert.equal(api.useDirector.getState().getById(p.id).deliveries[0].status,'stale');await api.flushDirectorProjects();assert.ok(q.boardPatches.some(p=>Object.hasOwn(p,'outputUrl')&&p.outputUrl===undefined),'原节点停止输出旧成片');assert.equal(q.nodes[0].data.outputUrl,undefined,'原节点不再显示旧成片');
 // URL、签名或唯一资产证据不符时，不能撤销可能已被他人替换的输出。
 for(const variant of ['url','signature','duplicate']){
   current=api.useDirector.getState().getById(p.id);q.boardPatches=[];q.assets=[asset];q.nodes[0].data.outputUrl=asset.path;
   const signature=api.directorAssetSignature([asset.id],q.assets);
   api.useDirector.getState().updateProject(p.id,{exportAssetId:asset.id,deliveries:[{id:'delivery-'+variant,assetId:asset.id,status:'current',projectSignature:api.directorProjectSignature(current),outputAssetSignature:signature}]});
   if(variant==='url')q.nodes[0].data.outputUrl='G:/fixture/other.mp4';
   if(variant==='signature')q.assets=[{...asset,contentHash:'replacement-hash'}];
   if(variant==='duplicate')q.assets=[asset,{...asset}];
   api.useDirector.getState().patchSegment(p.id,'seg',{summary:'修改镜头 '+variant});await api.flushDirectorProjects();assert.equal(q.boardPatches.length,0,variant+' 不该撤销');
 }
 console.log('通过：原导演Store可等待保存、最新快照、迟到保护、真实失败传播及后续恢复（隔离文件宿主）。');
}finally{delete globalThis.__directorPersist;}
