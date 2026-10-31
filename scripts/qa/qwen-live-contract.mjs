import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const root=join(process.env.APPDATA,'site.jinpengi.momo');
const settings=JSON.parse(await readFile(join(root,'settings.json'),'utf8')).v4;
const host=settings.comfy.host.replace(/\/+$/,'');
assert.ok(['127.0.0.1','localhost'].includes(new URL(host).hostname),'仅检查本机服务');
const response=await fetch(`${host}/object_info`);
assert.equal(response.status,200);
const info=await response.json();
const templates=JSON.parse(await readFile(join(root,'comfy-templates.json'),'utf8')).v1;
const tpl=templates.find(t=>t.name.includes('00_统一工作台')&&Object.values(t.workflow).some(n=>n.class_type==='Qwen21UnifiedEncode'));
assert.ok(tpl);
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled=await build({entryPoints:['src/core/services/comfy.ts'],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'只读实机协议',setup(b){
 b.onResolve({filter:/^\.\/http$/},()=>({path:'http',namespace:'qa'}));
 b.onResolve({filter:/modules\/comfy\/wfGraph$/},()=>({path:'graph',namespace:'qa'}));
 b.onLoad({filter:/.*/,namespace:'qa'},({path})=>({contents:path==='http'?`export const trimBase=s=>s.replace(/\\/+$/,'');export const xfetch=(...args)=>globalThis.__dryFetch(...args);export const readErrorBody=r=>r.text();`:`export const zhNode=n=>n.class_type;`}));
}}]});
const mod={exports:{}};new Function('module','exports','require',bundled.outputFiles[0].text)(mod,mod.exports,require);
let uploads=0,submitted;
globalThis.WebSocket=class{close(){}};
// 在 /prompt 边界截停；绝不提交生成、上传素材或读取用户画布。
globalThis.__dryFetch=async(url,opts={})=>{
 const path=new URL(url).pathname;
 if(path==='/object_info')return Response.json(info);
 if(path==='/upload/image')return Response.json({name:`qa_${++uploads}.png`});
 if(path==='/prompt'){submitted=JSON.parse(opts.body).prompt;throw Error('QA_STOP_BEFORE_SUBMIT');}
 throw Error(`不允许请求 ${path}`);
};
const checks=[],before=JSON.stringify(tpl);
for(const count of [0,1,3,10]){
 uploads=0;submitted=undefined;
 await assert.rejects(mod.exports.runComfyTemplate('http://dry-local.invalid',tpl,{}, {upstreamImages:Array.from({length:count},(_,i)=>'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII='+' '.repeat(i))}),/QA_STOP_BEFORE_SUBMIT/);
 const encoder=Object.values(submitted).find(n=>n.class_type==='Qwen21UnifiedEncode');
 const pe=submitted[encoder.inputs.mode[0]];
 assert.equal(pe.inputs.task,count>1?'多图编辑':count?'单图编辑':'文生图');
 assert.equal(Object.keys(encoder.inputs).filter(k=>/^image_\d+$/.test(k)).length,count);
 for(let i=1;i<=count;i++)assert.deepEqual(pe.inputs[`image_${i}`],encoder.inputs[`image_${i}`]);
 checks.push({images:count,task:pe.inputs.task,uploads,passed:true});
}
assert.equal(JSON.stringify(tpl),before);
const report={template:tpl.name,optionalImageSlots:Object.keys(info.Qwen21UnifiedEncode.input.optional).filter(k=>/^image_\d+$/.test(k)),checks,submittedToComfy:false};
await mkdir('docs/qa/asset-comfy-20260929',{recursive:true});
await writeFile('docs/qa/asset-comfy-20260929/live-contract.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
