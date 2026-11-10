// W16f：冻结分区原文的泛称、明确列举、歧义和历史路径；纯规则，禁止网络。
import assert from 'node:assert/strict';
import {loadAgentTestModule} from './qa/agent-test-support.mjs';
globalThis.fetch=()=>{throw Error('分区规则测试禁止网络');};
const api=await loadAgentTestModule('src/core/agentRuntime/semanticCanvasSections.ts');
const runFor=sourceText=>({goal:sourceText,goalSupervisor:{manifestFrozen:true,originalGoal:sourceText,deliverables:[{id:'layout',sourceText,source:'original-goal'}]}});
let checks=0;
for(const text of ['清晰分区排版','将整个画布的已有内容清晰分区排版','规范整个画布的分区布局','整理分组排版','分成三栏排版','分区：原图','按 原图 分组','分区：「摄影和绘画」']){
 const run=runFor(text),before=structuredClone(run),parsed=api.parseFrozenSemanticSections(run);
 assert.equal(parsed.requested,false,text);assert.deepEqual(parsed.sections,[],text);assert.deepEqual(parsed.unmet,[],text);assert.deepEqual(parsed.deliverableIds,[],text);assert.equal(api.requiresSemanticCanvasSections(run),false,text);assert.deepEqual(run,before);checks+=6;
}
for(const [text,names]of [['分区：原图、放大',['原图','放大']],['按 原图/放大/矢量 分组',['原图','放大','矢量']],['分成两栏：原图、放大',['原图','放大']]]){
 const p=api.parseFrozenSemanticSections(runFor(text));assert.equal(p.requested,true);assert.deepEqual(p.sections.map(s=>s.title),names);assert.deepEqual(p.unmet,[]);assert.deepEqual(p.deliverableIds,['layout']);checks+=4;
}
for(const text of ['分区：原图、原图','分成三栏：原图、放大','分成两栏：原图','分区：原图或放大','分区：原图、','分区 原图、放大','按内容自动分区']){
 const p=api.parseFrozenSemanticSections(runFor(text));assert.equal(p.requested,true,text);assert(p.unmet.length>0,text);checks+=2;
}
for(const [text,profile]of [['历史保留内容、本轮剧本、交付说明、复用图片四个分区','script'],['整个画布分区：历史候选、剧本、交付说明、复用图片','script'],['整理成目标、实际作品、复用素材、交付四个规范语义分区','work'],['分区 目标 实际作品 复用素材 交付','work']]){
 const run=runFor(text),p=api.parseFrozenSemanticSections(run);assert.equal(p.requested,true,text);assert.equal(api.semanticCanvasProfile(run),profile,text);checks+=2;
}
const r=runFor('清晰分区排版');r.goal='分区：原图、放大';assert.equal(api.requiresSemanticCanvasSections(r),false);checks++;
const missingSource=runFor('分区：原图、放大');missingSource.goalSupervisor.originalGoal='只写文字';assert(api.parseFrozenSemanticSections(missingSource).unmet.some(s=>s.includes('原目标原文')));checks++;
console.log('PASS '+checks+' frozen semantic-section checks; network=0');
