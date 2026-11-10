/** 定位旧生命周期夹具：runner保存后仍探测旧节点，夹具的画布只有空元数据。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/p11-host-diagnostic'),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p11-w6');
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const rows=[];
for(const phase of ['pre-w4','current']){
 const tree=path.join(cache,phase==='pre-w4'?'pre-w4-tree':'current-tree');
 const boundaries={'../stores/boardStore':'export const useBoard={getState:()=>globalThis.__w6State};','../nodeImages':'export const nodeMainImage=n=>n.data.src;','../services/assetFiles':'export const fetchBytes=async src=>{throw Error("PROBE_ASSET_REACHED:"+src);};','../runControl':'export const useRunTasks={getState:()=>({tasks:{}})};','../quickElementRules':'export const quickElementReady=()=>false;','./draft':'export const asVectorRebuildDraft=v=>v;export const sourceMatches=()=>false;export const vectorSourceTransparency=()=>false;','./svgAudit':'export const auditSvg=()=>({ok:false});'};
 const bundled=await build({stdin:{contents:"export {probeVectorSource} from './src/core/vectorRebuild/store';",resolveDir:tree},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'旧节点身份诊断',setup(b){b.onResolve({filter:/.*/},a=>boundaries[a.path]?{path:a.path,namespace:'w6'}:undefined);b.onLoad({filter:/.*/,namespace:'w6'},a=>({contents:boundaries[a.path],loader:'js'}));}}]});
 const file=path.join(cache,phase+'-host-diagnostic.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);const api=await import(pathToFileURL(file).href);
 const original={id:'n',data:{src:'fixture.png',rev:0}},saved={...original,data:{...original.data,vectorRebuild:{execution:'running'}}};
 globalThis.__w6State={activeId:'board',nodes:[saved],boards:{board:{}},edges:[]};
 let error;try{await api.probeVectorSource(original);}catch(e){error={message:e.message,stack:e.stack};}
 assert.match(error.message,/reading 'some'/);
 // 保持旧节点不变，只补齐真实boardStore本来具有的nodes/edges，观察是否越过查找进入字节边界。
 globalThis.__w6State.boards.board={nodes:[saved],edges:[]};
 await assert.rejects(api.probeVectorSource(original),/PROBE_ASSET_REACHED:fixture.png/);
 rows.push({phase,staleNodeIdentity:original!==saved,sparseBoardError:error,completeBoardReachesAssetBoundary:true});
}
await fs.writeFile(path.join(out,'host-diagnostic.json'),JSON.stringify(rows,null,2));console.log('PASS：W4前/当前均由旧节点身份＋空画布夹具触发some错误；补齐画布结构后进入字节探测边界');
