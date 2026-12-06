import type { AgentImageSentParameters, AgentRuntimeRun, AgentRuntimeTask } from '../types';
import type { GoalQualityArtifact, GoalQualityCriterion, GoalQualityFinding, GoalQualityProgramFacts } from './goalQuality';

/** 节点值只说明所选设置；实际发送值必须来自当前成果所属的成功请求。 */
export type GoalMediaParameters = {
  configured: Record<string, string | number>;
  outputs?: Array<{ assetId: string; width: number; height: number }>;
  requests: Array<{ requestId: string; assetIds: string[]; requestedImages: number; outputCount?: number; sentParameters?: AgentImageSentParameters }>;
};
export function goalMediaParameters(run: AgentRuntimeRun, task: AgentRuntimeTask, assetIds: readonly string[], artifacts: readonly GoalQualityArtifact[] = []): GoalMediaParameters | undefined {
  if (task.kind !== 'imageGen') return;
  const attempt = task.attempts[task.attempts.length - 1];
  const configured = Object.fromEntries(['quality', 'size', 'width', 'height', 'resolution', 'modelId', 'count'].flatMap(key => {
    const value = task.data?.[key]; return typeof value === 'string' || typeof value === 'number' ? [[key, value]] : [];
  }));
  const requests = (attempt?.imageRequests ?? []).filter(r => r.status === 'done' && r.runId === run.id && r.boardId === run.boardId
    && r.taskId === task.id && r.nodeId === task.nodeId && r.attemptId === attempt.id && !!r.requestSha256
    && r.assetIds?.some(id => assetIds.includes(id))).map(r => ({ requestId: r.id, assetIds: r.assetIds!.filter(id => assetIds.includes(id)),
      requestedImages: r.requestedImages, ...(r.outputCount !== undefined ? { outputCount: r.outputCount } : {}), ...(r.sentParameters ? { sentParameters: structuredClone(r.sentParameters) } : {}) }));
  const outputs = artifacts.filter(a => a.taskId === task.id && assetIds.includes(a.assetId ?? a.id) && a.width && a.height).map(a => ({ assetId: a.assetId ?? a.id, width: a.width!, height: a.height! }));
  return { configured, requests, ...(outputs.length ? { outputs } : {}) };
}

type Parameter = { kind: 'quality' | 'size' | 'model' | 'count'; value: string; bound?: 'min' | 'max' | 'exact' };
const qualities: Record<string, string> = { 低: 'low', 中: 'medium', 高: 'high', 超高: 'xhigh', 最高: 'max', 自动: 'auto' };
const numbers: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function parametersIn(source: string): { parameters: Parameter[]; content: string } {
  const parameters: Parameter[] = [];
  let content = source.replace(/(?:第\s*(?:[1-9]\d*|[一二两三四五六七八九十])\s*|首)(?:张|幅)/gu, '').replace(/(?:画质|质量档位|质量|quality)\s*(?:用|为|是|设为|设置为|使用|采用|[:：=])?\s*(低|中|超高|最高|高|自动|low|medium|high|xhigh|max|auto)(?:档|等)?|(?:低|中|超高|最高|高|自动)(?:档|等)(?:画质|质量)/giu, (value, quality: string | undefined) => {
    const actual = quality ?? /低|中|超高|最高|高|自动/u.exec(value)![0]; parameters.push({ kind: 'quality', value: qualities[actual] ?? actual.toLowerCase() }); return '';
  });
  content = content.replace(/(?:(?:尺寸|分辨率|size|resolution)\s*(?:用|为|是|设为|设置为|[:：=])?\s*)?(\d{2,5}\s*[x×*]\s*\d{2,5})(?:\s*(?:像素|px))?|(?:尺寸|分辨率|resolution)\s*(?:用|为|是|设为|[:：=])?\s*(\d+(?:\.\d+)?[kK])/giu, (_value, size: string | undefined, resolution: string | undefined) => {
    parameters.push({ kind: 'size', value: (size ?? resolution)!.replace(/\s/gu, '').replace(/[×*]/gu, 'x').toLowerCase() }); return '';
  });
  content = content.replace(/(?:模型(?:名)?|model)\s*(?:用|为|是|使用|采用|[:：=])\s*([A-Za-z0-9_.:/-]+)|\b(gpt-image-[\w.-]+|nano-banana(?:-[\w.-]+)?|seedream[- ]?[\d.]+|flux[- ][\w.-]+)\b/giu, (_value, model: string | undefined, named: string | undefined) => {
    parameters.push({ kind: 'model', value: (model ?? named)!.toLowerCase() }); return '';
  });
  content = content.replace(/(仅|只|恰好|至少|不少于|不超过|最多)?\s*(?:生成|绘制|画|交付|提供)?\s*([1-9]\d*|[一二两三四五六七八九十])\s*(?:张|幅)(?:图片|图像|插图|插画)?/gu, (_value, bound: string | undefined, count: string) => {
    parameters.push({ kind: 'count', value: String(Number(count) || numbers[count]), bound: /不超过|最多/u.test(bound ?? '') ? 'max' : /仅|只|恰好/u.test(bound ?? '') ? 'exact' : 'min' }); return '';
  });
  return { parameters, content: content.replace(/[，,；;：:。\s]+/gu, ' ').trim() };
}
const hasContent = (text: string) => !!text.replace(/然后|全部|均|每张|每幅|使用|采用|生成|绘制|输出|交付|提供|要求|图片|图像|插图|插画|作品|画质|质量|档位|设置|设为|用|为|的|以|和|与|及|并|都|低档|中档|高档|自动|[\s，,。；;：:]/gu, '');

