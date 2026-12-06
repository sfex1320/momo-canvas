/** 执行资产库真实回收/清理函数：外部文件引用不删除用户成品。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript'),root=process.cwd();
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/stk4-psd/asset-reference');assert(out.startsWith(path.resolve(root,'work/build-cache')+path.sep),'测试文件仅位于本工作区work/build-cache');await fs.mkdir(out,{recursive:true});
const source=await fs.readFile('src/core/stores/assetStore.ts','utf8'),ast=ts.createSourceFile('assetStore.ts',source,ts.ScriptTarget.Latest,true);
function method(name){let node;function visit(n){if(ts.isPropertyAssignment(n)&&n.name.getText(ast)===name&&ts.isArrowFunction(n.initializer))node=n.initializer;ts.forEachChild(n,visit);}visit(ast);assert(node,'真实资产库缺少'+name);return ts.transpileModule('const method='+node.getText(ast)+';', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText+'return method;';}
const deleted=[],writes=[],pending=[];let state;
const get=()=>state,set=value=>Object.assign(state,typeof value==='function'?value(state):value),persist=()=>writes.push('persist');
const deleteAssetFile=(file,thumb)=>{for(const value of [file,thumb].filter(Boolean)){const p=path.resolve(value);assert(p.startsWith(out+path.sep),'不得删除测试目录外文件');deleted.push(p);pending.push(fs.rm(p,{force:true}));}return Promise.resolve();};
const files=async label=>{const ref=path.join(out,label+'-用户成品.psd'),owned=path.join(out,label+'-托管文件.psd');await fs.writeFile(ref,'user-psd');await fs.writeFile(owned,'managed-psd');return{ref,owned};};
const make=(id,file,externalFile)=>({id,path:file,externalFile,kind:'other',deletedAt:Date.now()-31*86400000});
const first=await files('purge');state={items:[],trash:[make('ref',first.ref,true),make('owned',first.owned,undefined)],loaded:true};
const purge=new Function('get','set','persist','deleteAssetFile',method('purgeMany'))(get,set,persist,deleteAssetFile);await purge(['ref','owned']);await Promise.all(pending.splice(0));
assert.equal(await fs.readFile(first.ref,'utf8'),'user-psd','永久删除图库引用时必须保留用户保存目录中的PSD');await assert.rejects(()=>fs.stat(first.owned),{code:'ENOENT'});assert.equal(state.trash.length,0);assert.equal(writes.length,1);
const second=await files('expired'),saved={items:[],folders:[],trash:[make('ref2',second.ref,true),make('owned2',second.owned,undefined)]};state={items:[],trash:[],loaded:false};
const init=new Function('set','loadJSON','saveAssetSnapshot','deleteAssetFile','TRASH_DAYS','let initOnce=null;'+method('init'))(set,async()=>saved,async value=>writes.push(value),deleteAssetFile,30);
await init();await Promise.all(pending.splice(0));assert.equal(await fs.readFile(second.ref,'utf8'),'user-psd','超期清理索引时同样保留外部PSD');await assert.rejects(()=>fs.stat(second.owned),{code:'ENOENT'});assert.equal(state.loaded,true);assert.deepEqual(state.trash,[]);
const restore=new Function('get','set','persist',method('restoreMany'))(get,set,persist);state={items:[],trash:[make('restore-ref',second.ref,true)],loaded:true};restore(['restore-ref']);assert.equal(state.items[0].externalFile,true);assert.equal(state.items[0].deletedAt,undefined);assert.equal(await fs.readFile(second.ref,'utf8'),'user-psd');
await fs.writeFile(path.join(out,'summary.json'),JSON.stringify({passed:3,deleted,externalFiles:[first.ref,second.ref],source:'src/core/stores/assetStore.ts:purgeMany/init/restoreMany'},null,2));console.log('PASS 资产库永久删除/超期清理只移除外部PSD索引，恢复保留引用标记；托管旧文件仍真实删除');
