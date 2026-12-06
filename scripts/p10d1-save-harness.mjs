// 保存测试共用夹具：执行生产源码，仅隔离 Tauri 文件边界，不连接原生应用。
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {webcrypto,createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {legacyBlobSource,legacySaveSource} from './p10d1-save-legacy.mjs';
const require=createRequire(import.meta.url);
export const {transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
export const root=resolve('.'),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/p10d1'),evidence=resolve(process.env.MOMO_QA_EVIDENCE??cache);
export {legacyBlobSource,legacySaveSource};
export const digest=s=>createHash('sha256').update(s).digest('hex');
export const dataURL=(size,id)=>'data:image/png;base64,'+String(id).padStart(12,'0')+'A'.repeat(size-34);
export async function sources(phase='after') {
 const blob=phase==='before'?legacyBlobSource:await readFile('src/core/blobStore.ts','utf8');
 const board=await readFile('src/core/stores/boardStore.ts','utf8');
 return {blob,save:phase==='before'?legacySaveSource:board.slice(board.indexOf('async function saveBoardSnapshot(strict: boolean)'),board.indexOf('export const useBoard = create<BoardState>'))};
}
export async function blobCode(phase='after',tauri=true,budget) {
 let {blob}=await sources(phase);
 blob=blob.replace('import { isTauri } from "./utils";',`const isTauri=${tauri};`)
  .replace('import { nativeWorkbenchQaProfile } from "../platform/env";', 'const nativeWorkbenchQaProfile = undefined;')
  .replaceAll('await import("@tauri-apps/plugin-fs")','ports.fs').replaceAll('await import("@tauri-apps/api/path")','ports.path');
 if(budget)blob=blob.replace(/const BLOB_CACHE_CHAR_BUDGET = [^;]+;/,`const BLOB_CACHE_CHAR_BUDGET = ${budget};`);
 return (await transform(blob,{loader:'ts',format:'cjs',target:'es2022'})).code;
}
export async function blobHost(options={}) {
 const files=new Map(),writes=[],hashes=[];let gate,failWrite=false,writeHook;
 const ports={fs:{exists:async p=>p.endsWith('/blobs')||files.has(p),mkdir:async()=>{},writeTextFile:async(p,s)=>{if(gate)await gate;if(writeHook)await writeHook(p);if(failWrite)throw Error('隔离写盘失败');files.set(p,options.retainContent===false?null:s);writes.push(p);},readTextFile:async p=>{if(!files.has(p))throw Error('缺失');return files.get(p);},readDir:async()=>[...files.keys()].map(p=>({name:p.split('/').at(-1),isFile:true})),remove:async p=>{files.delete(p);}},path:{appDataDir:async()=> 'G:/isolated',join:async(...parts)=>parts.join('/')}};
 const module={exports:{}};new Function('module','exports','ports','crypto',await blobCode(options.phase,options.tauri,options.budget))(module,module.exports,ports,{subtle:{digest:async(...args)=>{hashes.push(args[1].byteLength);return webcrypto.subtle.digest(...args);}}});
 return {...module.exports,files,writes,hashes,setGate:p=>{gate=p;},setFailure:v=>{failWrite=v;},setWriteHook:fn=>{writeHook=fn;}};
}
export async function saveHost(blob,{phase='after',initial,saveGate,onSet}={}) {
 const {save}=await sources(phase),code=(await transform(`export function host(ports){
 const {externalizeBoards,saveJSON,initial}=ports;let state=initial,protectMode=false,saveSeq=0,boardSaveChain=Promise.resolve(),saveTimer=null,lastRollingBackup=0;
 const BACKUP_ROLLING='boards.backup.rolling.json';const get=()=>state,useBoard={getState:get,setState:p=>{state={...state,...p};ports.onSet?.(p);}};
 const Date={now:()=>ports.now};${save.replace(/^export /gm,'')}
 return {save:saveBoardSnapshot,flush:flushBoards,get,set:p=>useBoard.setState(p),protect:v=>{protectMode=v;},settle:()=>boardSaveChain};
}`,{loader:'ts',format:'cjs',target:'es2022'})).code;
 const writes=[],ports={initial,onSet,now:1000001,externalizeBoards:blob.externalizeBoards,saveJSON:async(name,key,value)=>{if(saveGate)await saveGate(name,value);writes.push({name,key,bytes:JSON.stringify({[key]:value})});}},module={exports:{}};
 new Function('module','exports',code)(module,module.exports);return {...module.exports.host(ports),writes,ports};
}
export function fixture(){
 const node=(id,src)=>({id,type:'image',position:{x:1,y:2},data:{src,unknown:{text:'原中文',empty:null},small:'data:x'}});
 const a=[node('a',dataURL(240000,1)),node('b',dataURL(210000,2))],b=[node('c',dataURL(230000,3))];
 const rec=(id,nodes)=>({meta:{id,name:id,updatedAt:1,extra:'未知字段'},nodes,edges:[]});
 return {loaded:true,activeId:'a',order:['a','b'],nodes:a,edges:[{id:'edge',source:'a',target:'b'}],boards:{a:rec('a',a),b:rec('b',b)},archived:{old:rec('old',[node('old',dataURL(220000,4))])}};
}
export async function report(name,result){await mkdir(evidence,{recursive:true});await writeFile(join(evidence,name+'.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));}
export const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
