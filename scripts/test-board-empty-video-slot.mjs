import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const root=process.cwd(),out=path.resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)??(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-board-empty-video-slot'));await fs.mkdir(out,{recursive:true});
const require=createRequire(path.join(root,'package.json')),ts=require('typescript'),esbuild=createRequire(require.resolve('vite'))('esbuild'),sourcePath='src/core/stores/boardStore.ts',source=await fs.readFile(sourcePath,'utf8'),ast=ts.createSourceFile(sourcePath,source,ts.ScriptTarget.Latest,true);
const names=['REMOVED_KINDS','LEGACY_EDIT_LABEL','INTERRUPTED_MSG'],decls=names.map(name=>{const n=ast.statements.find(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(ast)===name));assert(n,name);return n.getText(ast)});
const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='sanitizeNodes');assert(fn);
const text=decls.join('\n')+'\n'+fn.getText(ast)+"\nconst normalizeScene=()=>{throw Error('本专项不执行场景迁移')},recoverPosterJob=()=>{throw Error('本专项不执行海报恢复')},compactError=x=>x;export{sanitizeNodes};";
const built=await esbuild.transform(text,{loader:'ts',format:'esm',target:'es2022'}),modulePath=path.join(out,'actual-sanitizer.mjs');await fs.writeFile(modulePath,built.code,{flag:'wx'});const{sanitizeNodes}=await import(pathToFileURL(modulePath).href);
// 将原问题的字段结构保存在测试中，冷载入不依赖未入库的原生运行日志。
const node={id:'comfy-fixture',type:'comfy',position:{x:0,y:0},data:{templateId:'fixture',status:'done',results:['http://asset.localhost/existing.png'],videoResults:[],textOut:'',textOutEdited:false}},tests=[];
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'})}catch(e){tests.push({name,status:'FAIL',error:String(e)})}}
await test('Comfy显式空视频槽冷载入必须保留',()=>{const r=sanitizeNodes([structuredClone(node)],true);assert.deepEqual(r.nodes[0].data.videoResults,[]);assert.deepEqual(r.nodes[0].data.results,node.data.results);assert.equal(r.nodes[0].data.textOut,'');assert.equal(r.nodes[0].data.textOutEdited,false);assert.equal(r.freshlyInterrupted,0);});
await test('未声明视频槽仍保持缺失，不自动补造字段',()=>{const n=structuredClone(node);delete n.data.videoResults;const d=sanitizeNodes([n]).nodes[0].data;assert(!Object.hasOwn(d,'videoResults'));});
await test('只有失效blob的视频槽仍清除，避免死链接跨进程',()=>{const n=structuredClone(node);n.data.videoResults=['blob:expired'];assert.equal(sanitizeNodes([n]).nodes[0].data.videoResults,undefined);});
await test('真实视频引用保留，夹带blob只移除失效引用',()=>{const n=structuredClone(node);n.data.videoResults=['http://asset.localhost/existing.mp4','blob:expired'];assert.deepEqual(sanitizeNodes([n]).nodes[0].data.videoResults,['http://asset.localhost/existing.mp4']);});
await test('原跨进程中断标记继续生效，切板不误中断',()=>{const n=structuredClone(node);n.data.status='running';const cold=sanitizeNodes([n],true),warm=sanitizeNodes([n],false);assert.equal(cold.nodes[0].data.status,'error');assert.equal(cold.freshlyInterrupted,1);assert.equal(warm.nodes[0].data.status,'running');assert.equal(warm.freshlyInterrupted,0);});
const result={at:new Date().toISOString(),pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,tests,source:sourcePath,sourceSHA256:createHash('sha256').update(source).digest('hex'),scope:'原生产私有sanitizeNodes函数及便携字段夹具；不访问App/模型；非原生重启通过',newModels:0};await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
