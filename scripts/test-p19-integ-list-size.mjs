/** P19：大量保守输入只差少量路径时，默认清单有界且可逐组无损还原。 */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const runner=await import(pathToFileURL(resolve(process.env.MOMO_QA_OUTPUT_RUNNER??'scripts/run-p13-integ.mjs')).href);
const hash=files=>createHash('sha256').update(JSON.stringify(files)).digest('hex');
const common=Array.from({length:5900},(_,i)=>'src/保守输入/模块-'+String(i).padStart(5,'0')+'.ts');
const inputSets={},tests=[];
for(let i=0;i<690;i++){
 const files=Object.freeze([...common.filter((_,index)=>i%5!==0||index!==i),
  'scripts/附加-'+i+'.mjs',...(i%2?['fixtures/附加-'+i+'.json']:[])].sort());
 const fileSet=hash(files);inputSets[fileSet]=files;
 tests.push(Object.freeze({script:'test-list-size-'+i+'.mjs',lane:'cpu',inputs:Object.freeze({mode:'conservative',fileSet})}));
}
Object.freeze(inputSets);Object.freeze(tests);
const plan=Object.freeze({speed:'full',port:Number(process.env.MOMO_QA_PORT??1510),concurrency:Object.freeze({jobs:12,browserJobs:6}),tests,inputSets,fixtureSets:Object.freeze({}),fingerprintEvidence:Object.freeze({unchanged:'完整证据'})});
const started=performance.now(),output=runner.planOutput(plan),text=JSON.stringify(output,null,2),bytes=Buffer.byteLength(text);
assert.ok(bytes<2_000_000,'690组各5900个路径的默认清单必须小于2MB，实际为 '+bytes+' 字节');
const smallBytes=Buffer.byteLength(JSON.stringify(runner.planOutput({...plan,tests:tests.slice(0,69)}),null,2));
assert.ok(bytes-smallBytes<1_000_000,'再增加621组不能重复写出621份完整的保守输入');
const packed=JSON.parse(text);
for(const row of tests)assert.deepEqual(runner.restoreInputSet(packed.inputSets,row.inputs.fileSet),inputSets[row.inputs.fileSet],'每组新增和移除的路径必须逐项还原：'+row.script);
assert.deepEqual(packed.tests,tests,'默认清单不能改变测试顺序、分组或输入引用');
assert.equal(runner.planOutput(plan,true),plan,'verbose仍直接返回原计划');
assert.equal(packed.fingerprintEvidence,undefined);
const firstKey=tests[0].inputs.fileSet,copy=runner.restoreInputSet(packed.inputSets,firstKey);
copy.push('只改调用方副本');
assert.deepEqual(runner.restoreInputSet(packed.inputSets,firstKey),inputSets[firstKey],'还原结果不能污染后续读取');

// 多种规模、互不重叠的依赖簇不能被迫重复引用同一个超大基准。
const clusterSets={},clusterTests=[],clusters=[5900,2500,300].map((count,cluster)=>Array.from({length:count},(_,i)=>'src/依赖簇-'+cluster+'/模块-'+String(i).padStart(5,'0')+'.ts'));
for(let i=0;i<690;i++){
 const files=[...clusters[i%3],'scripts/独立附加-'+i+'.mjs'].sort(),fileSet=hash(files);
 clusterSets[fileSet]=files;clusterTests.push({script:'test-cluster-'+i+'.mjs',inputs:{mode:'conservative',fileSet}});
}
const clusterText=JSON.stringify(runner.planOutput({tests:clusterTests,inputSets:clusterSets,fixtureSets:{}}),null,2),clusterBytes=Buffer.byteLength(clusterText),clusterOutput=JSON.parse(clusterText);
assert.ok(clusterBytes<2_000_000,'690组混合规模的依赖簇也必须小于2MB，实际为 '+clusterBytes+' 字节');
for(const row of clusterTests)assert.deepEqual(runner.restoreInputSet(clusterOutput.inputSets,row.inputs.fileSet),clusterSets[row.inputs.fileSet]);

// 小清单、完全不同的清单及旧格式也必须完整保留，不为压缩扩大输出。
const edgeSets={empty:[],short:['src/小文件.ts'],other:['a','b','c'],quoted:['src/引号".ts','src/换行\n.ts']};
const edgePlan={tests:Object.keys(edgeSets).map(fileSet=>({script:fileSet,inputs:{fileSet}})),inputSets:edgeSets,fixtureSets:{}};
const edge=JSON.parse(JSON.stringify(runner.planOutput(edgePlan)));
for(const [key,files]of Object.entries(edgeSets))assert.deepEqual(runner.restoreInputSet(edge.inputSets,key),files);
assert.equal(runner.restoreInputSet({legacy:['z','a','a']},'legacy').join(','),'z,a,a','读取旧数组格式不改顺序和重复项');
assert.deepEqual(runner.restoreInputSet({format:'path-ranges-v1',files:['a','b','c','d','e'],sets:{sample:'0,2,4'}},'sample'),['a','c','e']);
assert.deepEqual(runner.restoreInputSet({format:'path-ranges-v1',files:Array.from({length:12},(_,i)=>'file-'+i),sets:{sample:'0-2,a-b'}},'sample'),['file-0','file-1','file-2','file-10','file-11'],'编号按36进制读取，范围含首尾');
assert.throws(()=>runner.restoreInputSet({},'missing'),/输入清单/,'缺失组不能伪装成空输入');
for(const encoded of ['0-5','2-0','0-2,2','-1','0,','NaN','zzzzzzzzzzzzzzzz'])assert.throws(()=>runner.restoreInputSet({format:'path-ranges-v1',files:['a','b','c'],sets:{bad:encoded}},'bad'),/输入清单/,'越界、倒序、重叠和非法编号不能静默丢失输入');
assert.throws(()=>runner.restoreInputSet({format:'future',files:['a'],sets:{bad:'0'}},'bad'),/输入清单/);
assert.throws(()=>runner.restoreInputSet({format:'path-ranges-v1',files:['a'],sets:{}},'files'),/输入清单/,'不能把字典误认成某个测试的完整清单');
assert.throws(()=>runner.restoreInputSet({format:'path-ranges-v1',files:[null],sets:{bad:'0'}},'bad'),/输入清单/);

const evidence=resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_CACHE??'work/build-cache/p19-listsize/list-size-selftest');
const rel=relative(process.cwd(),evidence);
assert.ok(/^G:[\\/]/i.test(evidence)&&!isAbsolute(rel)&&!rel.split(/[\\/]/).includes('..'),'证据必须在当前G盘工作区');
await mkdir(evidence,{recursive:true});
const report={passed:true,groups:tests.length,commonFiles:common.length,smallGroups:69,smallBytes,bytes,clusterGroups:clusterTests.length,clusterBytes,limitBytes:2_000_000,restoredGroups:tests.length+clusterTests.length,elapsedMs:Math.round(performance.now()-started)};
await writeFile(join(evidence,'list-size-results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
