/** 从实际命令日志和工作文件生成 P7 验收说明，不改写历史证据。 */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve,join,dirname} from 'node:path';
const root=resolve('docs/qa/parts-workflow-20261104/p7'),json=async p=>JSON.parse(await readFile(join(root,p),'utf8'));
const before=await json('before/commands.json'),first=await json('after/commands.json'),fix=await json('after-fix/commands.json');
assert.equal(before.length,9);assert.equal(first.length,11);assert.equal(fix.length,3);
const final=first.map(row=>fix.find(r=>r.command===row.command)??row);assert.ok(final.every(r=>r.code===0),'最终验收仍有失败');
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({entryPoints:['src/core/modelMeta.ts'],bundle:true,write:false,platform:'node',format:'cjs'}),mod={exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const examples=[[3000,2160],[5000,3000],[287,193],[3008,2160],[4000,1000]].map(([w,h])=>{try{return {input:[w,h],...mod.exports.normalizeGptImageSize(w,h)};}catch(e){return {input:[w,h],error:e.message};}});
const sourceFiles=['src/core/modelMeta.ts','src/core/services/imageGen.ts','src/core/quickElements.ts','src/core/planarSheet.ts','src/modules/canvas/parts/PlanarStep.tsx','src/modules/canvas/quickElements.css','AGENTS.md'];
const scripts=['scripts/test-image-size.mjs','scripts/test-image-request-compat.mjs','scripts/test-codex-generation-confirm.mjs','scripts/test-quick-elements-runtime.mjs','scripts/test-planar-step-runtime.mjs','scripts/qa/planar-ui.mjs','scripts/qa/run-parts-p7.mjs','scripts/qa/report-parts-p7.mjs'];
const review=join(root,'review');await mkdir(review,{recursive:true});const hashes=[];
for(const file of sourceFiles){
 const beforePath=join(root,'before/source',file),afterPath=resolve(file),[b,a]=await Promise.all([readFile(beforePath),readFile(afterPath)]);
 if(file==='AGENTS.md')assert.equal(a.toString().split('\n').slice(1).join('\n'),b.toString(),'AGENTS 只能添加顶部一行');
 const diff=spawnSync('git',['diff','--no-index','--',beforePath,afterPath],{encoding:'utf8',windowsHide:true});assert.equal(diff.status,1);
 await writeFile(join(review,file.replaceAll('/','_')+'.diff'),diff.stdout);
 hashes.push({file,beforeSha256:createHash('sha256').update(b).digest('hex'),afterSha256:createHash('sha256').update(a).digest('hex')});
 const dest=join(review,'source',file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);
}
for(const file of ['src/core/imageAutoSize.ts','src/modules/canvas/QuickElementsPanel.tsx'])assert.deepEqual(await readFile(file),await readFile(join(root,'before/source',file)),`${file} 应保持原有内容`);
const confirms=spawnSync('rg',['-n','window\\.confirm\\s*\\(','src'],{encoding:'utf8',windowsHide:true});assert.equal(confirms.status,0);
const confirmLines=confirms.stdout.trim().split(/\r?\n/);assert.equal(confirmLines.length,13);await writeFile(join(root,'window-confirm.txt'),confirms.stdout);
const ui=await json('after-fix/test-planar-step-runtime/results.json');assert.equal(ui.passed,13);assert.equal(ui.shots.length,18);assert.deepEqual(ui.errors,[]);
const rel=p=>p.replaceAll('\\','/').slice(root.replaceAll('\\','/').length+1);
const table=[];
for(const row of final){
 const b=before.find(b=>b.command===row.command);let baseline;
 if(b){let count=b.passed;if(count===null){const log=await readFile(b.log,'utf8');count=(log.match(/^PASS /gm)??[]).length||null;}if(row.command.includes('test-image-size')&&b.code!==0)count=0;baseline=`${b.code} / ${count??'—'}`;}
 else if(row.command.includes('request-compat'))baseline='1 / 16（新增3项失败）';else baseline='1 / 0（新增入口缺失）';
 table.push(`| \`${row.command}\` | ${baseline} | ${row.code} / ${row.passed??'—'} | [日志](${rel(row.log)}) |`);
}
const result={before,firstAfter:first,final,examples,hashes,unchanged:['src/core/imageAutoSize.ts','src/modules/canvas/QuickElementsPanel.tsx'],uiChecks:ui.passed,screenshots:ui.shots.length,windowConfirmCalls:confirmLines.length};
await writeFile(join(root,'results.json'),JSON.stringify(result,null,2));
const exampleRows=examples.map(e=>`| ${e.input.join('×')} | ${e.error?'拒绝：'+e.error:`${e.w}×${e.h}`} |`).join('\n');
const doc=`# P7 生图尺寸与平面总稿验收（2026-11-04）

P7 已完成。最终 11 条验收命令退出码均为 0；类型检查与前端构建通过。隔离浏览器/协议桩验证，不发真实模型请求，不改 Rust，不打开、强杀或重启 MOMO；没有提交或推送。

## 改动范围与审查

${sourceFiles.map(f=>`- [${f}](../../../../${f})`).join('\n')}

测试与证据工具：${scripts.map(f=>'\`'+f+'\`').join('、')}。仅原有拆件运行时中的两处重绘/蒙版断言由 60 改为明确的 256，并增加实际发送规格断言；原像素裁切 60×60、边缘 3×2、降档 32 像素断言均保留。原生成面板下拉测试明确定位 model-picker，继续验证所有控件 30px 高度和层级。

[逐文件差异](review/) 与 [最终文件哈希/命令记录](results.json) 以本轮改动前快照为基准，保留他人未提交修改。imageAutoSize.ts 和 QuickElementsPanel.tsx 与本轮快照逐字节相同。AGENTS.md 仅顶部增加一行。

## 合法化与结果核验

新增 normalizeGptImageSize：正数宽高；先拒绝比例超出 1:3–3:1，再按原比例缩放至短边≥256、长边≤3840、面积≤8,294,400。各边就近取 16 的倍数，面积超限时沿用 gptSize 的长边每次减 16；边界比例取整越界也会修正。合法输入不动，重复合法化无变化。

| 输入 | 实际尺寸/结果 |
|---|---|
${exampleRows}

genOpenAI 只对 GPT 家族显式 WxH 统一合法化，multipart 与 JSON 同路；onRequestSpec 在修正之后报告。其他家族（包括 FLUX）请求尺寸不变。quickElements 使用 sent.requestedSize 核验并落存，原尺寸请求只做后备；287×193 回包在实际请求384×256时判未达标，5000×3000 缩到合法规格后正常达标，均不插值或补跑。

OpenAI JSON 错误提取 message、param、code，再经 compactError 限长。例：图生图请求失败（400 尺寸无效）：[param=size · code=invalid_value] Invalid size '3000x2160'. Width and height must both be divisible by 16.

## 模型预设、等比锁与记忆

- GPT：modelMeta.gptSize，同 GenConfigPanel 的换算；8个比例×2K/4K，首项跟随原效果图比例。
- Banana：modelMeta.BANANA_ASPECTS / BANANA_SIZES，同 GenConfigPanel。原生 Gemini 按 aspectRatio/imageSize 发送，报价显示比例及档位，不承诺某一精确像素；OpenAI 兼容通道使用同一 gptSize 换算并显示实际发送像素。原生档位按长边、兼容通道按面积从已存宽高恢复，避免 2736×1536 的 2K 横图重开变成4K。
- Seedream、FLUX、Qwen、Kolors、generic：直接调用 modelMeta.familyPresets；分别复用 SEEDREAM_PRESETS、FLUX_PRESETS、QWEN_PRESETS、GENERIC_PRESETS，没有复制尺寸表。

PopSelect 选项均带图标，数值沿用 NumberInput。等比锁有 aria-pressed，开启时固定当前比例，改任一边同步另一边；关闭后独立编辑。GPT 失焦就地对齐，显示小字；非法比例显示中文并禁用生成。重开读取最新总稿 width/height。

## 面板确认与预算

quotePlanarSheet 校验参数、解析有效模型、计算实际请求规格与费用，并调用 budgetGate；没有生成提交、任务占位或系统对话框。付费路由显示 .qe-confirm 同骨架、同令牌的面板条：将生成1张平面总稿 · 模型 · 尺寸 · 预估费用，按钮为确认生成/取消。Codex 自动将当前报价交给生成入口，跳过付费确认。

generatePlanarSheet 只接受本会话产生、与原图/画布/提示词/模型（含服务地址及凭据）/原始宽高/档位/费用完全一致的报价；执行前再次检查预算，报价消费后不能重用，复制或伪造也无效。UI 输入或模型配置变化在绘制前清除旧报价。原取消、槽位、迟到保护与资产收录保留；任务名及预算标签统一为“生成平面总稿”。

## 命令前后对照

数值为退出码 / 通过项数。— 为类型检查或构建无断言计数；尺寸脚本改动前尚不存在，退出1/0项。原确认测试仅报告1组PASS（覆盖4种路由/宿主组合），本轮明确报告9项。额外两条新增测试的“前”取红阶段；请求兼容原有16项通过、新增3项失败，UI 新入口缺失0项。

| 命令 | 改动前/红阶段 | 最终 | 证据 |
|---|---:|---:|---|
${table.join('\n')}

完整历史：[before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)、[after-fix/commands.json](after-fix/commands.json)。首轮 after 中仅新补的 Banana 重开档位回归失败（8项通过）；[失败证据](tier-memory-red-2.log) 显示 2736×1536 被误估4K。已修生产代码，保留全部历史；随后只重跑受影响的真实组件、类型与构建，其余已通过命令复用同一未变路径的结果。

## 三主题截图

①宽高区、GPT预设展开、确认条，各含 light/dark/black × 1280/1440，共18张，均在 [最终截图目录](after-fix/test-planar-step-runtime/)；[运行时结果](after-fix/test-planar-step-runtime/results.json) 包含13项断言、零浏览器异常，plugin-dialog.ask 和 window.confirm 调用均为0。

- [宽高区（浅色1280）](after-fix/test-planar-step-runtime/size-light-1280.png)
- [预设展开（黑色1440）](after-fix/test-planar-step-runtime/presets-black-1440.png)
- [确认条（深色1280）](after-fix/test-planar-step-runtime/confirm-dark-1280.png)

## 其余 window.confirm 清单

只读检索：\`rg -n 'window\\.confirm\\s*\\(' src\`。以下13处未修改，注释和样式中的提及不计调用；原始清单：[window-confirm.txt](window-confirm.txt)。

\`\`\`text
${confirmLines.join('\n')}
\`\`\`

## 复现与边界

PowerShell 显式使用 G:/Project/momo智能画布/docs/qa/parts-workflow-20261104/p7/tmp 作为 TEMP/TMP/TMPDIR；既有 planar-ui 脚本内部沿用 G 盘 work/build-cache/tmp。MOMO_QA_NODE_MODULES 使用现有 C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules 只读依赖，不安装依赖；生成的临时文件、日志、构建产物都在 G 盘。隔离 Vite 监听 ::1:1497，仅测试页面，测试浏览器拦截外部请求。

\`node scripts/qa/run-parts-p7.mjs <新的证据目录名>\` 运行完整验收；\`MOMO_QA_P7_ONLY\` 可按脚本尾名、tsc、npm 限定受影响检查。证据目录使用新名字以保留历史。构建保留既有大 chunk 警告，退出码0；没有新增收费生成或原生桌面 GUI 验收。
`;
await writeFile(join(root,'README.md'),doc);console.log(JSON.stringify({finalCommands:final.length,allPassed:true,checks:final.reduce((n,r)=>n+(r.passed??0),0),uiChecks:ui.passed,screenshots:ui.shots.length,changedSourceFiles:sourceFiles,changedScripts:scripts,examples},null,2));
