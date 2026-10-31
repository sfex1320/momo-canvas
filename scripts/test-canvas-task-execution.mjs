// 真实执行调度器、计划签名与持久账本；runner/宿主边界隔离，绝不调用收费服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__canvasExecutionQA={};
const clone=v=>structuredClone(v);
const board={activeId:'board-a',nodes:[],edges:[],boards:{}};
const jobs={jobs:[]};
let uid=0;
Object.assign(q,{
  useBoard:{getState:()=>board},useAssets:{getState:()=>({items:q.assets,collect:()=>{throw Error('调度器不得二次收录资产');}})},
  useAgent:{getState:()=>({videoModelId:'provider::video'})},
  resolveModelCard:(role,key)=>({id:'provider',model:key?.split('::')[1]??(role==='video'?'video':'image'),protocol:'openai',name:'测试模型',baseUrl:q.baseUrl}),
  modelKey:(id,model)=>`${id}::${model}`,brandPrompt:(_board,p)=>p,
  imagePromptInput:id=>{ const d=board.nodes.find(n=>n.id===id).data; let text=d.prompt||q.collectUpstream(id).texts.join('\n'); for(const [i,e] of board.edges.filter(e=>e.target===id&&board.nodes.find(n=>n.id===e.source)?.type==='image').entries()){const n=board.nodes.find(n=>n.id===e.source);text=text.replaceAll(`@${n.data.name}`,`图${i+1}`);} return text; },
  collectUpstream:id=>{
    const texts=[],images=[];
    for(const e of board.edges.filter(e=>e.target===id)){
      const n=board.nodes.find(n=>n.id===e.source);
      if(n?.type==='prompt')texts.push(n.data.text);
      if(n?.type==='image')images.push(n.data.src);
      if(n?.type==='imageGen'&&n.data.results?.length)images.push(n.data.results[n.data.picked??0]);
    }
    return {texts,images,videos:[],audios:[]};
  },
  runCanvasTaskNode:async(id,opts)=>{
    q.runnerCalls.push(id);
    if(q.observed)return q.observed;
    await q.beforeGate?.(id);
    try{await opts.beforeSubmit();}catch(e){return {status:'blocked',outputs:[],error:String(e.message??e)};}
    q.submits.push({id,boardId:opts.boardId});
    assert.ok(q.disk[0].execution.attempts.some(a=>a.nodeId===id&&a.status==='submitted'),'首次提交前须已写入磁盘账本');
    await q.afterSubmit?.(id);
    const status=q.outcomes[id]??'done';
    if(status!=='done')return {status,outputs:[],error:status==='unknown'?'请求超时':'供应商明确拒绝'};
    const asset={id:`asset-${id}-${q.submits.length}`,path:`saved-${id}-${q.submits.length}`,mime:id.endsWith('_video')?'video/mp4':'image/png',boardId:opts.boardId,nodeId:id};
    q.assets.push(asset);
    const n=board.nodes.find(n=>n.id===id);
    if(n)Object.assign(n.data,{status:'done',results:[asset.path],resultUrl:asset.path,resultUrls:[asset.path],picked:0,resultDiagnostics:[{actual:{w:1024,h:1024}}],fallbackModel:undefined,history:[{}],rev:1,inputSig:'runner-input'});
    return {status:'done',outputs:[asset.path],assetIds:q.omitAssetIds?[]:[asset.id]};
  },
  assetToDataUrl:async path=>`fixed-reference:${path}`,assetUrl:path=>`asset:${path}`,
  nodeMainImage:node=>node?.data.results?.[node.data.picked??0]??node?.data.src,
  imageDims:async()=>({w:1024,h:1024}),videoDuration:async()=>5,
  estimateCost:()=>1,unitPriceFor:()=>({perImage:1,perVideoSec:1}),budgetGate:()=>({}),
  videoFamily:()=> 'test',videoMeta:()=>({durationRange:{min:1,max:12},durations:['5'],defaultResolution:'720p'}),
  videoEngineCapability:()=>({duration:{min:1,max:12,step:1}}),planPlacement:()=>({x:0,y:0}),
  applyWirePlan:(plan,_pos,opts)=>{
    if(q.graphError)throw Error(q.graphError);
    q.graphWrites.push(clone({plan,opts}));
    for(const n of plan.nodes)board.nodes.push({id:opts.nodeIds[n.ref],type:n.kind,position:{x:0,y:0},data:{count:1,parallel:1,...n.data}});
    for(const e of plan.edges)board.edges.push({source:opts.nodeIds[e.from],target:opts.nodeIds[e.to]});
  },
  loadJSONChecked:async()=>({ok:true,value:q.reloadData??[]}),
  saveJSON:async(_file,_version,records)=>{await q.onSave?.(records);q.disk=clone(records);q.writes++;},
  uid:()=>String(++uid),errMsg:e=>String(e?.message??e),
  useJobCenter:{setState:fn=>Object.assign(jobs,fn(jobs))},
});
function fixture(){
  const plan={summary:'三个广告方向',nodes:[],edges:[],branches:[]};
  const nodeIds={source:'source'};
  board.activeId='board-a';board.nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{status:'done',src:'product-original'}}];board.edges=[];
  for(let i=1;i<=3;i++){
    const p=`p${i}`,n=`n${i}`;nodeIds[p]=p;nodeIds[n]=n;
    plan.nodes.push({ref:p,kind:'prompt',note:`提示${i}`,data:{text:`广告方向${i}`}},{ref:n,kind:'imageGen',note:`图${i}`,data:{prompt:'',count:1}});
    plan.edges.push({from:'source',to:n,port:'image'},{from:p,to:n,port:'text'});
    plan.branches.push({id:`b${i}`,title:`方向${i}`,promptRef:p,outputRef:n});
    board.nodes.push({id:p,type:'prompt',position:{x:i,y:0},data:{text:`广告方向${i}`}},{id:n,type:'imageGen',position:{x:i,y:1},data:{status:'idle',prompt:'',count:1,parallel:1,modelId:'provider::image'}});
    board.edges.push({source:'source',target:n},{source:p,target:n});
  }
  Object.assign(q,{assets:[],disk:[],submits:[],runnerCalls:[],outcomes:{},writes:0,baseUrl:'https://test.invalid',graphWrites:[],graphError:undefined,omitAssetIds:false,beforeGate:undefined,afterSubmit:undefined,onSave:undefined,observed:undefined});
  return {schemaVersion:1,taskId:'task',boardId:'board-a',status:'applied',planRevision:1,createdAt:1,updatedAt:1,plan,nodeIds,snapshot:{boardId:'board-a',signatures:{}},model:{key:'provider::image'},aspect:'1:1'};
}
const dir=await mkdtemp(join(tmpdir(),'momo-canvas-execution-'));
let failures=0;
try{
  const real=/canvasTask[\\/](?:execution|store|plan)\.ts$/;
  const result=await build({stdin:{contents:'export * from "./src/core/canvasTask/execution";export * from "./src/core/canvasTask/store";export {semanticSignature} from "./src/core/canvasTask/plan";',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'宿主边界隔离',setup(b){
    b.onResolve({filter:/.*/},async a=>{
      if(!real.test(a.importer)||/^(?:\.\/store|\.\/plan|\.\.\/errorText|zustand)$/.test(a.path))return;
      const src=await readFile(a.importer,'utf8');
      const found=[...src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)].find(m=>m[2]===a.path);
      const names=found?.[1].split(',').map(s=>s.trim()).filter(s=>s&&!s.startsWith('type ')).map(s=>s.split(/\s+as\s+/)[0])??[];
      return {path:a.path,namespace:'mock',pluginData:names};
    });
    b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.pluginData.map(n=>`export const ${n}=globalThis.__canvasExecutionQA.${n} ?? (()=>{});`).join('\n'),loader:'js'}));
  }}]});
  const file=join(dir,'execution.cjs');await writeFile(file,result.outputFiles[0].contents);const e=require(file);await e.loadCanvasPlans();
  async function reset(){const record=fixture();e.useCanvasPlans.setState({records:[record],loaded:true,error:undefined});q.disk=[clone(record)];return record;}
  const current=()=>e.getCanvasPlan('task');
  async function test(name,fn){try{await reset();await fn();console.log(`通过：${name}`);}catch(error){failures++;console.error(`失败：${name}\n${error.stack}`);}}
  await test('三分支各提交一次，完成后预览零步且输出诊断不污染输入签名',async()=>{
    await e.confirmCanvasRun(await e.previewCanvasRun('task'));
    assert.deepEqual(q.submits.map(x=>x.id),['n1','n2','n3']);assert.equal(current().execution.candidates.length,3);assert.equal(current().execution.status,'review');
    const writes=q.writes,p=await e.previewCanvasRun('task');assert.equal(p.steps.length,0);assert.equal(p.skipped,3);assert.equal(q.writes,writes,'只读预览不能落盘');
  });
  await test('明确失败后仅补跑失败分支，成功分支不重复付费',async()=>{
    q.outcomes.n2='failed';await e.confirmCanvasRun(await e.previewCanvasRun('task'));assert.equal(current().execution.status,'failed');
    q.outcomes.n2='done';const p=await e.previewCanvasRun('task');assert.deepEqual(p.steps.map(s=>s.nodeId),['n2']);await e.confirmCanvasRun(p);
    assert.deepEqual(q.submits.map(x=>x.id),['n1','n2','n3','n2']);assert.equal(current().execution.status,'review');
  });
  await test('双击共享在途任务，旧预览重放与过期独立预览均不重提',async()=>{
    const p=await e.previewCanvasRun('task'),stale=await e.previewCanvasRun('task');let finish;const hold=new Promise(r=>{finish=r;});q.afterSubmit=()=>hold;
    const first=e.confirmCanvasRun(p),second=e.confirmCanvasRun(p);assert.equal(first,second);finish();await first;
    await assert.rejects(e.confirmCanvasRun(p),/预览/);await assert.rejects(e.confirmCanvasRun(stale),/已生成|重复/);assert.equal(q.submits.length,3);
  });
  await test('审阅后模型与参考输入改变均拒绝提交',async()=>{
    for(const mutation of [()=>{board.nodes.find(n=>n.id==='n1').data.modelId='provider::other';},()=>{board.nodes[0].data.src='different-product';},()=>{q.baseUrl='https://changed.invalid';}]){
      await reset();const p=await e.previewCanvasRun('task');mutation();await assert.rejects(e.confirmCanvasRun(p),/改变/);assert.equal(q.submits.length,0);
    }
    await reset();const p=await e.previewCanvasRun('task');q.beforeGate=()=>{board.nodes[0].data.src='changed-in-queue';};await assert.rejects(e.confirmCanvasRun(p),/改变/);assert.equal(q.submits.length,0);
  });
  await test('软暂停收回当前结果，后续分支不提交，继续时只补剩余',async()=>{
    q.afterSubmit=async()=>{e.pauseCanvasRun('task');};await e.confirmCanvasRun(await e.previewCanvasRun('task'));
    assert.equal(q.submits.length,1);assert.equal(current().execution.candidates.length,1);assert.equal(current().execution.status,'paused');
    q.afterSubmit=undefined;const p=await e.previewCanvasRun('task');assert.deepEqual(p.steps.map(s=>s.nodeId),['n2','n3']);await e.confirmCanvasRun(p);assert.equal(q.submits.length,3);
  });
  await test('@参考名称变化使旧执行预览失效',async()=>{
    board.nodes[0].data.name='产品图';board.nodes.find(n=>n.id==='p1').data.text='保持@产品图的外观';
    const p=await e.previewCanvasRun('task');board.nodes[0].data.name='正面图';
    await assert.rejects(e.confirmCanvasRun(p),/改变/);assert.equal(q.submits.length,0);
  });
  await test('明确重新生成只增加指定分支候选，保留旧版且不可重放',async()=>{
    await e.confirmCanvasRun(await e.previewCanvasRun('task'));
    const p=await e.previewCanvasRun('task',false,'n2');assert.deepEqual(p.steps.map(s=>s.nodeId),['n2']);
    await e.confirmCanvasRun(p);assert.deepEqual(q.submits.map(x=>x.id),['n1','n2','n3','n2']);assert.equal(current().execution.candidates.length,4);
    await assert.rejects(e.confirmCanvasRun(p),/预览/);assert.equal(q.submits.length,4);
  });
  await test('提交后切走画布，当前资产与结果仍记入原账本且停止后续',async()=>{
    q.afterSubmit=async()=>{board.activeId='board-b';board.nodes=[];board.edges=[];};
    await assert.rejects(e.confirmCanvasRun(await e.previewCanvasRun('task')),/所属画布/);
    assert.equal(q.submits.length,1);assert.equal(current().execution.attempts[0].status,'done');assert.equal(current().execution.candidates.length,1);
    assert.equal(q.assets[0].boardId,'board-a');assert.equal(q.disk[0].boardId,'board-a');assert.equal(q.disk[0].execution.attempts[0].status,'done');
  });
  await test('未知结果和旁观手动未知请求均阻止下一次提交',async()=>{
    q.outcomes.n1='unknown';await e.confirmCanvasRun(await e.previewCanvasRun('task'));assert.equal(current().execution.status,'unknown');
    const count=q.submits.length;await assert.rejects(e.previewCanvasRun('task'),/待核对|重复扣费/);assert.equal(q.submits.length,count);
    await reset();q.observed={status:'unknown',outputs:[],observed:true,error:'手动任务超时'};
    await assert.rejects(e.confirmCanvasRun(await e.previewCanvasRun('task')),/超时/);await assert.rejects(e.previewCanvasRun('task'),/待核对|重复扣费/);assert.equal(q.submits.length,0);
  });
  await test('输出已生成但收录凭据缺失时记未知，不二次收录或付费补跑',async()=>{
    q.omitAssetIds=true;await e.confirmCanvasRun(await e.previewCanvasRun('task'));
    assert.equal(current().execution.status,'unknown');assert.equal(current().execution.candidates.length,0);
    await assert.rejects(e.previewCanvasRun('task'),/待核对|重复扣费/);assert.equal(q.submits.length,3);
    await reset();q.observed={status:'done',outputs:['manual-output'],assetIds:['manual-asset'],observed:true};
    await assert.rejects(e.confirmCanvasRun(await e.previewCanvasRun('task')),/手动任务|未能提交/);
    await assert.rejects(e.previewCanvasRun('task'),/待核对|重复扣费/);assert.equal(q.submits.length,0);assert.equal(current().execution.candidates.length,0);
  });
  await test('提交意图持久化失败不调用模型，落盘期间输入改变标阻断',async()=>{
    let p=await e.previewCanvasRun('task');q.onSave=records=>{if(records[0].execution?.attempts.length)throw Error('磁盘不可写');};await assert.rejects(e.confirmCanvasRun(p),/磁盘/);assert.equal(q.submits.length,0);
    await reset();p=await e.previewCanvasRun('task');let changed=false;q.onSave=records=>{if(!changed&&records[0].execution?.attempts.some(a=>a.status==='submitted')){changed=true;board.nodes[0].data.src='changed-during-save';}};
    await assert.rejects(e.confirmCanvasRun(p),/改变/);assert.equal(q.submits.length,0);assert.equal(current().execution.attempts[0].status,'blocked');
  });
  await test('选版视频准备冻结参考图，仅落图与意图，不付费且重复准备不增节点',async()=>{
    await e.confirmCanvasRun(await e.previewCanvasRun('task'));const selected=current().execution.candidates[1];await e.selectCanvasCandidate('task',selected.id);
    const source=q.assets.find(a=>a.id===selected.assetId),count=q.submits.length;const stage=await e.prepareCanvasVideo('task','相机缓慢推进',5);
    assert.equal(q.submits.length,count);assert.equal(q.graphWrites.length,1);assert.equal(board.nodes.find(n=>n.id===stage.referenceId).data.src,`fixed-reference:${source.path}`);
    board.nodes.find(n=>n.id===selected.nodeId).data.results=['changed-result'];assert.equal(board.nodes.find(n=>n.id===stage.referenceId).data.src,`fixed-reference:${source.path}`);
    await e.prepareCanvasVideo('task','相机缓慢推进',5);assert.equal(q.graphWrites.length,1);assert.equal((await e.previewCanvasRun('task',true)).steps.length,1);
  });
  await test('视频落图失败留下意图后，后续准备不能虚报不存在的节点已完成',async()=>{
    await e.confirmCanvasRun(await e.previewCanvasRun('task'));await e.selectCanvasCandidate('task',current().execution.candidates[0].id);
    q.graphError='落图失败';await assert.rejects(e.prepareCanvasVideo('task','推进',5),/落图失败/);q.graphError=undefined;
    let stage;
    try{stage=await e.prepareCanvasVideo('task','推进',5);}catch(error){assert.match(error.message,/未完成|不存在|未落图|恢复|核对|缺失/);return;}
    assert.ok(board.nodes.some(n=>n.id===stage.nodeId),'必须实际恢复落图或明确报出待恢复，不能返回不存在的节点');
    assert.equal(q.submits.length,3,'恢复准备阶段不能付费');
  });
  await test('人工核对并采用未知节点已有结果，不额外付费或重复收录',async()=>{
    q.outcomes.n1='unknown';await e.confirmCanvasRun(await e.previewCanvasRun('task'));
    await assert.rejects(e.adoptCanvasNodeResult('task','n1'),/尚无已完成/);
    q.assets.push({id:'manual-verified',path:'manual-result',kind:'image',mime:'image/png'});
    Object.assign(board.nodes.find(n=>n.id==='n1').data,{status:'done',results:['manual-result']});
    await e.adoptCanvasNodeResult('task','n1');assert.equal(q.submits.length,3);
    assert.equal(current().execution.attempts.find(a=>a.nodeId==='n1').status,'done');
    assert.equal((await e.previewCanvasRun('task')).steps.length,0);
  });
  await test('重载保留成功资产与选版，提交中任务恢复为未知且不重发',async()=>{
    await e.confirmCanvasRun(await e.previewCanvasRun('task'));const chosen=current().execution.candidates[0].id;
    await e.selectCanvasCandidate('task',chosen);
    await e.changeCanvasPlans(rs=>rs.map(r=>({...r,execution:{...r.execution,status:'running',attempts:r.execution.attempts.map((a,i)=>i===1?{...a,status:'submitted'}:a)}})));
    q.reloadData=clone(q.disk);delete require.cache[file];const restarted=require(file);await restarted.loadCanvasPlans();
    assert.equal(restarted.getCanvasPlan('task').execution.selectedId,chosen);
    assert.equal(restarted.getCanvasPlan('task').execution.attempts[0].status,'done');
    assert.equal(restarted.getCanvasPlan('task').execution.attempts[1].status,'unknown');
    await assert.rejects(restarted.previewCanvasRun('task'),/待核对/);assert.equal(q.submits.length,3);q.reloadData=undefined;
  });
  await test('Photoshop 单项真实审阅复用账本，桥提交标记必须在模型前确认',async()=>{
    const r=current();r.plan.nodes=r.plan.nodes.slice(0,2);r.plan.edges=r.plan.edges.slice(0,2);r.plan.branches=r.plan.branches.slice(0,1);r.origin={kind:'photoshop-image-edit',jobId:'job_own',inputAssetId:'asset_own',inputSha256:'a'.repeat(64),inputRevision:1};r.snapshot.signatures={source:e.semanticSignature(board.nodes[0],board.edges)};
    let notices=0;const p=await e.previewCanvasRun('task');assert.equal(p.steps.length,1);
    await assert.rejects(e.confirmCanvasRun(p),/Photoshop.*确认/);assert.equal(q.submits.length,0);
    await e.confirmCanvasRun(p,{beforeSubmit:async()=>{notices++;assert.equal(q.submits.length,0);assert.equal(q.disk[0].execution.attempts[0].status,'submitted');}});
    assert.equal(notices,1);assert.equal(q.submits.length,1);assert.equal(current().execution.candidates.length,1);
    await assert.rejects(e.confirmCanvasRun(p),/预览/);assert.equal(notices,1);
  });
  await test('Photoshop 冻结源改变或桥提交落盘失败均不能调用收费模型',async()=>{
    const r=current();r.plan.nodes=r.plan.nodes.slice(0,2);r.plan.edges=r.plan.edges.slice(0,2);r.plan.branches=r.plan.branches.slice(0,1);r.origin={kind:'photoshop-image-edit',jobId:'job_own',inputAssetId:'asset_own',inputSha256:'a'.repeat(64),inputRevision:1};r.snapshot.signatures={source:e.semanticSignature(board.nodes[0],board.edges)};
    const p=await e.previewCanvasRun('task');board.nodes[0].data.src='changed';await assert.rejects(e.confirmCanvasRun(p,{beforeSubmit:async()=>{}}),/变化|改变/);assert.equal(q.submits.length,0);
    board.nodes[0].data.src='product-original';await assert.rejects(e.confirmCanvasRun(await e.previewCanvasRun('task'),{beforeSubmit:async()=>{throw Error('桥账本写入失败');}}),/失败/);assert.equal(q.submits.length,0);
  });
  assert.equal(failures,0,`${failures} 组调度回归失败`);
}finally{await rm(dir,{recursive:true,force:true});delete globalThis.__canvasExecutionQA;}
