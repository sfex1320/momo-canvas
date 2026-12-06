import type { AgentQualityCheck } from '../../types';
import { ENHANCE_ENGINES, assertEnhanceEngineActive } from '../../types';
import type { DerivedCapability } from './types';
import { AGENT_ENHANCE_ENGINES, legacyDerivedFieldSchema, agentDerivedTargetLong, resolveAgentEnhanceTarget, assertAgentSeedvrAvailable, fields, num } from './legacy';
export const enhanceLocalCapability: DerivedCapability = {
  evidenceEngine: data => String(data.engine ?? 'local'),
  schemaVariants() { return ['target','factor'].map(field => ({ required: [field], properties: Object.fromEntries(this.fields.filter(key => key !== (field === 'target' ? 'factor' : 'target')).map(key => [key, this.fieldSchema(key)!])) })); },
  requirements: data => data.engine === 'seedvr' ? ['seedvr'] : data.engine === 'vosr' ? ['vosr'] : [], editActions: { '高清': true, '本地放大': true, '模型重绘': true, 'VOSR 超分': true },
  kind: 'enhanceLocal', fields: ['target', 'factor', 'engine', 'contentMode', 'preset', 'vectorColorCount', 'modelId', 'imageModelId', 'modelFocus', 'skinTexture', 'skinTextureStrength'], defaults: { engine: 'local', contentMode: 'auto' },
  fieldSchema: field => field === 'skinTexture' ? { type: 'string', enum: ['off', 'light', 'medium'] } : field === 'skinTextureStrength' ? { type: 'number', minimum: 0, maximum: 1 } : field === 'factor' ? { ...legacyDerivedFieldSchema('enhanceLocal', field), exclusiveMinimum: 1 } : legacyDerivedFieldSchema('enhanceLocal', field),
  validate(data, mode = 'current') {
    fields(data, this.fields);
    if (mode === 'current') assertEnhanceEngineActive(data.engine);
    if (data.engine !== 'vosr' && (data.skinTexture !== undefined || data.skinTextureStrength !== undefined)) throw Error('皮肤质感参数仅适用于 VOSR 方式');
    if (mode === 'current' && data.factor !== undefined && !(typeof data.factor === 'number' && Number.isFinite(data.factor) && data.factor > 1)) throw Error('放大倍率必须大于 1；要放到 4K 请用 target:"4k"');
    if (data.engine !== 'model' && ['modelId', 'imageModelId', 'modelFocus'].some(key => data[key] !== undefined)) throw Error('绘画模型和增强侧重仅适用于模型重绘方式');
    if (data.modelId !== undefined && data.imageModelId !== undefined && data.modelId !== data.imageModelId) throw Error('绘画模型选择不一致，请重新选择模型；未自动换用其他模型');
    for (const [field, value] of Object.entries(data)) {
      if (field === 'engine' && mode === 'historical' && ENHANCE_ENGINES.some(engine => engine.value === value)) continue;
      if ((field === 'skinTexture' || field === 'skinTextureStrength') && value === undefined) continue;
      if (field === 'target') { agentDerivedTargetLong(value); continue; }
      const schema = this.fieldSchema(field)!;
      if ('enum' in schema ? !(schema.enum as unknown[]).includes(value) : schema.type === 'string' ? typeof value !== 'string' || !value.trim() || value.length > Number(schema.maxLength) : schema.type === 'boolean' ? typeof value !== 'boolean' : !num(value, Number(schema.minimum), Number(schema.maximum), schema.type === 'integer')) throw Error(`${field} 放大参数无效，请使用节点现有方式和参数范围`);
    }
    if (data.factor !== undefined ? data.target !== undefined : data.target === undefined) throw Error('放大任务须指定目标尺寸 target 或倍率 factor，二者只能选一个');
  },
  validateSource: (data, source) => {
    const target = resolveAgentEnhanceTarget(data, source), sourceLongEdge = Math.max(source.w, source.h);
    if (target.longEdge <= sourceLongEdge) throw Error(`放大目标长边必须大于原图长边（原图${sourceLongEdge}，目标${target.longEdge}）；请增大 target 或 factor`);
  },
  source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'relight', 'multiAngle'], needsDimensions: true },
  costClass: 'free-local', costClassFor: data => data.engine === 'model' ? 'paid' : 'free-local',
  plannerContext: { example: { kind: 'enhanceLocal', inputs: ['原图节点ID'], data: { engine: 'local', target: '4k' } }, sizing: 'target/factor二选一：4k/8k/16k长边3840/7680/15360；精确长边用target:{longEdge:4096}。factor>1按真实源像素计算；仅本地用engine:local，不能裁剪代替。', engines: Object.fromEntries(AGENT_ENHANCE_ENGINES.map(engine => [engine.value, { costClass: engine.value === 'model' ? 'paid' : 'free-local', ...(engine.value === 'vosr' ? { purpose: engine.desc } : engine.value === 'model' ? { purpose: '使用所选绘画模型重绘细节；超出模型上限时在桌面版接续本地放大，绘画模型只请求一次' } : {}) }])) },
  assertAvailable(data, resources) {
    assertEnhanceEngineActive(data.engine);
    if (data.engine === 'seedvr') assertAgentSeedvrAvailable(resources.seedvr);
    if (data.engine === 'vosr' && !resources.vosr?.available) throw Error(`VOSR 2.0 暂不可规划/执行：${resources.vosr?.reason ?? '尚未核实本机 ComfyUI、VOSR 插件权重、队列空闲和可用显存'}`);
  },
  prepare: async context => { await context.prepareEnhance?.(); }, execute: context => context.original(context.id),
  outputChecks(data, actual) {
    const checks: AgentQualityCheck[] = [];
    const add = (rule: string, passed: boolean, evidence: string, severity?: 'warning') => checks.push({ rule, passed, evidence, ...(severity ? { severity } : {}) });
    add('derived-output', data.status === 'done' && typeof data.result === 'string' && !!data.result, '读取本轮原节点输出与实际文件');
    let target: ReturnType<typeof resolveAgentEnhanceTarget> | undefined;
    try { target = resolveAgentEnhanceTarget(data, { w: actual.sourceWidth!, h: actual.sourceHeight! }); } catch { /* 缺实际源尺寸不能推断通过。 */ }
    add('derived-dimensions', !!target && actual.width === target.width && actual.height === target.height && data.resultW === actual.width && data.resultH === actual.height, `目标 ${target ? `${target.width}×${target.height}` : '未核实'} / 实际 ${actual.width ?? '?'}×${actual.height ?? '?'}`);
    const sourceVerified = num(actual.sourceWidth, 1, 1e6) && num(actual.sourceHeight, 1, 1e6), outputVerified = num(actual.width, 1, 32768) && num(actual.height, 1, 32768);
    const enlarged = sourceVerified && outputVerified && Math.max(actual.width!, actual.height!) > Math.max(actual.sourceWidth!, actual.sourceHeight!);
    const sameDimensions = sourceVerified && outputVerified && actual.width === actual.sourceWidth && actual.height === actual.sourceHeight;
    add('derived-upscale', enlarged, !sourceVerified || !outputVerified ? '未核实原图或输出尺寸，无法确认已放大' : sameDimensions ? '未放大：输出与原图同尺寸' : enlarged ? `已放大：原图${actual.sourceWidth}×${actual.sourceHeight} → 输出${actual.width}×${actual.height}` : '未放大：输出长边未超过原图');
    const engine = data.engine ?? 'local';
    const modelRoute = data.resultEngine === 'model' && typeof data.modelLocalUsed === 'boolean';
    if (engine === 'vosr') add('derived-vosr-route', data.resultEngine === 'vosr', data.resultEngine === 'vosr' ? '实际采用 VOSR 2.0，未换用其他方式' : '实际处理方式未核实为 VOSR 2.0');
    if (engine === 'vosr' && (data.skinTexture === 'light' || data.skinTexture === 'medium')) {
      const texture = data.skinTextureResult && typeof data.skinTextureResult === 'object' && !Array.isArray(data.skinTextureResult) ? data.skinTextureResult as Record<string, unknown> : undefined;
      const applied = texture?.applied === true;
      add('derived-skin-texture', applied, applied
        ? `皮肤质感：已应用${texture?.tier === 'light' ? '轻' : '中'}档，人脸 ${texture?.faceCount ?? '未记录'}，皮肤像素 ${texture?.skinPixels ?? '未记录'}`
        : `皮肤质感：未应用，${typeof texture?.message === 'string' && texture.message ? texture.message : '未记录实际处理原因'}；保留 VOSR 底图`, applied ? undefined : 'warning');
    }
    if (engine === 'model') add('derived-model-route', modelRoute, modelRoute ? `模型重绘${data.modelLocalUsed ? '后接本地放大' : '并对齐目标尺寸'}；原图保留` : '实际处理方式未核实，不能仅凭结果说明采用');
    const qualityPassed = engine === 'model' ? modelRoute && (data.modelLocalUsed === true ? data.qualityGate === 'passed' : data.qualityGate === undefined || data.qualityGate === 'passed') : data.qualityGate === 'passed' || data.qualityGate === undefined && (engine === 'vector' || engine === 'seedvr' || engine === 'vosr' && data.resultEngine === 'vosr');
    add('derived-quality-gate', data.productionReady === true && qualityPassed, `原节点生产门禁：${data.qualityGate ?? (data.productionReady === true ? '回评通过' : '未通过/未回评')}`);
    const report = String(data.report ?? '') + '\n' + String(data.reportDetail ?? ''), localFallback = /已改用本地|SeedVR2[^\n]*(?:空白|回退)/.test(report), fallback = localFallback || /已回退/.test(report);
    add('derived-fallback', !fallback, fallback ? `${localFallback ? '本次已改用本地' : '本次发生运行退回'}，保留实际产物与原报告；所请求方式的交付仍待核对` : `实际方式：${engine}，未发现方式退回`);

    return checks;
  },
  requiredChecks: ['derived-output', 'derived-dimensions', 'derived-quality-gate', 'derived-fallback', 'derived-upscale'],
  requiredChecksFor: (data, mode = 'current') => ['derived-output', 'derived-dimensions', 'derived-quality-gate', 'derived-fallback', ...(mode === 'current' ? ['derived-upscale'] : []), ...(data.engine === 'model' ? ['derived-model-route'] : data.engine === 'vosr' ? ['derived-vosr-route'] : [])],
  engines: AGENT_ENHANCE_ENGINES.map(engine => engine.value), maxOutputs: 1, maxEvidenceAssets: 2, outputKind: 'image', assetName: 'Agent 放大结果', sectionPattern: /放大|高清|超清|超分/u,
  purpose: `图片放大；target=4k/8k/16k/{longEdge}或factor>1，目标长边须大于源图；engine=${AGENT_ENHANCE_ENGINES.map(engine => engine.value).join('/')}；线稿可用vector。vosr须核实本机可用，保留Alpha，2–4×后对齐目标，不可用不回退；仅vosr可设skinTexture=off/light/medium、skinTextureStrength=0..1，未应用保留底图并说明。model按所选绘画模型重绘，modelFocus=detail/face/flat/none，按次计费会改变细节，超模型上限在桌面版接本地放大，不自动换模型或重投。`,
};
