/** 免费 PSD 保存合同：原始字节、命名模板、碰撞递增与失败不得冒充通过。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/stk4-psd/capability-evidence');await fs.mkdir(out,{recursive:true});
const built=await build({stdin:{contents:"export * from './src/core/psdExportSave';export {psdExportCapability} from './src/core/agentRuntime/derivedCapabilities/psdExport';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const files=new Map(),downloads=[],bytes=new Uint8Array([56,66,80,83,0,1,2,3]);
const ports={isNative:true,join:async(...p)=>p.join('/'),defaultDirectory:async()=>'/default',exists:async p=>files.has(p),mkdir:async()=>{},write:async(p,b)=>files.set(p,new Uint8Array(b)),read:async p=>new Uint8Array(files.get(p)),download:(b,name)=>{downloads.push({b,name});return'blob:psd-test';}};
const cfg={dir:'/chosen',pattern:'{prompt}_{size}_{n}',format:'png',autoSave:false,embedMeta:false};
const input={bytes,title:'秋日海报',width:120,height:80};
const first=await api.savePsdExport(input,cfg,()=>{},ports);
assert.equal(first.fileName,'秋日海报_120x80_1.psd');assert.equal(first.path,'/chosen/秋日海报_120x80_1.psd');assert.equal(first.storage,'file');assert.deepEqual(files.get(first.path),bytes);assert.equal(first.sha256.length,64);assert.equal(downloads.length,0);
const second=await api.savePsdExport(input,cfg,()=>{},ports);assert.equal(second.fileName,'秋日海报_120x80_2.psd');
const fallback=await api.savePsdExport(input,{...cfg,dir:''},()=>{},ports);assert.ok(fallback.path.startsWith('/default/'));
const ratio=await api.savePsdExport(input,{...cfg,pattern:'{prompt}_{ratio}'},()=>{},ports);assert.equal(ratio.fileName,'秋日海报_3x2.psd','比例命名须沿用现有最简整数比');
const ratioNext=await api.savePsdExport(input,{...cfg,pattern:'{prompt}_{ratio}'},()=>{},ports);assert.equal(ratioNext.fileName,'秋日海报_3x2_2.psd','无序号模板同样不得覆盖已有文件');
await assert.rejects(()=>api.savePsdExport(input,cfg,()=>{throw Error('已切换画布');},ports),/已切换画布/);
await assert.rejects(()=>api.savePsdExport(input,cfg,()=>{}, {...ports,read:async()=>new Uint8Array([0])}),/读回|保存|一致/);
const browser=await api.savePsdExport(input,cfg,()=>{}, {...ports,isNative:false});assert.equal(browser.storage,'download');assert.equal(downloads.length,1);assert.ok(browser.fileName.endsWith('.psd'));assert.equal(browser.path,'blob:psd-test');
const c=api.psdExportCapability;assert.equal(c.costClass,'free-local');assert.equal(c.outputKind,'other');assert.equal(c.nodeKind,'imageEdit');c.validate({title:'秋日海报'});assert.throws(()=>c.validate({modelId:'paid'}));assert.throws(()=>c.validate({title:'x'.repeat(201)}));assert.ok(c.requiredChecks.includes('psd-readback'));assert.ok(c.requiredChecks.includes('psd-composite'));

// 只隔离有持久化/原生边界的宿主；真实工具负责节点创建、失败清理与结果文字。
const stubs = {
  './stores/boardStore': 'export const useBoard=testBoard;export const flushBoards=async()=>{testBoard.flushes++;};',
  './agentRuntime/fingerprint': 'export const agentFingerprint=value=>JSON.stringify(value);',
  './agentRuntime/psdExportHost': 'export const exportCanvasPsd=options=>exportPsd(options);export const psdFileSummary=file=>`PSD · ${file.layerCount} 层（文字 ${file.editableTextCount} 层可编辑）`;'
};
const toolBuilt=await build({stdin:{contents:"export {canvasPsdExportTool} from './src/core/canvasPsdTool';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'隔离PSD工具的宿主边界',setup(b){
  b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'psd-tool-test'}:undefined);
  b.onLoad({filter:/.*/,namespace:'psd-tool-test'},a=>({contents:stubs[a.path],loader:'js'}));
}}]});
let toolState, exportPsd;
const testBoard={flushes:0,getState:()=>toolState,setState:patch=>Object.assign(toolState,typeof patch==='function'?patch(toolState):patch)};
const toolModule={exports:{}};new Function('module','exports','require','testBoard','exportPsd',toolBuilt.outputFiles[0].text)(toolModule,toolModule.exports,require,testBoard,options=>exportPsd(options));
const tool=toolModule.exports.canvasPsdExportTool, toolCases=[];
const originalNode=()=>({id:'source',type:'image',selected:true,position:{x:20,y:30},measured:{width:120,height:80},data:{src:'data:image/png;base64,source'}});
function resetTool(source=originalNode()) {
  const nodes=[source];
  toolState={activeId:'tool-board',loaded:true,nodes,edges:[],boards:{'tool-board':{meta:{id:'tool-board'},nodes,edges:[]}},archived:{},
    addNode(type,position,data,boardId){assert.equal(boardId,this.activeId);const id='psd-record';this.nodes=[...this.nodes,{id,type,position,data:{...data}}];return id;},
    updateData(id,patch,options){const bid=options?.boardId??this.activeId,target=this.activeId===bid?this:this.boards[bid];assert.ok(target.nodes.some(n=>n.id===id));target.nodes=target.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);},
    removeNode(id){this.nodes=this.nodes.filter(n=>n.id!==id);this.edges=this.edges.filter(e=>e.source!==id&&e.target!==id);}
  };
  testBoard.flushes=0;
}
const runTool=(nodeIds=['source'])=>tool.run({nodeIds},{channel:'assistant',boardId:'tool-board'});
const noRecord=()=>assert.deepEqual(toolState.nodes.map(n=>n.id),['source'],'没有保存文件的失败不得遗留PSD记录节点');

