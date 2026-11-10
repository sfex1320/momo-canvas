const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 保留现役 assetUrl/isTauri 原函数检查；旧产物替换控件及其 hooks/JSX 用例已退役。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??path.join(agentEvidenceDir('current-output-selection')));
await fs.mkdir(out,{recursive:true});
const require=createRequire(path.join(root,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
// 只抽取原函数文本，不整包核心Runtime副作用（整包会拉入Zustand/Tauri插件链）；源文件SHA记入result.json。
const extractFn=(source,marker)=>{const at=source.indexOf(marker);assert.ok(at>=0,`现源码缺少 ${marker}`);const open=source.indexOf('{',at);assert.ok(open>at,`现源码函数体起点缺失 ${marker}`);let depth=0;for(let i=open;i<source.length;i++){if(source[i]==='{')depth++;else if(source[i]==='}'&&--depth===0)return source.slice(at,i+1);}assert.fail(`现源码函数体未闭合 ${marker}`);};
const assetFilesSource=await fs.readFile(path.join(root,'src/core/services/assetFiles.ts'),'utf8'),utilsSource=await fs.readFile(path.join(root,'src/core/utils.ts'),'utf8');
const extractedModules={
 'extracted-asset-url':`import {isTauri} from '__host:utils';\nimport {convertFileSrc} from '__host:tauri';\n${extractFn(assetFilesSource,'export function assetUrl(')}`,
 'hostUtils':utilsSource.match(/^export const isTauri.*$/m)?.[0]??assert.fail('现源码缺少 isTauri 定义'),
};
const mocks={tauri:`export const convertFileSrc=p=>'http://asset.localhost/'+encodeURIComponent(p);`};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export {assetUrl} from 'actual-asset-files';`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'当前输出隔离宿主端口',setup(b){
 b.onResolve({filter:/^actual-asset-files$/},()=>({path:'extracted-asset-url',namespace:'current-output-qa'}));
 b.onResolve({filter:/.*/},a=>{const name=a.path==='__host:utils'?'hostUtils':a.path==='__host:tauri'?'tauri':undefined;return name?{path:name,namespace:'current-output-qa'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'current-output-qa'},a=>{const extracted=extractedModules[a.path];if(extracted!==undefined)return {contents:extracted,loader:'ts',resolveDir:root};assert.ok(mocks[a.path],`隔离宿主缺少模块 ${a.path}`);return {contents:mocks[a.path],loader:'js',resolveDir:root};});
}}]});
const bundle=path.join(out,'actual-components.mjs');
await fs.writeFile(bundle,built.outputFiles[0].text);
globalThis.window={...(()=>{const events=new EventTarget();return{addEventListener:events.addEventListener.bind(events),removeEventListener:events.removeEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events)}})(),__TAURI_INTERNALS__:{}};
const api=await import(pathToFileURL(bundle).href+'?v='+Date.now());

const asset=(id,kind='image',mediaPath=`C:/qa/${id}.${kind==='video'?'mp4':'png'}`)=>({id,kind,name:id,path:mediaPath,mime:kind==='video'?'video/mp4':'image/png',size:1,source:'canvas',createdAt:1});
const tests=[];
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});console.log(`PASS ${name}`);}catch(error){tests.push({name,status:'FAIL',error:String(error.stack||error)});console.error(`FAIL ${name}\n${error.stack||error}`);}}
try{
 await test('现役 assetUrl 返回值可用',async()=>{
  for(const representation of ['raw','url']){const item=asset(`asset-${representation}`);assert.notEqual(api.assetUrl(item.path),undefined);}
 });
}finally{
 const sources={};for(const file of ['scripts/test-agent-current-output-selection.mjs'])sources[file]=createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex');
 for(const [file,text] of [['src/core/services/assetFiles.ts',assetFilesSource],['src/core/utils.ts',utilsSource]])sources[file]=createHash('sha256').update(text).digest('hex');
 const result={status:tests.some(t=>t.status==='FAIL')?'FAIL':'PASS',tests,sources,newModelCalls:0,networkRequests:0,boundary:'真实 assetUrl/isTauri 原函数；不启动 App/浏览器，不执行模型或原生验收。'};
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));
 delete globalThis.window;
 console.log(JSON.stringify({status:result.status,passed:tests.filter(t=>t.status==='PASS').length,failed:tests.filter(t=>t.status==='FAIL').length,sources}));
 if(result.status==='FAIL')process.exitCode=1;
}
