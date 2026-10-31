// 读取已完成的真实 MING 与 CPU OCR 结果，不提交新模型任务。
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {foreignPosterTextIssues} from '../../src/core/poster/isolation.ts';
const require=createRequire(import.meta.url),{loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const root='.codex/poster-repair-20260926',dir=join(root,'isolation-02');
const job=JSON.parse(await readFile(join(root,'02/job.json'),'utf8'));
const layer={id:'bottle',name:'香水瓶',role:'subject',box:[0,0,1,1]};
const {texts}=JSON.parse(await readFile(join(dir,'bottle-ocr/result.json'),'utf8'));
const image=await loadImage(join(dir,'ming-1.png')),issues=foreignPosterTextIssues(job,layer,texts,image);
assert.ok(issues.some(i=>i.message.includes('晨雾香氛')),'真实瓶子层中的标题必须被拦截');
assert.ok(issues.some(i=>i.message.includes('299')),'真实瓶子层中的价格必须被拦截');
await writeFile('docs/qa/poster-rebuild/isolation-20260926/bottle-text-check.json',JSON.stringify({case:'02',width:image.width,height:image.height,recognized:texts,issues,blocked:true,note:'真实拆层候选不合格；生产检查函数成功识别标题与价格串入产品层，不代表模型拆分通过'},null,2));
console.log('通过：真实 CPU OCR + 生产检查函数拦截香水瓶层的海报标题与价格串层');
