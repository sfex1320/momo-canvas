// 捕获描述漂移和能力遗漏；不执行模型或本机处理。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const b=await build({stdin:{contents:"export * from './src/core/agentRuntime/derivedCapabilities';export * from './src/core/agentRuntime/derivedTask';export {agentPlanJsonSchema} from './src/core/agentRuntime/plan';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent'});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const a=m.exports,k=Object.keys(a.AGENT_DERIVED_CAPABILITIES);
const schemas=a.agentPlanJsonSchema().properties.tasks.items.anyOf,legacy=JSON.parse(readFileSync('scripts/fixtures/agent-derived-legacy-descriptors.json','utf8'));
const vector={fields:{vectorize:a.AGENT_DERIVED_FIELDS.vectorize},context:{vectorize:a.AGENT_DERIVED_TASK_CONTEXT.vectorize},schemas:schemas.filter(v=>v.properties.kind.const==='vectorize')};
assert.equal(JSON.stringify(vector),JSON.stringify({fields:{vectorize:legacy.fields.vectorize},context:{vectorize:legacy.context.vectorize},schemas:legacy.schemas.filter(v=>v.properties.kind.const==='vectorize')}),'旧vectorize完整字段/规划描述/schema序列化逐字节不可漂移');
const actual={fields:Object.fromEntries(k.map(v=>[v,a.AGENT_DERIVED_FIELDS[v]])),context:Object.fromEntries(k.map(v=>[v,a.AGENT_DERIVED_TASK_CONTEXT[v]])),schemas:schemas.filter(v=>k.includes(v.properties.kind.const)),descriptors:Object.fromEntries(k.map(kind=>[kind,Object.fromEntries(Object.entries(a.AGENT_DERIVED_CAPABILITIES[kind]).filter(([,value])=>typeof value!=='function').map(([key,value])=>[key,value instanceof RegExp?String(value):value]))]))};
assert.equal(JSON.stringify(actual),JSON.stringify(JSON.parse(readFileSync('scripts/fixtures/agent-paid-descriptors.json','utf8'))),'本轮完整派生目录/费用说明/参数/schema须逐字节匹配审查后的新快照');
assert.deepEqual(a.AGENT_DERIVED_CAPABILITIES.enhanceLocal.engines,['local','vosr','vector','model']);
assert(!('seedvr' in a.AGENT_DERIVED_TASK_CONTEXT.enhanceLocal.engines));
assert.throws(()=>a.validateAgentDerivedData('enhanceLocal',{engine:'seedvr',target:'4k'}),/已下架.*vosr.*local/);
assert.doesNotThrow(()=>a.AGENT_DERIVED_CAPABILITIES.enhanceLocal.validate({engine:'seedvr',target:'4k'},'historical'));
assert(a.AGENT_DERIVED_CAPABILITIES.enhanceLocal.requiredChecksFor({engine:'vosr'}).includes('derived-vosr-route'));
assert.equal(a.agentDerivedCostClass('enhanceLocal',{engine:'vosr'}),'free-local');
assert.deepEqual(a.agentDerivedFieldSchema('enhanceLocal','skinTexture'),{type:'string',enum:['off','light','medium']});
assert.deepEqual(a.agentDerivedFieldSchema('enhanceLocal','skinTextureStrength'),{type:'number',minimum:0,maximum:1});
assert(a.AGENT_DERIVED_FIELDS.enhanceLocal.includes('skinTexture'));
assert(a.AGENT_DERIVED_FIELDS.enhanceLocal.includes('skinTextureStrength'));
// 放大合同有意收紧：倍率1不再接受，完整快照同时锁定新门与其余能力不漂移。
assert.equal(a.agentDerivedFieldSchema('enhanceLocal','factor').exclusiveMinimum,1);
assert(a.AGENT_DERIVED_CAPABILITIES.enhanceLocal.requiredChecks.includes('derived-upscale'));
assert(a.AGENT_DERIVED_CAPABILITIES.enhanceLocal.requiredChecksFor({engine:'model'}).includes('derived-upscale'));
assert.equal(a.agentDerivedCostClass('enhanceLocal',{engine:'model'}),'paid');
for(const operation of ['outpaint','inpaint','textEdit'])assert.equal(a.agentDerivedCostClass('imageEdit',{operation}),'paid');
for(const kind of ['relight','multiAngle'])assert.equal(a.agentDerivedCostClass(kind,{}),'paid');
for(const [kind,c] of Object.entries(a.AGENT_DERIVED_CAPABILITIES)){assert.equal(kind,c.kind);assert(c.fields.length);for(const p of ['validate','execute','outputChecks','assertAvailable'])assert.equal(typeof c[p],'function');assert(c.source.media);assert(c.requiredChecks.length);for(const f of c.fields)assert(c.fieldSchema(f));assert(c.purpose.length>10);assert(c.outputKind);}
assert.equal(a.getAgentDerivedCapability('unregistered'),undefined);console.log('PASS registry, unchanged legacy vectorize snapshot and full paid capability snapshot');
// 直接绘制SVG只追加新种类；旧vectorize的逐字节合同仍由上面的断言完整锁定。
assert.equal(a.AGENT_DERIVED_CAPABILITIES.svgDraw.costClass,'chat');
assert.equal(a.AGENT_DERIVED_CAPABILITIES.svgDraw.nodeKind,'image');
assert.equal(a.AGENT_DERIVED_CAPABILITIES.svgDraw.outputKind,'vector');
assert.equal(a.AGENT_DERIVED_CAPABILITIES.svgDraw.source.min,0);
assert.equal(a.agentDerivedFieldSchema('svgDraw','brief').maxLength,400);
