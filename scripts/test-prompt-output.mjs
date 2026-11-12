// 提示词输出与尺寸核验的离线回归，不调用真实模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = await mkdtemp(join(tmpdir(), 'momo-prompt-output-'));
try {
  const result = await build({ stdin: { contents: 'export * from "./src/core/promptOutput"; export { imageSizeNotice } from "./src/core/imageInfo";', resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false });
  const file = join(dir, 'output.cjs');
  await writeFile(file, result.outputFiles[0].contents);
  const { cleanPromptOutput, imageSizeNotice } = require(file);
  for (const input of [
    '<think>先分析构图</think>一只白猫',
    '<THINKING mode="deep">推理</THINKING>一只白猫',
    '<思考>先推理</思考><分析>构图</分析>一只白猫',
    '```think\n先分析构图\n```\n一只白猫',
    '<think>外层<analysis>内层</analysis>更多推理</think>一只白猫',
    '省略了起始标签的思考</think>一只白猫',
    '<think>分析</think>```text\n一只白猫\n```',
    '分析：应该补充光影\n<final_prompt>一只白猫</final_prompt>',
    '## 思考过程\n先分析\n## 最终提示词\n一只白猫',
    '<|channel|>analysis<|message|>分析<|channel|>final<|message|>一只白猫<|im_end|>',
  ]) assert.equal(cleanPromptOutput(input), '一只白猫', input);
  for (const input of ['<think>未闭合思考', '<think', '<analysis>只有推理</analysis>', '## 思考过程\n先分析', '']) {
    assert.throws(() => cleanPromptOutput(input), /未返回可用正文/);
  }
  assert.equal(cleanPromptOutput('画面里写着 think，人物正在思考。'), '画面里写着 think，人物正在思考。');
  assert.equal(imageSizeNotice('2160x3840', { w: 2160, h: 3840 }), undefined);
  assert.match(imageSizeNotice('2160x3840', { w: 941, h: 1672 }), /请求 2160×3840.*实际 941×1672/);
  assert.equal(imageSizeNotice('auto', { w: 941, h: 1672 }), undefined);
  assert.equal(imageSizeNotice(undefined, { w: 941, h: 1672 }), undefined);
  assert.equal(imageSizeNotice('2160x3840', null), undefined);
  assert.match(imageSizeNotice(undefined, { w: 1024, h: 1024 }, '4K'), /4K.*1024×1024.*低于/);
  assert.equal(imageSizeNotice(undefined, { w: 4096, h: 2304 }, '4K'), undefined);
  console.log('通过：思考标签、嵌套、缺失标签、正文围栏、最终正文边界、空输出与实际尺寸核验');
  const qa = { response: '', request: null };
  globalThis.__promptQa = qa;
  const mocks = {
    './http': 'export const trimBase=s=>s; export const readErrorBody=r=>r.text(); export async function xfetch(url,init){globalThis.__promptQa.request=JSON.parse(init.body);return new Response(globalThis.__promptQa.response)}',
    // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
    '../imageUpload': "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
    '../utils': 'export const shrinkForVision=async s=>s;',
    '../modelMeta': 'export const builtinSearchTools=()=>undefined; export const anthropicWebSearchTools=()=>undefined;',
    './localLlm': 'export const isLocalGgufCard=c=>c.id==="local-gguf"; export const ensureRunningFromCard=async()=>"http://local";',
    './ollama': 'export const streamOllamaChat=async()=>({text:"",reasoning:""});export const ollamaCompletionDiagnostic=()=>undefined;',
    '../codexBridge': 'export const codexText=async()=>({text:"<think>内部推理</think><final_prompt>一只白猫</final_prompt>"});',
  };
  const service = await build({ entryPoints: [resolve('src/core/services/llm.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, plugins: [{ name: '隔离网络', setup(b) {
    b.onResolve({filter:/.*/}, a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);
    b.onLoad({filter:/.*/,namespace:'mock'}, a=>({contents:mocks[a.path],loader:'js'}));
  } }] });
  const serviceFile = join(dir, 'service.cjs');
  await writeFile(serviceFile, service.outputFiles[0].contents);
  const { chatPromptResult } = require(serviceFile);
  const sse = parts => parts.map(content=>'data: '+JSON.stringify({choices:[{delta:{content,reasoning_content:'思考通道'}}]})+'\n\n').join('')+'data: [DONE]\n\n';
  qa.response = sse(['<thi', 'nk>秘密推理</think>', '<final_prompt>一只白猫</final_prompt>']);
  const card = { protocol:'openai', model:'test', baseUrl:'http://local' };
  assert.equal(await chatPromptResult(card, [{role:'user',text:'猫'}], '优化提示词'), '一只白猫');
  let diagnostic;
  await chatPromptResult(card, [{role:'user',text:'猫'}], '优化提示词', undefined, d => diagnostic = d);
  assert.equal(diagnostic.reasoningChars, 12);
  assert.equal(diagnostic.removedThinking, true);
  assert.equal(diagnostic.outputChars, 4);
  assert.ok(!JSON.stringify(diagnostic).includes('秘密推理'));
  assert.match(qa.request.messages[0].content, /不.*思考|不要输出思考/);
  qa.response = sse(['<think>只分析，没有正文']);
  await assert.rejects(()=>chatPromptResult(card, [{role:'user',text:'猫'}], '优化'), /未返回可用正文/);
  qa.response = sse(['<final_prompt>一只白猫</final_prompt>']);
  await chatPromptResult({...card,id:'local-gguf'}, [{role:'user',text:'猫'}], '优化');
  assert.equal(qa.request.chat_template_kwargs.enable_thinking, false);
  assert.equal(await chatPromptResult({protocol:'codex'}, [{role:'user',text:'猫'}], '优化'), '一只白猫');
  console.log('通过：实际对话适配器分块 think、独立推理通道、本地关闭思考、Codex 与空正文保护');
} finally {
  delete globalThis.__promptQa;
  await unlink(join(dir, 'output.cjs')).catch(()=>{});
  await unlink(join(dir, 'service.cjs')).catch(()=>{});
  await rmdir(dir);
}
