const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const req=createRequire(path.resolve('package.json')),{build}=createRequire(req.resolve('vite'))('esbuild'),out=process.argv[2]??agentEvidenceDir('video-duration-contract');
await fs.mkdir(out,{recursive:true});await build({logLimit:0,loader:{'.md':'text'},entryPoints:['src/core/agentRuntime/plan.ts'],outfile:path.resolve(out,'subject.mjs'),bundle:true,platform:'node',format:'esm'});const api=await import('file:///'+path.resolve(out,'subject.mjs').replaceAll('\\','/'));
const base=duration=>({summary:'视频时长合同工程回归，不生成',assumptions:[],questions:[],tasks:[{id:'video',kind:'videoGen',agent:'production',goal:'技术载体',priority:1,skills:[],inputs:[],dependsOn:[],data:{prompt:'技术输入',duration,aspect:'16:9'}}]}),tests=[];
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'})}catch(e){tests.push({name,status:'FAIL',error:String(e)})}}
await test('既有VideoGenData与参数事务使用字符串档位，合法旧值保持原样',()=>{for(const n of ['5','10','15','5.17'])assert.equal(api.validateAgentPlan(base(n),[]).tasks[0].data.duration,n)});
await test('原非法类型与范围仍拒绝；不因错误的数值假设放宽节点合同',()=>{for(const n of [5,5.17,60,NaN,Infinity,0,-1,60.01,true,{},null,'','NaN'])assert.throws(()=>api.validateAgentPlan(base(n),[]))});
await test('既有规划Schema保持字符串，未把新假设伪装成节点需求',()=>{const s=api.agentPlanJsonSchema();assert(JSON.stringify(s).includes('duration'));const walk=v=>{if(!v||typeof v!=='object')return;if(v.properties?.kind?.const==='videoGen')return v.properties.data.properties.duration;for(const x of Object.values(v)){if(Array.isArray(x)){for(const y of x){const z=walk(y);if(z)return z}}else{const z=walk(x);if(z)return z}}};assert.equal(walk(s).type,'string')});
const result={scope:'EXISTING_STRING_CONTRACT_REGRESSION_NOT_NEW_FEATURE',tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,newModelCalls:0,actualVideoGeneration:'UNVERIFIED_NOT_EXECUTED'};await fs.writeFile(path.resolve(out,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
