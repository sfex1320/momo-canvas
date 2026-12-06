/** 生图任务的附加输出检查；只看本次设置和实际文件，不把格式声明当作结果。 */
import type { AgentQualityCheck } from '../types';
import { countGifFrames } from '../gifInfo';
import { sanitizeSvg } from '../sanitizeSvg';
import { sniffImageBytes } from '../services/imageResult';

type ImageOutputFacts = { bytes?: Uint8Array; alpha?: { hasAlpha: boolean; transparentFraction: number } | null };

/** 未设置新参数的旧任务保持原检查集合。 */
export function requiredAgentImageOutputChecks(data: Record<string, unknown>): string[] {
  return [
    ...(data.background === 'transparent' ? ['image-alpha'] : []),
    ...(data.outputFormat === 'gif' ? ['image-gif'] : []),
    ...(data.outputFormat === 'svg' ? ['image-svg'] : []),
  ];
}

/** 同一张实际产物的确定性证据；读取失败与错误格式均不能通过。 */
export function agentImageOutputChecks(data: Record<string, unknown>, facts: ImageOutputFacts): AgentQualityCheck[] {
  const checks: AgentQualityCheck[] = [];
  if (data.background === 'transparent') {
    const fraction = facts.alpha?.transparentFraction;
    const readable = typeof fraction === 'number' && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1;
    checks.push({ rule: 'image-alpha', passed: readable && fraction > 0,
      evidence: readable ? '透明像素占比 ' + (fraction * 100).toFixed(4) + '%（Alpha < 250）' : '未能读取图片透明像素，不能确认透明背景' });
  }
  if (data.outputFormat === 'gif') {
    const frames = facts.bytes && sniffImageBytes(facts.bytes) === 'image/gif' ? countGifFrames(facts.bytes) : undefined;
    const expected = data.gifFrameCount ?? 9;
    checks.push({ rule: 'image-gif', passed: typeof frames === 'number' && frames === expected,
      evidence: frames === undefined ? '输出文件不是可完整读取的 GIF 动图' : 'GIF 请求 ' + expected + ' 帧 / 实际 ' + frames + ' 帧' });
  }
  if (data.outputFormat === 'svg') {
    const text = facts.bytes && sniffImageBytes(facts.bytes) === 'image/svg+xml' ? new TextDecoder().decode(facts.bytes).trim() : undefined;
    const passed = text !== undefined && /^<svg\b/i.test(text) && sanitizeSvg(text) === text;
    checks.push({ rule: 'image-svg', passed, evidence: passed ? '实际文件为经过安全清理的 SVG 文本' : '输出不是 SVG，或仍含需要清理的脚本、事件、外部链接等内容' });
  }
  return checks;
}

/** 多张结果逐张具有全部必需检查；缺项不能让旧通过状态冒充当前证据。 */
export function agentImageOutputChecksPassed(data: Record<string, unknown>, checks: readonly AgentQualityCheck[], outputCount: number): boolean {
  return requiredAgentImageOutputChecks(data).every(rule => {
    const matched = checks.filter(check => check.rule === rule);
    return outputCount > 0 && matched.length >= outputCount && matched.every(check => check.passed);
  });
}
