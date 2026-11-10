/** R2 长任务登记防漏：AST 全仓枚举、显式归属合同、编辑器重开映射与人工审计清单。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const ref=process.env.MOMO_QA_SOURCE_REF;
const sourceRead=file=>ref?execFileSync('git',['show',ref+':'+file],{encoding:'utf8',maxBuffer:16*1024**2}):fs.readFileSync(file,'utf8');
const require=createRequire(import.meta.url),ts=require('typescript');
const markers=new Set(['beginTask','trackRunCommand','registeredNodeCommand','gatedFlight','runNodeBatch','acquireSlot','generateImage','generateVideo','generateAudio','chatStream','chatOnce','chatPromptResult','llmTextTransform','productionRun','runComfyTemplate','renderToMp4','executePostProcess']);
const rows=[],beginCalls=[],asyncRows=[],files=[];
function scan(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const path=dir+'/'+e.name;if(e.isDirectory())scan(path);else if(/\.tsx?$/.test(path)&&!path.endsWith('.test.ts'))files.push(path);}}
function owner(node,source){for(let p=node.parent;p;p=p.parent){if(ts.isFunctionDeclaration(p)&&p.name)return p.name.text;if(ts.isArrowFunction(p)||ts.isFunctionExpression(p)){const a=p.parent;if(ts.isVariableDeclaration(a)||ts.isPropertyAssignment(a)||ts.isMethodDeclaration(a))return a.name.getText(source);}if(ts.isMethodDeclaration(p))return p.name.getText(source);}return '<模块>';}
if(ref)files.push(...execFileSync('git',['ls-tree','-r','--name-only',ref,'--','src'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(p=>/\.tsx?$/.test(p)&&!p.endsWith('.test.ts')));else scan('src');
for(const file of files){const source=sourceRead(file),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
 function record(n,marker){rows.push({file,owner:owner(n,ast),marker,line:ast.getLineAndCharacterOfPosition(n.getStart()).line+1});}
 function visit(n){
  if((ts.isFunctionDeclaration(n)||ts.isArrowFunction(n)||ts.isFunctionExpression(n)||ts.isMethodDeclaration(n))&&n.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))asyncRows.push({file,owner:ts.isFunctionDeclaration(n)?n.name?.text??'<匿名>':owner(n,ast),line:ast.getLineAndCharacterOfPosition(n.getStart()).line+1});
  if(ts.isCallExpression(n)){
   const name=n.expression.getText(ast);
   if(markers.has(name)||name==='jobCenter.begin')record(n,name);
   if(name==='useJobCenter.setState')record(n,'jobCenter投影');
   if(name==='invoke'&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0])&&/^(enhance_|vectorize_|vector_export|production_run|poster_local|media_(render|probe)|local_asr_(install|transcribe)|vector_parts_(install|status)|comfy_launch)/.test(n.arguments[0].text))record(n,'原生命令:'+n.arguments[0].text);
   if(name==='trackRunCommand'){
    const details=n.arguments[1]?.getText(ast)??'';
    assert.ok(/nodeId|projectId|scope|details/.test(details),`${file} 长命令缺少归属`);
    if(/nodeId/.test(details))assert.ok(/boardId/.test(details),`${file} 长命令缺少原画布`);
   }
   if(name==='beginTask'){
    const details=n.arguments[2]?.getText(ast)??'';
    assert.ok(/nodeId|projectId|scope|details/.test(details),`${file}:${ast.getLineAndCharacterOfPosition(n.getStart()).line+1} 缺少显式归属`);
    if(/nodeId/.test(details))assert.ok(/boardId/.test(details),`${file} 节点登记须同时提供原画布`);
    beginCalls.push({file,line:ast.getLineAndCharacterOfPosition(n.getStart()).line+1,details,code:ts.transpileModule(`beginTask(${n.arguments.map(a=>a.getText(ast)).join(',')});`,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText});
   }
  }
  if(ts.isNewExpression(n)&&n.expression.getText(ast)==='Worker')record(n,'Worker');
  if(ts.isVariableDeclaration(n)&&n.initializer&&ts.isNewExpression(n.initializer)&&['Map','Set'].includes(n.initializer.expression.getText(ast))&&/^(inflight|flights|pending|tasks|sessions|running|controllers|workers|runningProjects|mediaScopes)$/.test(n.name.getText(ast)))record(n,'账本:'+n.name.getText(ast));
  ts.forEachChild(n,visit);
 }visit(ast);
}
const counts={};for(const row of rows){const key=`${row.file}#${row.owner}#${row.marker}`;counts[key]=(counts[key]??0)+1;}
const asyncCounts={};for(const row of asyncRows){const key=`${row.file}#${row.owner}`;asyncCounts[key]=(asyncCounts[key]??0)+1;}
const manifestPath='scripts/run-task-coverage.json',out=process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-run-task-coverage";fs.mkdirSync(out,{recursive:true});
if(process.argv.includes('--write-inventory')){
 fs.writeFileSync(out+'/long-task-inventory.json',JSON.stringify(rows,null,2));fs.writeFileSync(out+'/begin-task-calls.json',JSON.stringify(beginCalls,null,2));fs.writeFileSync(out+'/async-inventory.json',JSON.stringify(asyncRows,null,2));
 console.log(JSON.stringify({calls:counts,asyncEntries:asyncCounts},null,2));process.exit(0);
}
const manifest=JSON.parse(sourceRead(manifestPath));
assert.deepEqual(counts,manifest.calls,'长任务入口发生变化：请登记/核对新入口后更新覆盖清单，不可静默放过');
assert.deepEqual(asyncCounts,manifest.asyncEntries,'新增异步入口须补归属/时长审计，防止使用新的执行API绕过长任务检查');
for(const row of rows)assert.ok(manifest.modules[row.file]?.trim(),`${row.file} 缺少已审查的归属/继承或排除理由`);
const control=sourceRead('src/core/runControl.ts'),canvas=sourceRead('src/modules/canvas/SmartCanvas.tsx');
const editors=[...control.match(/export type RunEditor = ([^;]+);/)[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]);
for(const editor of editors)assert.ok(canvas.includes(`task.editor==='${editor}'`),`二级界面 ${editor} 缺少 navigateRun 重开映射`);
const runner=sourceRead('src/core/runner.ts'),table=runner.match(/const RUNNERS:[\s\S]*?= \{([\s\S]*?)\n\};/)[1];
for(const line of table.split('\n').filter(line=>line.trim()))assert.match(line,/gated\(/,'RUNNERS 每项须走统一闸门');
fs.writeFileSync(out+'/long-task-inventory.json',JSON.stringify(rows,null,2));fs.writeFileSync(out+'/begin-task-calls.json',JSON.stringify(beginCalls,null,2));
fs.writeFileSync(out+'/async-inventory.json',JSON.stringify(asyncRows,null,2));
console.log(`PASS ${asyncRows.length} 个异步入口、${rows.length} 个长任务标记/账本、${beginCalls.length} 个 beginTask 的归属合同、${editors.length} 类重开映射及 RUNNERS 全表`);
