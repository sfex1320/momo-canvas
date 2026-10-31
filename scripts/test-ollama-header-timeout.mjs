// 冷启动耗时不能被固定90秒响应头等待误杀；仅隔离HTTP，实际NDJSON解析保持原代码。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.__ollamaTimeoutCalls=[];
try{
 const built=await build({stdin:{contents:"export {streamOllamaChat} from './src/core/services/ollama';",resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',write:false,plugins:[{name:'仅HTTP受控端口',setup(b){b.onResolve({filter:/^\.\/http$/},()=>({path:'http',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`export const trimBase=s=>s.endsWith('/')?s.slice(0,-1):s;export const xfetch=async(url,opts,config)=>{globalThis.__ollamaTimeoutCalls.push({url,opts,config});return new Response(JSON.stringify({message:{content:'真实解析路径'},done:true})+'\\n')};`}));}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const call=m.exports.streamOllamaChat,card={baseUrl:'http://127.0.0.1:11434',model:'configured-local'};
 assert.equal((await call(card,[{role:'user',text:'测试'}],{})).text,'真实解析路径');assert.equal(globalThis.__ollamaTimeoutCalls.at(-1).config?.timeoutMs,undefined,'旧调用保留90秒缺省');
 const c=new AbortController();await call(card,[],{headerTimeoutMs:180000,signal:c.signal});assert.equal(globalThis.__ollamaTimeoutCalls.at(-1).config?.timeoutMs,180000);assert.equal(globalThis.__ollamaTimeoutCalls.at(-1).opts.signal,c.signal);
 for(const value of [0,-1,NaN,Infinity,600001,1.5]){const before=globalThis.__ollamaTimeoutCalls.length;await assert.rejects(()=>call(card,[],{headerTimeoutMs:value}),/响应头等待/);assert.equal(globalThis.__ollamaTimeoutCalls.length,before);}
 // 实际adapter函数体转译执行，验证上层选项确实进入原Ollama接口。
 const source=ts.createSourceFile('llm.ts',await readFile('src/core/services/llm.ts','utf8'),ts.ScriptTarget.Latest,true),adapter=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='streamOllamaAdapter');assert.ok(adapter);
 const js=ts.transpileModule(adapter.getText(source),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.None}}).outputText;
 let forwarded;const fn=new Function('streamOllamaChat',js+';return streamOllamaAdapter;')(async(...a)=>{forwarded=a[2];return{text:'ok',reasoning:''}});await fn(card,[],{ollamaHeaderTimeoutMs:180000});assert.equal(forwarded.headerTimeoutMs,180000);
 console.log('通过：旧调用缺省不变、冷启动响应头180秒、取消信号保留、六类非法界限在HTTP前拒绝、实际上层adapter转交。');
}finally{delete globalThis.__ollamaTimeoutCalls;}
