/** 四张真实总稿及全部变体，浏览器解码与标注。 */
import {p8Fixtures,verifyFixture} from './parts-detect-p8-fixtures.mjs';
const results=await p8Fixtures(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p8/detect');
let passed=0;
for(const r of results){
 console.log(`${r.fixture}/${r.name}：${r.width}×${r.height}，${r.parts.length}件；${JSON.stringify(r.diagnostics)}；分组${JSON.stringify(r.mapping)}；碎片${JSON.stringify(r.fragments)}`);
 try{verifyFixture(r);passed++;console.log(`通过：${r.fixture}/${r.name} 完整分组、无碎片及面积约束`);}catch(error){console.error(error.message);process.exitCode=1;}
}
console.log(`真实总稿 ${passed}/${results.length} 项通过`);
