// 真计划校验与持久存储；仅隔离磁盘，不提交模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const one={summary:'Photoshop 单项编辑',nodes:[{ref:'prompt',kind:'prompt',note:'冻结修改',data:{text:'仅将圆形改为蓝色'}},{ref:'output',kind:'imageGen',note:'候选',data:{prompt:'',count:1}}],edges:[{from:'source',to:'output',port:'image'},{from:'prompt',to:'output',port:'text'}],branches:[{id:'edit',title:'单项编辑',promptRef:'prompt',outputRef:'output'}]};
const record={schemaVersion:1,taskId:'ps_job',boardId:'own',goal:'修改',planRevision:1,status:'applied',createdAt:1,updatedAt:1,plan:one,snapshot:{boardId:'own',signatures:{source:'frozen'}},sourceNodeId:'source',model:{key:'codex::codex-image',name:'默认模型',protocol:'codex'},aspect:'auto',resolution:'auto',nodeIds:{prompt:'p',output:'o'},origin:{kind:'photoshop-image-edit',jobId:'job_own',inputAssetId:'asset_own',inputSha256:'a'.repeat(64),inputRevision:1}};
const dir=await mkdtemp(join(tmpdir(),'momo-ps-plan-'));let failures=0;
globalThis.__psPlanDisk=[structuredClone(record)];
try{
 const result=await build({stdin:{contents:'export * from "./src/core/canvasTask/plan";export * from "./src/core/canvasTask/store";',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离专用持久文件',setup(b){b.onResolve({filter:/^\.\.\/persist$/},()=>({path:'persist',namespace:'isolated'}));b.onLoad({filter:/.*/,namespace:'isolated'},()=>({contents:'export const loadJSONChecked=async()=>({ok:true,value:globalThis.__psPlanDisk});export const saveJSON=async(_f,_v,r)=>{globalThis.__psPlanDisk=structuredClone(r);};',loader:'js'}));}}]});
 const file=join(dir,'plan.cjs');await writeFile(file,result.outputFiles[0].contents);const e=require(file);
 const test=async(name,fn)=>{try{await fn();console.log(`通过：${name}`);}catch(err){failures++;console.error(`失败：${name}\n${err.message}`);}};
 await test('专用单项计划严格校验，不扩宽普通三个分支入口',()=>{assert.equal(e.validatePhotoshopImagePlan(one).branches.length,1);assert.throws(()=>e.validateBranchPlan(one),/三个分支/);});
 await test('单项节点数量、付费数量、越界连线与隐藏字段整体拒绝',()=>{for(const mutate of [p=>p.nodes.push(p.nodes[0]),p=>p.nodes[1].data.count=2,p=>p.edges[0].from='other',p=>p.nodes[1].data.modelId='secret']){const p=structuredClone(one);mutate(p);assert.throws(()=>e.validatePhotoshopImagePlan(p));}});
 await test('明确Photoshop来源的单项计划可以真实落盘回读',async()=>{await e.loadCanvasPlans();assert.equal(e.getCanvasPlan('ps_job').origin.inputSha256,'a'.repeat(64));await e.changeCanvasPlans(rs=>rs);assert.equal(globalThis.__psPlanDisk.length,1);});
 await test('来源字段不可冒领或缺失冻结指纹',()=>{assert.equal(e.validatePhotoshopPlanOrigin(record.origin).inputRevision,1);for(const origin of [{...record.origin,kind:'other'},{...record.origin,inputSha256:'x'},{...record.origin,inputRevision:0},{...record.origin,extra:'arbitrary'}])assert.throws(()=>e.validatePhotoshopPlanOrigin(origin));});
 await test('风格参考只有专用第三条冻结图像连线，普通入口仍严格拒绝',()=>{const p=structuredClone(one);p.edges.splice(1,0,{from:'reference',to:'output',port:'image'});assert.equal(e.validatePhotoshopImagePlan(p,true).edges[1].port,'image');assert.throws(()=>e.validatePhotoshopImagePlan(p));assert.throws(()=>e.validateBranchPlan(p));p.edges[1].from='unbound';assert.throws(()=>e.validatePhotoshopImagePlan(p,true));});
 await test('三新任务来源保留旧编辑兼容，但引用必须真实ID与SHA成对冻结',()=>{for(const taskType of ['subject-mask','texture'])assert.equal(e.validatePhotoshopPlanOrigin({...record.origin,taskType}).taskType,taskType);assert.equal(e.validatePhotoshopPlanOrigin({...record.origin,taskType:'reference-style',referenceAssetId:'asset_ref',referenceSha256:'b'.repeat(64)}).referenceAssetId,'asset_ref');for(const origin of [{...record.origin,taskType:'reference-style'},{...record.origin,taskType:'reference-style',referenceAssetId:'asset_ref',referenceSha256:'invalid'},{...record.origin,taskType:'subject-mask',referenceAssetId:'asset_ref',referenceSha256:'b'.repeat(64)}])assert.throws(()=>e.validatePhotoshopPlanOrigin(origin));});
}finally{await rm(dir,{recursive:true,force:true});delete globalThis.__psPlanDisk;}
if(failures)process.exitCode=1;
