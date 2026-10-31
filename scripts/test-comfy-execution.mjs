import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// 真实执行 Comfy 服务；只替换外部 HTTP 和图示名称，不连接服务、不读取用户配置。
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({
  entryPoints: ['src/core/services/comfy.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  logLevel: 'silent',
  plugins: [{
    name: '离线服务依赖',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/http$/ }, () => ({ path: 'http', namespace: '离线依赖' }));
      builder.onResolve({ filter: /modules\/comfy\/wfGraph$/ }, () => ({ path: 'wfGraph', namespace: '离线依赖' }));
      builder.onLoad({ filter: /.*/, namespace: '离线依赖' }, ({ path }) => ({
        contents: path === 'http' ? `
          export const trimBase = (url) => url.replace(/\\/+$/, '');
          export const xfetch = (...args) => globalThis.__comfyExecutionHarness.fetch(...args);
          export const readErrorBody = async (response) => (await response.text()).slice(0, 400);
        ` : `export const zhNode = (node) => node._meta?.title ?? node.class_type;`,
      }));
    },
  }],
});
const serviceModule = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(serviceModule, serviceModule.exports, require);
const { runComfyTemplate, buildImageEntries, COMFY_SLOT_NONE } = serviceModule.exports;

const savedGlobals = new Map(['fetch', 'WebSocket', 'FileReader', '__comfyExecutionHarness'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const fixtures = new Map();
const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=', 'base64');
const expectedImage = `data:image/png;base64,${imageBytes.toString('base64')}`;
const schema = {
  Qwen21UnifiedEncode: { input: { required: { mode: [['文生图','单图编辑','多图编辑'], {}] }, optional: Object.fromEntries(Array.from({length:10},(_,i)=>[`image_${i+1}`,['IMAGE',{}]])) } },
  LoadImage: {input:{required:{image:['STRING',{}]}}},
  Qwen21Canvas: { input: { required: { aspect_ratio: ['COMBO', { options: ['1:1', '2:3', '16:9'], display_name: '比例', default: '2:3' }] } } },
  Qwen21PEWorkbench: { input: { required: {
    task: ['COMBO', { options: ['文生图', '单图编辑'], display_name: '任务类型', default: '文生图' }],
    prompt: ['STRING', { multiline: true, display_name: '提示词', default: '' }],
    numeric_choice: ['COMBO', { options: [0, 0.5, 2] }],
    flag: ['COMBO', { options: [false, true] }],
  }, optional: { negative_prompt: ['STRING', { multiline: true }] } } },
  MockImageRenderer: { input: { required: { prompt: ['STRING', {}] } } },
  PrimitiveStringMultiline: { input: { required: { value: ['STRING', { multiline: true }] } } },
  SaveImage: { input: { required: { images: ['IMAGE', {}], filename_prefix: ['STRING', { default: 'ComfyUI' }] } } },
};
const diagnostics = ['实际画布 1696 × 2528', 'T2I 改写完成'];
const outputFile = (filename = '图像_00010_.png') => ({ filename, subfolder: 'Qwen21_统一工作台', type: 'output' });
const histories = (files = [outputFile()], extra = {}) => ({
  '8': { images: files },
  '9': { text: [diagnostics[0]] },
  '13': { strings: [diagnostics[1]] },
  ...extra,
});
let fixtureNumber = 0;

function makeFixture({ outputs = histories(), view, onObjectInfo, onHistory } = {}) {
  const host = `http://offline-comfy-${++fixtureNumber}.invalid`;
  const state = { host, promptId: `offline-prompt-${fixtureNumber}`, requests: [], submissions: [], outputs, view, onObjectInfo, onHistory, openedSockets: 0, closedSockets: 0 };
  fixtures.set(host, state);
  return state;
}

function parameter(nodeId, input, value, extra = {}) {
  return { key: `${nodeId}.${input}`, nodeId, input, value, kind: 'text', label: input, ...extra };
}

function template(params = [
  parameter('9', 'aspect_ratio', '2:3'),
  parameter('13', 'task', '文生图'),
  parameter('13', 'prompt', ''),
]) {
  return {
    id: '离线执行回归', name: 'ComfyUI 离线回归', createdAt: 1, outputNodeId: '8', params,
    workflow: {
      '9': { class_type: 'Qwen21Canvas', inputs: { aspect_ratio: '2:3' }, _meta: { title: '画幅设置' } },
      '13': { class_type: 'Qwen21PEWorkbench', inputs: { task: '文生图', prompt: '模板原提示词', numeric_choice: 2, flag: true, negative_prompt: '原负面词' } },
      '4': { class_type: 'MockImageRenderer', inputs: { prompt: ['13', 0] } },
      '8': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: '离线回归' } },
    },
  };
}