resetTool();await assert.rejects(()=>runTool([]),/请选择当前画布/);noRecord();toolCases.push('空选区无记录');
resetTool({...originalNode(),type:'chat'});exportPsd=async()=>{throw Error('所选内容不能导出 PSD，请选择图片、文字或图层组');};
await assert.rejects(()=>runTool(),/请选择图片、文字或图层组/);noRecord();toolCases.push('不支持内容失败清理');
resetTool();exportPsd=async()=>{throw Error('PSD 保存失败，请检查保存目录');};
await assert.rejects(()=>runTool(),/保存失败.*保存目录/);noRecord();toolCases.push('保存失败清理');
resetTool();const canceled=new DOMException('用户已取消导出','AbortError');exportPsd=async()=>{throw canceled;};
await assert.rejects(()=>runTool(),e=>e===canceled);noRecord();toolCases.push('执行中取消清理');

const receipt={...first,id:'saved-psd',title:'秋日海报',width:120,height:80,layerCount:2,editableTextCount:1,fallbackText:[],checks:[],sourceNodeIds:['source'],sourceSignature:'source',layerNames:['图片','配字'],preview:'data:image/png;base64,preview',createdAt:1};
resetTool();exportPsd=async({recordNodeId})=>{toolState.updateData(recordNodeId,{psdExports:[receipt]});throw Error('第二份 PSD 保存失败；已保存 1 份 PSD，路径记录已保留');};
await assert.rejects(()=>runTool(),/已保存 1 份 PSD/);
assert.equal(toolState.nodes.find(n=>n.id==='psd-record').data.status,'error');assert.equal(toolState.nodes.find(n=>n.id==='psd-record').data.psdExports[0].path,first.path);toolCases.push('部分已保存路径保留');

resetTool();exportPsd=async()=>{toolState.boards['tool-board']={...toolState.boards['tool-board'],nodes:toolState.nodes,edges:toolState.edges};toolState.activeId='other-board';toolState.nodes=[{...originalNode(),id:'other-source'}];toolState.edges=[];toolState.boards['other-board']={meta:{id:'other-board'},nodes:toolState.nodes,edges:[]};throw Error('已切换画布，请重新选择成果');};
await assert.rejects(()=>runTool(),/已切换画布/);assert.deepEqual(toolState.boards['tool-board'].nodes.map(n=>n.id),['source']);assert.deepEqual(toolState.nodes.map(n=>n.id),['other-source']);toolCases.push('切换画布只清原记录');

resetTool();exportPsd=async({recordNodeId})=>{toolState.updateData(recordNodeId,{psdExports:[receipt]});toolState.boards['tool-board']={...toolState.boards['tool-board'],nodes:toolState.nodes,edges:toolState.edges};toolState.activeId='other-board';toolState.nodes=[{...originalNode(),id:'other-source'}];toolState.edges=[];toolState.boards['other-board']={meta:{id:'other-board'},nodes:toolState.nodes,edges:[]};throw Error('已切换画布；已保存 1 份 PSD，路径记录已保留');};
await assert.rejects(()=>runTool(),/已保存 1 份 PSD/);const partial=toolState.boards['tool-board'].nodes.find(n=>n.id==='psd-record');assert.equal(partial.data.status,'error');assert.equal(partial.data.psdExports[0].path,first.path);assert.deepEqual(toolState.nodes.map(n=>n.id),['other-source']);toolCases.push('切换画布保留已存路径');

resetTool();const notice='原图已含配字，新增的可编辑配字层默认隐藏，避免预览出现双重配字';exportPsd=async({recordNodeId})=>{const file={...receipt,notices:[notice]};toolState.updateData(recordNodeId,{psdExports:[file]});return[file];};
const success=await runTool();assert.equal(toolState.nodes.find(n=>n.id===success.data.nodeId).data.status,'done');assert.match(success.text,/原图已含配字.*默认隐藏/);assert.deepEqual(success.data.files[0].notices,[notice]);assert.deepEqual(toolState.nodes.find(n=>n.id==='source'),originalNode());toolCases.push('成功保留记录并如实提示配字');

await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({passed:14+toolCases.length,first:{...first},second:{...second},browser:{...browser},toolCases},null,2));console.log(`PASS PSD免费保存与工具失败清理/部分路径保留/配字说明（${14+toolCases.length}组）`);
