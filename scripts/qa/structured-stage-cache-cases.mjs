/** 阶段缓存专用的完整矩阵；稳定顺序与旧夹具/改动顺序一致，不加载产品管线。 */
import assert from 'node:assert/strict';
import {shardCases} from './shard.mjs';
import {expectedCaseFailures} from './p13-integ-policy.mjs';
export const stageCacheFixtures=['秋日','画板 1','画板 2','画板 3','启航'];
const changes=['容差','结构优化','叠放','颜色数','渐变','色板合并','归属线','部件来源'];
export const stageCacheCaseId=(name,change)=>name+' · '+(change==='颜色数'?'六色':change);
export const stageCacheCases=stageCacheFixtures.flatMap(name=>changes.slice(0,name==='启航'?2:8).map(change=>({name,change,case:stageCacheCaseId(name,change)})));
assert.equal(stageCacheCases.length,34,'原阶段缓存矩阵必须保持34项');
assert.equal(new Set(stageCacheCases.map(r=>r.case)).size,34,'矩阵用例id不得重复');
export function stageCacheSelection(){
 const cases=shardCases(stageCacheCases),sharded=process.env.MOMO_QA_SHARD_INDEX!==undefined||process.env.MOMO_QA_SHARD_COUNT!==undefined;
 const index=sharded?Number(process.env.MOMO_QA_SHARD_INDEX):0,count=sharded?Number(process.env.MOMO_QA_SHARD_COUNT):1;
 return {cases,sharded,index,count,runUnit:!process.env.MOMO_QA_STAGE_CACHE_CHILD&&(!sharded||index===0)};
}
/** 保留原失败结果；同id的非登记拒绝加表外失败，不能被驱动仅按id放行。 */
export function stageCacheCaseResults(caseId,error){
 const row={case:caseId,status:error?'failed':'passed',...(error?{error}:{})},known=expectedCaseFailures['test-vector-structured-stage-cache.mjs'].find(r=>r.case===caseId);
 return error&&known?.expectedErrors?.length&&!known.expectedErrors.every(text=>error.includes(text))?[row,{case:caseId+' · 非登记拒绝',status:'failed',error}]:[row];
}
