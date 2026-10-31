import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out='docs/qa/scene-composite/auto-20260927';
const b=await build({stdin:{contents:'export * from "./src/core/sceneComposite/analysis";export * from "./src/core/semanticCutoutPlan";',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(mod,mod.exports,require);
const report={};
for(const name of ['old-cutout','scene','new-cutout']){
 const raw=JSON.parse(await readFile(`${out}/${name}.json`,'utf8'));
 try{
 const plan=(name==='new-cutout'?mod.exports.parseCutoutPlan:mod.exports.parseSceneAnalysis)(mod.exports.parseSceneJson(raw.text));
 report[name]={regions:plan.regions.map(r=>r.name),warnings:plan.warnings};
 await writeFile(`${out}/${name}-plan.json`,JSON.stringify(plan,null,2));
 }catch(e){report[name]={error:e.message};}
}
await writeFile(`${out}/parse-report.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
if(process.argv.includes('--sam')){
 const plan=JSON.parse(await readFile(`${out}/new-cutout-plan.json`,'utf8'));
 const task=`${out}/sam`;await mkdir(task,{recursive:true});
 await copyFile('测试素材/智能合成-20260927/01-室内场景.png',`${task}/source.png`);
 await writeFile(`${task}/request.json`,JSON.stringify({operation:'scene_refine'}));
 await writeFile(`${task}/mask.png`,JSON.stringify({regions:plan.regions}));
 const base=process.env.APPDATA+'/site.jinpengi.momo/poster';
 await new Promise((res,rej)=>{const p=spawn(base+'/runtime/Scripts/python.exe',['tools/poster/worker.py',task],{env:{...process.env,PYTHONUTF8:'1',MOMO_POSTER_MODELS:base+'/models'},stdio:'inherit'});p.on('exit',n=>n?rej(Error('worker '+n)):res());});
}