globalThis.fetch = async () => { throw Error('回归测试禁止真实联网'); };
globalThis.WebSocket = class {
  constructor(url) {
    this.state = fixtures.get(new URL(url.replace(/^ws/, 'http')).origin);
    assert.ok(this.state, 'WebSocket 必须来自离线测试地址');
    this.state.openedSockets++;
  }
  close() { this.state.closedSockets++; }
};
// Node 没有浏览器 FileReader；此适配使用真实 Blob 字节，保留 utils.toDataUrl 的校验。
globalThis.FileReader = class {
  readAsDataURL(blob) {
    void blob.arrayBuffer().then((bytes) => {
      this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`;
      this.onload?.();
    }, (error) => { this.error = error; this.onerror?.(error); });
  }
};
globalThis.__comfyExecutionHarness = {
  async fetch(input, init = {}) {
    init.signal?.throwIfAborted();
    const url = new URL(String(input));
    const state = fixtures.get(url.origin);
    assert.ok(state, `请求必须来自离线测试地址：${url.origin}`);
    state.requests.push({ path: url.pathname, filename: url.searchParams.get('filename'), method: init.method ?? 'GET' });
    if (url.pathname === '/object_info') {
      state.onObjectInfo?.();
      return Response.json(schema);
    }
    if (url.pathname === '/prompt') {
      assert.equal(init.method, 'POST');
      state.submissions.push(JSON.parse(init.body));
      return Response.json({ prompt_id: state.promptId });
    }
    if (url.pathname === '/upload/image') return Response.json({name:`上传_${state.requests.filter(r=>r.path==='/upload/image').length}.png`});
    if (url.pathname === `/history/${state.promptId}`) {
      state.onHistory?.();
      return Response.json({ [state.promptId]: { status: { status_str: 'success' }, outputs: state.outputs } });
    }
    if (url.pathname === '/view') {
      if (state.view) return state.view(url, init);
      return new Response(imageBytes, { headers: { 'content-type': 'image/png' } });
    }
    throw Error(`回归测试未允许的请求：${url.pathname}`);
  },
};

const passed = [];
async function test(name, run) {
  await run();
  passed.push(name);
}

try {
  for (const count of [1, 3, 10, 0]) await test(`Qwen 2.1 自动接入 ${count} 张图并同步编辑任务`, async () => {
    const state=makeFixture(), tpl=template();
    tpl.workflow['4']={class_type:'Qwen21UnifiedEncode',inputs:{mode:['13',1],prompt:['13',0]}};
    const before=JSON.stringify(tpl);
    assert.equal(buildImageEntries(tpl).length,10,'输入映射提供全部可选参考槽');
    await runComfyTemplate(state.host,tpl,{}, {upstreamImages:Array.from({length:count},(_,i)=>`${expectedImage}${' '.repeat(i)}`)});
    const wf=state.submissions[0].prompt, mode=count>1?'多图编辑':count?'单图编辑':'文生图';
    assert.equal(wf['13'].inputs.task,mode);
    assert.deepEqual(wf['4'].inputs.mode,['13',1]);
    for (const id of ['4','13']) {
      assert.equal(Object.keys(wf[id].inputs).filter(k=>/^image_\d+$/.test(k)).length,count);
      for(let i=1;i<=count;i++) {
        assert.deepEqual(wf[id].inputs[`image_${i}`],wf['4'].inputs[`image_${i}`]);
        assert.equal(wf[wf[id].inputs[`image_${i}`][0]].inputs.image,`上传_${i}.png`);
      }
    }
    assert.equal(Object.values(wf).filter(n=>n.class_type==='LoadImage').length,count);
    assert.equal(JSON.stringify(tpl),before,'源模板必须保持只读');
  });
  await test('Qwen 超过十张图明确拒绝，不能只悄悄使用前十张',async()=>{
    const state=makeFixture(),tpl=template();tpl.workflow['4']={class_type:'Qwen21UnifiedEncode',inputs:{mode:['13',1],prompt:['13',0]}};
    await assert.rejects(runComfyTemplate(state.host,tpl,{}, {upstreamImages:Array.from({length:11},(_,i)=>`${expectedImage}${' '.repeat(i)}`)}),/最多接入 10 张/);
    assert.equal(state.submissions.length,0);
  });
  await test('Qwen 明确映射复用上传、两个阶段图号一致，未填入口不加载',async()=>{
    const state=makeFixture(),tpl=template();tpl.workflow['4']={class_type:'Qwen21UnifiedEncode',inputs:{mode:['13',1],prompt:['13',0]}};
    const entries=buildImageEntries(tpl), a=expectedImage,b=expectedImage+' ';
    await runComfyTemplate(state.host,tpl,{}, {upstreamImages:[a,b],imageSlotMap:{[entries[0].key]:b,[entries[1].key]:a,[entries[2].key]:a,[entries[3].key]:COMFY_SLOT_NONE}});
    const wf=state.submissions[0].prompt;
    assert.equal(wf['13'].inputs.task,'多图编辑');
    assert.equal(wf[wf['4'].inputs.image_1[0]].inputs.image,'上传_1.png');
    assert.equal(wf[wf['4'].inputs.image_2[0]].inputs.image,'上传_2.png');
    assert.equal(wf[wf['4'].inputs.image_3[0]].inputs.image,'上传_2.png');
    assert.equal(wf['4'].inputs.image_4,undefined);
    assert.equal(state.requests.filter(r=>r.path==='/upload/image').length,2);
  });
  await test('Qwen 中间无图但后面显式映射不能被静默丢弃',async()=>{
    const state=makeFixture(),tpl=template();tpl.workflow['4']={class_type:'Qwen21UnifiedEncode',inputs:{mode:['13',1],prompt:['13',0]}};
    const entries=buildImageEntries(tpl);
    await assert.rejects(runComfyTemplate(state.host,tpl,{}, {upstreamImages:[expectedImage],imageSlotMap:{[entries[0].key]:COMFY_SLOT_NONE,[entries[2].key]:expectedImage}}),/连续映射/);
    assert.equal(state.submissions.length,0);
  });
  await test('新版 COMBO 不吞提示词，成功返回稳定图片', async () => {
    const state = makeFixture();
    const tpl = template();
    const snapshot = structuredClone(tpl);
    const delivered = [];
    const result = await runComfyTemplate(state.host, tpl, {}, {
      upstreamTexts: ['主标题：山河同月', '画面：中秋竖版海报'],
      onImageOutput: async (output) => { delivered.push(output); },
    });
    const submitted = state.submissions[0].prompt;
    assert.equal(submitted['9'].inputs.aspect_ratio, '2:3', '比例下拉不能被上游文案覆盖');
    assert.equal(submitted['13'].inputs.task, '文生图', '任务下拉不能被上游文案覆盖');
    assert.equal(submitted['13'].inputs.prompt, '主标题：山河同月\n画面：中秋竖版海报');
    assert.equal(submitted['13'].inputs.negative_prompt, '原负面词');
    assert.deepEqual(result.images, [expectedImage]);
    assert.deepEqual(result.texts, diagnostics);
    assert.deepEqual(delivered.map((output) => ({ nodeId: output.nodeId, batchIndex: output.batchIndex, src: output.src })), [{ nodeId: '8', batchIndex: 0, src: expectedImage }]);
    assert.equal(delivered[0].promptId, state.promptId);
    assert.deepEqual(tpl, snapshot, '执行不能改写源模板');
    assert.equal(state.closedSockets, state.openedSockets);
  });

  await test('只暴露枚举时，上游仍填真正的 prompt', async () => {
    const state = makeFixture();
    const tpl = template([parameter('9', 'aspect_ratio', '2:3'), parameter('13', 'task', '文生图')]);
    await runComfyTemplate(state.host, tpl, {}, { upstreamTexts: ['需要填写实际提示词入口'] });
    assert.equal(state.submissions[0].prompt['13'].inputs.prompt, '需要填写实际提示词入口');
    assert.equal(state.submissions[0].prompt['9'].inputs.aspect_ratio, '2:3');
    assert.equal(state.submissions[0].prompt['13'].inputs.task, '文生图');
  });

  await test('枚举数字 0 与布尔 false 提交原值，手填提示词优先', async () => {
    const state = makeFixture();
    const tpl = template([
      parameter('13', 'numeric_choice', 2, { options: [0, 0.5, 2], widget: 'combo' }),
      parameter('13', 'flag', true, { options: [false, true], widget: 'combo' }),
      parameter('13', 'prompt', ''),
    ]);
    await runComfyTemplate(state.host, tpl, { '13.numeric_choice': 0, '13.flag': false, '13.prompt': '手填提示词' }, { upstreamTexts: ['上游备用文案'] });
    const inputs = state.submissions[0].prompt['13'].inputs;
    assert.equal(inputs.numeric_choice, 0);
    assert.equal(typeof inputs.numeric_choice, 'number');
    assert.equal(inputs.flag, false);
    assert.equal(typeof inputs.flag, 'boolean');
    assert.equal(inputs.prompt, '手填提示词');
  });

  await test('旧稿字符串枚举按唯一选项恢复数字与布尔原值', async () => {
    const state = makeFixture();
    const tpl = template([
      parameter('13', 'numeric_choice', 2),
      parameter('13', 'flag', true),
      parameter('13', 'prompt', ''),
    ]);
    await runComfyTemplate(state.host, tpl, { '13.numeric_choice': '0', '13.flag': 'false', '13.prompt': '旧稿枚举回归' });
    const inputs = state.submissions[0].prompt['13'].inputs;
    assert.equal(inputs.numeric_choice, 0);
    assert.equal(inputs.flag, false);
  });

  await test('H3 多行 PrimitiveString.value 提示词仍可接收上游', async () => {
    const state = makeFixture();
    const tpl = template([parameter('13', 'value', '')]);
    tpl.workflow['13'] = { class_type: 'PrimitiveStringMultiline', inputs: { value: '原提示词' }, _meta: { title: 'H3 提示词' } };
    await runComfyTemplate(state.host, tpl, {}, { upstreamTexts: ['H3 片段提示词'] });
    assert.equal(state.submissions[0].prompt['13'].inputs.value, 'H3 片段提示词');
  });

  await test('图片回传失败抛错，保留生成引用与诊断，禁止静默直链', async () => {
    const state = makeFixture({ view: async () => { throw Error('模拟连接拒绝'); } });
    const generated = [];
    const delivered = [];
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {
      strictImageDownload: false,
      onGeneratedImages: (urls, texts) => { generated.push({ urls: [...urls], texts: [...texts] }); },
      onImageOutput: async (output) => { delivered.push(output); },
    }), /图片已生成.*回传失败.*模拟连接拒绝/);
    assert.equal(generated.length, 1);
    assert.deepEqual(generated[0].texts, diagnostics);
    assert.equal(generated[0].urls.length, 1);
    const url = new URL(generated[0].urls[0]);
    assert.equal(url.searchParams.get('filename'), '图像_00010_.png');
    assert.equal(url.searchParams.get('subfolder'), 'Qwen21_统一工作台');
    assert.equal(url.searchParams.get('type'), 'output');
    assert.deepEqual(delivered, []);
    assert.equal(state.submissions.length, 1, '回传失败不得自动重新生成');
    assert.equal(state.closedSockets, state.openedSockets);
  });

  await test('HTTP 错误页不能当作成功图片', async () => {
    const state = makeFixture({ view: async () => new Response('<html>not found</html>', { status: 404, headers: { 'content-type': 'text/html' } }) });
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {}), /图片已生成.*回传失败.*404/);
  });

  await test('图片下载途中取消，不写回图片或继续下载视频', async () => {
    const controller = new AbortController();
    const state = makeFixture({
      outputs: histories([outputFile()], { '20': { videos: [{ filename: '后续视频.mp4', type: 'output' }] } }),
      view: async () => {
        controller.abort(new DOMException('模拟取消', 'AbortError'));
        return new Response(imageBytes, { headers: { 'content-type': 'image/png' } });
      },
    });
    const delivered = [];
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {
      signal: controller.signal,
      onImageOutput: async (output) => { delivered.push(output); },
    }), (error) => error.name === 'AbortError');
    assert.deepEqual(delivered, []);
    assert.deepEqual(state.requests.filter((request) => request.path === '/view').map((request) => request.filename), ['图像_00010_.png']);
    assert.equal(state.closedSockets, state.openedSockets);
  });

  await test('首图交付后取消，不写回后续图或视频', async () => {
    const controller = new AbortController();
    const state = makeFixture({ outputs: histories([outputFile('首图.png'), outputFile('后续图.png')], { '20': { videos: [{ filename: '后续视频.mp4', type: 'output' }] } }) });
    const delivered = [];
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {
      signal: controller.signal,
      onImageOutput: async (output) => {
        delivered.push(output);
        controller.abort(new DOMException('模拟取消', 'AbortError'));
      },
    }), (error) => error.name === 'AbortError');
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].src, expectedImage);
    assert.deepEqual(state.requests.filter((request) => request.path === '/view').map((request) => request.filename), ['首图.png']);
    assert.equal(state.closedSockets, state.openedSockets);
  });

  await test('仅一张图交付后取消，也不得继续写回视频', async () => {
    const controller = new AbortController();
    const state = makeFixture({ outputs: histories([outputFile('唯一图片.png')], { '20': { videos: [{ filename: '后续视频.mp4', type: 'output' }] } }) });
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {
      signal: controller.signal,
      onImageOutput: async () => { controller.abort(new DOMException('模拟取消', 'AbortError')); },
    }), (error) => error.name === 'AbortError');
    assert.deepEqual(state.requests.filter((request) => request.path === '/view').map((request) => request.filename), ['唯一图片.png']);
    assert.equal(state.closedSockets, state.openedSockets);
  });

  await test('执行前已取消，不提交新任务', async () => {
    const controller = new AbortController();
    controller.abort(new DOMException('模拟准备前取消', 'AbortError'));
    const state = makeFixture();
    await assert.rejects(runComfyTemplate(state.host, template(), {}, { signal: controller.signal }), (error) => error.name === 'AbortError');
    assert.equal(state.submissions.length, 0);
    assert.equal(state.openedSockets, 0);
  });

  await test('读取控件信息期间取消，不提交新任务', async () => {
    const controller = new AbortController();
    const state = makeFixture({ onObjectInfo: () => { controller.abort(new DOMException('模拟准备中取消', 'AbortError')); } });
    await assert.rejects(runComfyTemplate(state.host, template(), {}, { signal: controller.signal }), (error) => error.name === 'AbortError');
    assert.equal(state.submissions.length, 0);
    assert.equal(state.openedSockets, 0);
  });

  await test('历史响应迟到时已取消，不写回生成引用或下载图片', async () => {
    const controller = new AbortController();
    const state = makeFixture({ onHistory: () => { controller.abort(new DOMException('模拟历史响应期间取消', 'AbortError')); } });
    const generated = [];
    const delivered = [];
    await assert.rejects(runComfyTemplate(state.host, template(), {}, {
      signal: controller.signal,
      onGeneratedImages: (urls, texts) => { generated.push({ urls, texts }); },
      onImageOutput: async (output) => { delivered.push(output); },
    }), (error) => error.name === 'AbortError');
    assert.deepEqual(generated, []);
    assert.deepEqual(delivered, []);
    assert.equal(state.requests.filter((request) => request.path === '/view').length, 0);
    assert.equal(state.closedSockets, state.openedSockets);
  });

  console.log(`通过：${passed.length} 组 ComfyUI 服务执行回归（离线 HTTP 桩、真实提示词注入与回传、零网络与零用户数据写入）。`);
  for (const name of passed) console.log(`  ✓ ${name}`);
} finally {
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
