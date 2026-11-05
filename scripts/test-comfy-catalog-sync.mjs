import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let seq=0;
const state={sources:[{id:'s1',enabled:true,rootPath:'C:/workflows',name:'工作流',includeSubdirectories:true,ignorePatterns:[],status:'online'}],workflows:[],events:[],conflicts:[],init:async()=>{},patchSource(id,p){Object.assign(this.sources.find(s=>s.id===id),p)},patchWorkflow(id,p){Object.assign(this.workflows.find(w=>w.workflowId===id),p)},upsertWorkflow(w){this.workflows=this.workflows.filter(x=>x.workflowId!==w.workflowId).concat(w)},removeWorkflow(id){this.workflows=this.workflows.filter(w=>w.workflowId!==id)},log(e){this.events.push(e)}};
const comfy={templates:[],upsert(t){this.templates=this.templates.filter(x=>x.id!==t.id).concat(t)},remove(id){this.templates=this.templates.filter(t=>t.id!==id)}};
const files=new Map(); const bodies=new Map(); let offline=false; let incomplete=false;
const sourceWrites=[];
globalThis.__qa={state,comfy,uid:()=>`id${++seq}`,invoke:async(cmd,args)=>{
 if(cmd==='comfy_sync_scan'){if(offline)throw Error('SYNC_SOURCE_OFFLINE');if(incomplete)throw Error('SYNC_SCAN_INCOMPLETE');return [...files].map(([path,f])=>({path,rel:path.replace('C:/workflows/',''),mtimeMs:f.time,size:f.text.length}));}
 if(cmd==='comfy_sync_read_file')return files.get(args.path)?.text??null;
 if(cmd==='comfy_sync_hash_file'){const f=files.get(args.path);return f?{exists:true,size:f.text.length,mtimeMs:f.time,sha256:f.text}:{exists:false};}
 if(cmd==='comfy_sync_write_source'){sourceWrites.push(args);throw Error('不得写回源文件');}
 if(cmd==='comfy_sync_write_workflow'){bodies.set(args.workflowId,args.json);return;}
 if(cmd==='comfy_sync_read_workflow')return bodies.get(args.workflowId);
 if(cmd==='comfy_sync_list_revisions')return [];
 if(['comfy_sync_write_revision','comfy_sync_delete_revisions'].includes(cmd))return;
 throw Error(`未模拟 ${cmd}`);
}};
const mocks={
 '../comfyRuntime':'export const saveComfyRuntime=async()=>{};export const loadComfyRuntime=async()=>{};export const useComfyRuntime={getState:()=>({loaded:true})};',
 '../stores/comfySyncStore':'export const useComfySync={getState:()=>globalThis.__qa.state};export const newSyncSource=()=>{};',
 '../stores/comfyStore':'export const useComfy={getState:()=>globalThis.__qa.comfy};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{comfy:{}}})};',
 '../stores/uiStore':'export const toast=()=>{};',
 '../services/comfy':'export const guessOutputNode=w=>Object.keys(w)[0];export const listWorkflowInputs=()=>[];export const normalizeHost=s=>s;',
 '../services/http':'export const xfetch=async()=>new Response("{}");',
 '../../modules/comfy/frontendConvert':'export const convertFrontendWorkflow=()=>{throw Error("未模拟UI转换")};export const isFrontendWorkflow=j=>Array.isArray(j?.nodes);',
 '../../modules/comfy/templateIO':'export const autoExposeMap=()=>({});export const paramsFromExpose=()=>[];export const applyComfyLayout=w=>w;export const saveTextFile=async()=>{};',
 '../utils':'export const isTauri=false;export const errMsg=e=>String(e.message??e);export const uid=()=>globalThis.__qa.uid();',
 '@tauri-apps/api/core':'export const invoke=(...a)=>globalThis.__qa.invoke(...a);export class Resource{};export class Channel{onmessage;}',
};
const dir=await mkdtemp(join(tmpdir(),'momo-sync-qa-'));
try {
 const built=await build({entryPoints:[resolve('src/core/comfySync/engine.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离真实目录与网络',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const file=join(dir,'engine.cjs');await writeFile(file,built.outputFiles[0].contents);const e=require(file);
 const json=value=>JSON.stringify({'128':{class_type:'SeedVR2VideoUpscaler',inputs:{seed:value}}});
 files.set('C:/workflows/放大/Seed.json',{text:json(1),time:1});files.set('C:/workflows/settings.json',{text:'{"theme":"dark"}',time:1});
 await e.rescanSourceNow('s1');assert.equal(state.workflows.length,1,'首扫自动识别工作流，跳过普通JSON');assert.equal(comfy.templates.length,1);assert.equal(comfy.templates[0].sourceManaged,true);
 const id=state.workflows[0].workflowId;const copy=await e.importWorkflowTemplate(id);assert.equal(copy.workflowId,undefined);copy.workflow['128'].inputs.seed=99;comfy.upsert(copy);
 files.set('C:/workflows/放大/Seed.json',{text:json(2),time:2});await e.rescanSourceNow('s1');assert.equal(comfy.templates.find(t=>t.workflowId===id).workflow['128'].inputs.seed,2);assert.equal(comfy.templates.find(t=>t.id===copy.id).workflow['128'].inputs.seed,99);
 files.set('C:/workflows/新目录/改名.json',files.get('C:/workflows/放大/Seed.json'));files.delete('C:/workflows/放大/Seed.json');await e.rescanSourceNow('s1');assert.equal(state.workflows[0].workflowId,id,'改名保留工作流身份');assert.equal(state.workflows[0].relativePath,'新目录/改名.json');assert.equal(comfy.templates.find(t=>t.workflowId===id).name,'改名');
 const cache=comfy.templates.find(t=>t.workflowId===id);comfy.remove(cache.id);await e.rescanSourceNow('s1');assert.ok(comfy.templates.some(t=>t.workflowId===id),'运行缓存缺失时能重新派生');
 offline=true;files.clear();await e.rescanSourceNow('s1');assert.equal(state.workflows.length,1,'离线不能清空');offline=false;incomplete=true;await e.rescanSourceNow('s1');assert.equal(state.workflows.length,1,'不完整扫描不能清空');incomplete=false;
 await e.rescanSourceNow('s1');assert.equal(state.workflows.length,0,'删除源文件后移除同步记录');assert.deepEqual(comfy.templates.map(t=>t.id),[copy.id],'独立定制保留');assert.equal(sourceWrites.length,0);
 await assert.rejects(()=>e.enableBidirectional(id),/只读/);
 console.log('目录新增、更新、删除、离线保护及模板隔离通过');
}finally{await rm(dir,{recursive:true,force:true});}
