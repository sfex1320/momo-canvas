// 使用真实失败回执对应的原节点验证上下文投影；不调用模型。
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
const require=createRequire(import.meta.url),{transform}=createRequire(require.resolve('vite/package.json'))('esbuild'),out=path.resolve(process.argv[2]);await fs.mkdir(out,{recursive:true});
const original=await fs.readFile('src/core/canvasTask/context.ts','utf8'),code=original.replace(/^import .*;\r?$/gm,'');
const ports=`const useBoard={getState:()=>globalThis.__contextBoard},useAgent={getState:()=>({})};const outPortType=()=>"text",resolveModelCard=()=>{throw Error('隔离模型配置，无调用')},modelKey=()=>'',nodeMainImage=()=>undefined,chatCaps=()=>({}),imageFamily=()=>'',semanticSignature=n=>n.id;`;
const compiled=await transform(ports+code,{loader:'ts',format:'esm'}),file=path.join(out,'actual-context.mjs');await fs.writeFile(file,compiled.code,{flag:'wx'});const{readCanvasContext}=await import(pathToFileURL(file));
const f=JSON.parse(await fs.readFile('work/agent-runs/20261025-authorized-real-acceptance/shot-cards/actual-result.json','utf8')),n=f.nodes.find(n=>n.id==='agent_et-5a_h9ndTya3_three_shot_plan'),u={id:'upstream',type:'prompt',position:{x:0,y:0},data:{text:'上游'.repeat(1800)}};
globalThis.__contextBoard={activeId:'board',boards:{board:{meta:{name:'隔离上下文'}}},nodes:[n,u],edges:[{source:u.id,target:n.id}]};
const before=JSON.stringify(globalThis.__contextBoard),c=readCanvasContext('board',[n.id]);
assert(c.nodes.find(x=>x.id===n.id).text===n.data.text,'所选真实三镜3090字正文不得静默截为1000字');
const short=c.nodes.find(x=>x.id===u.id);assert.equal(short.text.length,1000);assert.equal(short.textTruncated,true,'未选上游摘要必须明确标注截断');assert.equal(short.textLength,u.data.text.length);assert.equal(JSON.stringify(globalThis.__contextBoard),before,'只读投影不得改原稿');
const group={id:'group',type:'group',position:{x:0,y:0},data:{}};n.parentId='group';globalThis.__contextBoard.nodes.push(group);assert(readCanvasContext('board',['group']).nodes.find(x=>x.id===n.id).text===n.data.text,'选择组时也应保全组内正文');delete n.parentId;
const old=n.data.text;n.data.text='长'.repeat(12001);assert.throws(()=>readCanvasContext('board',[n.id]),/12000|过长|超过/,'超单节点界限不得静默截断');n.data.text=old;
globalThis.__contextBoard.nodes=Array.from({length:3},(_,i)=>({id:'full'+i,type:'prompt',position:{x:0,y:0},data:{text:'汉'.repeat(11000)}}));globalThis.__contextBoard.edges=[];assert.throws(()=>readCanvasContext('board',['full0','full1','full2']),/64|上下文|字节/,'完整所选正文必须有总量保护');
await fs.writeFile(path.join(out,'result.json'),JSON.stringify({status:'PASS',checks:8,newModelCalls:0,originalTextLength:old.length})+'\n',{flag:'wx'});console.log('PASS 8：真实所选/组内全文、上游截断标记、只读、单节点和总上下文边界');