/** 数量、发送参数先由程序核对；混合要求只把剩余画面部分交给视觉审核。 */
export function reviewGoalMediaParameters(criteria: readonly GoalQualityCriterion[], artifacts: readonly GoalQualityArtifact[], facts: GoalQualityProgramFacts): { findings: GoalQualityFinding[]; criteria: GoalQualityCriterion[] } {
  const findings: GoalQualityFinding[] = [], remaining: GoalQualityCriterion[] = [];
  const images = artifacts.filter(a => a.kind === 'image'), taskIds = new Set(images.map(a => a.taskId));
  if (!images.length) return { findings, criteria: [...criteria] };
  for (const criterion of criteria) {
    const parsed = parametersIn(criterion.source);
    if (!parsed.parameters.length) { remaining.push(criterion); continue; }
    const scopedImages = images.filter(a => !criterion.taskIds || criterion.taskIds.includes(a.taskId));
    const failures: string[] = [], missing: string[] = [], evidence: string[] = [];
    if (!scopedImages.length) missing.push('本项指定成果尚无实际图片');
    for (const parameter of parsed.parameters) {
      if (parameter.kind === 'count') {
        const count = new Set(scopedImages.map(a => a.assetId ?? a.id)).size, expected = Number(parameter.value);
        if (parameter.bound === 'exact' ? count !== expected : parameter.bound === 'max' ? count > expected : count < expected) failures.push(`实际已采用 ${count} 张图片，要求${parameter.bound === 'exact' ? '恰好' : parameter.bound === 'max' ? '最多' : '至少'} ${expected} 张`);
        else evidence.push(`实际已采用 ${count} 张图片`);
        continue;
      }
      for (const artifact of scopedImages) {
        const row = facts.runAdoptedOutputs.find(r => r.kind === 'image' && r.taskId === artifact.taskId && taskIds.has(r.taskId));
        const requests = row?.parameters?.requests.filter(r => r.assetIds.includes(artifact.assetId ?? artifact.id)) ?? [];
        if (!requests.length) { missing.push('缺少当前成果对应的实际发送记录'); continue; }
        for (const request of requests) {
          const sent = request.sentParameters, actual = sent?.[parameter.kind === 'size' ? 'size' : parameter.kind];
          if (!actual) { missing.push(`缺少实际发送的${parameter.kind === 'quality' ? '画质' : parameter.kind === 'size' ? '尺寸' : '模型'}记录`); continue; }
          let matched = String(actual).toLowerCase() === parameter.value;
          if (parameter.kind === 'model') matched = matched || parameter.value.split('::').pop() === String(actual).toLowerCase();
          if (parameter.kind === 'size' && /^\d+(?:\.\d+)?k$/u.test(parameter.value)) {
            const dimensions = /^(\d+)x(\d+)$/iu.exec(String(actual));
            const level = Number.parseFloat(parameter.value), minimum = level === 4 ? 3840 : level * 1024;
            matched = !!dimensions && Math.max(Number(dimensions[1]), Number(dimensions[2])) >= minimum;
          }
          const label = parameter.kind === 'quality' ? '画质' : parameter.kind === 'size' ? '尺寸' : '模型';
          if (!matched) failures.push(`实际发送${label} ${String(actual)}，要求 ${parameter.value}`);
          else evidence.push(`实际发送${label} ${String(actual)}`);
          if (parameter.kind === 'size') {
            if (!artifact.width || !artifact.height) missing.push('实际图片尺寸尚未读取，不能只按发送设置确认');
            else {
              const actualSize = `${artifact.width}x${artifact.height}`;
              const level = Number.parseFloat(parameter.value), minimum = level === 4 ? 3840 : level * 1024;
              const outputMatches = /k$/u.test(parameter.value) ? Math.max(artifact.width, artifact.height) >= minimum : actualSize === parameter.value;
              if (!outputMatches) failures.push(`实际图片尺寸 ${actualSize}，要求 ${parameter.value}`);
              else evidence.push(`实际图片尺寸 ${actualSize}`);
            }
          }
        }
      }
    }
    const mixed = hasContent(parsed.content), status = failures.length ? 'FAIL' : missing.length ? 'UNVERIFIED' : 'PASS';
    findings.push({ criterion: mixed ? `parameters:${criterion.id}` : criterion.id, status,
      evidence: [...new Set([...failures, ...missing, ...evidence])].join('；'), artifactIds: scopedImages.map(a => a.id), repair: status === 'PASS' ? 'none' : 'wait' });
    if (mixed) {
      const instruction = parametersIn(criterion.instruction).content;
      remaining.push({ ...criterion, source: parsed.content, instruction: hasContent(instruction) ? instruction : parsed.content });
    }
  }
  return { findings, criteria: remaining };
}

/** 审美喜好没有客观通过线；保留未核实说明，但不要求用户为此恢复任务。 */
export function isGoalAestheticPreference(criterion: GoalQualityCriterion): boolean {
  const text = criterion.source.replace(/[\s，,。；;：:]/gu, '');
  return /美观|好看|精美|审美|令人满意/u.test(text) && !text.replace(/美观|好看|精美|审美|令人满意|整体|画面|图片|插图|作品|风格|效果|要求|需要|要|尽量|更加|更|很|有|的|且|和|与/gu, '');
}
