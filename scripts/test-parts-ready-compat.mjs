/** P11-W2：逐件比较 P10a 既有夹具与 780fb66 的真实就绪规则。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const temp=resolve('work/build-cache/p11-w2');await mkdir(temp,{recursive:true});
const source=await readFile('src/core/quickElementRules.ts','utf8'),baseline=execFileSync('git',['show','780fb66:src/core/quickElementRules.ts'],{encoding:'utf8'});
await writeFile(resolve(temp,'quickElementRules.780fb66.ts'),baseline);
const load=async contents=>{const b=await build({stdin:{contents,resolveDir:resolve('src/core'),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));};
const before=await load(baseline),after=await load(source);
const transparentCard={protocol:'openai',model:'gpt-image-2.5'},transparentItem={id:'transparent',name:'件',role:'decoration',description:'保形',box:[0,0,1,1],selected:true,status:'idle'};
for(const size of [{width:500,height:500},{width:800,height:100},{width:100,height:800}])for(const mode of ['auto','rect','ellipse']){
 const item={...transparentItem,mask:{mode}},config={resolution:'2K',quality:'auto',view:'original'};
 assert.deepEqual(after.quickElementRequest(transparentCard,config,item,size),before.quickElementRequest(transparentCard,config,item,size),'支持透明通道的旧请求与提示词须逐字相同');
}
const fingerprintSource=await readFile('scripts/test-parts-fingerprint.mjs','utf8');
const oldFingerprintSource=fingerprintSource.slice(fingerprintSource.indexOf('export function legacyQuickElementFingerprint'),fingerprintSource.indexOf('const legacyReady')).replace('export function','function');
const legacy=new Function(oldFingerprintSource+';return legacyQuickElementFingerprint;')();
const fixtureSource=fingerprintSource.slice(fingerprintSource.indexOf("const data='data:"),fingerprintSource.indexOf('function stateFor'));
const fixture=new Function('legacyQuickElementFingerprint','legacyPartsAssemblyFingerprint',fixtureSource+';return fixture();')(legacy,()=> '');
const job=before.compactQuickElementJob(fixture),rows=[];
for(const item of job.items)for(const mode of ['auto','none','rect','roundRect','ellipse','circle'])for(const boxUnlocked of [undefined,false,true])for(const kind of ['empty','opaque','soft-only','transparent']){
 const variant={...item,mask:{mode,inset:9,radius:22,feather:2},boxUnlocked,result:{...item.result,alpha:{...item.result.alpha,kind}}};
 const expected=before.quickElementReady(job,variant),actual=after.quickElementReady(job,variant);
 assert.equal(actual,expected,`${item.id}/${mode}/${boxUnlocked}/${kind}`);
 assert.equal(after.quickElementFingerprint(job,variant),before.quickElementFingerprint(job,variant));
 rows.push({id:item.id,mode,boxUnlocked:boxUnlocked??null,kind,expected,actual});
}
const done=job.items[0],unlocked={...done,boxUnlocked:true},other={...done,id:'new',name:'新部件',box:[.6,.6,.1,.1],result:undefined};
assert.equal(after.quickElementBoxLocked(job,done),true);assert.equal(after.quickElementBoxLocked(job,unlocked),false);
assert.equal(after.quickElementBoxLocked(job,job.items.find(i=>i.id==='stale')),false);
const detected=[{...other,id:'overlap',box:done.box},other],preserved=after.preserveQuickElementBoxes({...job,items:[done]},detected);
assert.equal(preserved[0],done);assert.equal(preserved[0].result,done.result);assert.deepEqual(preserved.map(i=>i.id),[done.id,other.id]);
assert.deepEqual(after.preserveQuickElementBoxes({...job,items:[unlocked]},detected),detected);
assert.throws(()=>after.mergeQuickItems([done,other],[done.id,other.id]),/解锁/);
assert.throws(()=>after.mergeQuickItems([done,other],[done.id,other.id],job),/解锁/);
assert.equal(after.mergeQuickItems([unlocked,other],[done.id,other.id],job).length,1);
assert.equal(after.mergeQuickItems([{...done,result:{...done.result,inputFingerprint:'stale'}},other],[done.id,other.id]).length,1);
await writeFile(resolve(temp,'ready-compat.json'),JSON.stringify({baseline:'780fb66',fixture:'scripts/test-parts-fingerprint.mjs',count:rows.length,allEqual:true,rows},null,2));
console.log(`P11-W2 就绪兼容：${rows.length} 个逐件变体与 780fb66 完全一致；锁框、相交过滤、组合与解锁通过`);
