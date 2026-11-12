import type { DerivedCapability } from './types';
import type { AgentAudioFacts } from '../derivedMedia';
const schema: Record<string, Record<string, unknown>> = { text: { type: 'string', maxLength: 12000 }, voice: { type: 'string', minLength: 1, maxLength: 200 }, modelId: { type: 'string', minLength: 1, maxLength: 256 } };
export const audioGenCapability: DerivedCapability = {
  kind: 'audioGen', fields: Object.keys(schema), modelRole: 'audio', costClass: 'paid',
  fieldSchema: field => schema[field],
  validate(data) {
    if (Object.keys(data).some(key => !Object.prototype.hasOwnProperty.call(schema, key))) throw Error('生成音频包含未开放的参数');
    for (const [key, value] of Object.entries(data)) if (value !== undefined && (typeof value !== 'string' || value.length > Number(schema[key].maxLength) || key !== 'text' && !value.trim() || /data:[^;]+;base64,/iu.test(String(value)))) throw Error(key === 'text' ? '音频文本过长或包含媒体编码' : key === 'voice' ? '音色名称无效' : '音频模型无效');
  },
  source: { media: 'text', min: 0, max: 32, dependencyKinds: ['prompt', 'llmText', 'comfy'] },
  assertAvailable() {}, execute: context => context.original(context.id),
  outputPaths: data => typeof data.resultUrl === 'string' && data.resultUrl ? [data.resultUrl] : [],
  outputChecks(data, actual) {
    const f = (actual.audioFacts ?? {}) as AgentAudioFacts;
    return [
      { rule: 'derived-output', passed: data.status === 'done' && typeof data.resultUrl === 'string' && !!data.resultUrl, evidence: '读取本轮音频输出' },
      { rule: 'derived-audio-decode', passed: f.decoded === true && Number(f.frames) > 0 && Number(f.sampleRate) > 0 && Number(f.channels) > 0, evidence: f.decoded ? `实际完整解码 ${f.frames} 个采样，${f.channels} 声道，${f.sampleRate}Hz` : f.reason ?? '尚未取得音频文件解码证明' },
      { rule: 'derived-audio-duration', passed: f.decoded === true && Number.isFinite(f.durationSec) && Number(f.durationSec) > 0, evidence: `实际时长 ${f.durationSec ?? '?'} 秒` },
      { rule: 'derived-audio-format', passed: f.decoded === true && ['mp3', 'wav', 'ogg', 'webm', 'flac', 'm4a'].includes(f.format ?? ''), evidence: `按文件头和解码核对格式：${f.format ?? '未识别'}` },
      { rule: 'derived-production', passed: data.productionReady === true && f.decoded === true, evidence: f.decoded && data.productionReady === true ? '音频已保存，实际时长、格式与完整解码检查通过' : '音频文件检查尚未通过' },
    ];
  },
  retainRejectedOutputs: true, requiredChecks: ['derived-output', 'derived-audio-decode', 'derived-audio-duration', 'derived-audio-format', 'derived-production', 'derived-inspection-bytes'],
  engines: ['audioGen'], evidenceEngine: () => 'audioGen', maxOutputs: 1, outputKind: 'audio', assetName: 'Agent 生成音频', sectionPattern: /音频|配音|朗读|旁白|声音|音乐/u,
  purpose: '使用已配置的音频模型朗读文本或生成音乐；text可直接填写或连接上游文字，voice可指定音色。按原费用授权执行，无音频模型时blocked并提示在设置 → 模型配置里添加音频模型；不换模型或自动重投。交付核对实际时长、格式与文件解码。',
};
