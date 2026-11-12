import type { AgentQualityCheck } from '../../types';
import type { ImageEditOperation } from './types';
import { agentDerivedTargetLong, legacyDerivedFieldSchema, resolveAgentEnhanceTarget } from './legacy';

/** 只认真实用户原话；参数里的片段本身不授予实验方式使用权。 */
export function assertAgentHybridUserQuote(userText: unknown, quote: unknown): void {
  if (typeof userText !== 'string' || typeof quote !== 'string' || !quote.trim() || quote.length > 1200 || !quote.includes('分区放大') || !userText.includes(quote)) throw Error('分区放大仅在用户原话明确要求时开放；计划必须携带可在原文中核对的原话片段');
  const fragments = userText.split(/[。；;！？!?\n]/u).filter(s => s.includes(quote));
  if (!fragments.some(s => !/(?:不要|不想|别|禁止|不得|避免|无需|不用|不能|不使用|不允许|不准)[^。；;！？!?\n]{0,30}分区放大|分区放大[^。；;！？!?\n]{0,15}(?:不是|并非|不适合|不需要|不能用)/u.test(s))) throw Error('用户原话禁止使用分区放大，未执行实验方式');
}

export const hybridOperation: ImageEditOperation = {
  operation: 'hybrid', label: '分区放大（实验）', fields: ['operation', 'target', 'factor', 'userQuote', 'vectorColorCount'], costClass: 'free-local', sectionPattern: /分区放大|放大|高清|超清/u,
  fieldSchema(field) {
    if (field === 'operation') return { const: 'hybrid' };
    if (field === 'userQuote') return { type: 'string', minLength: 1, maxLength: 1200, description: '逐字引用本次用户明确要求分区放大的原话；执行时核对真实用户原文' };
    return ['target', 'factor', 'vectorColorCount'].includes(field) ? legacyDerivedFieldSchema('enhanceLocal', field) : undefined;
  },
  validate(data) {
    if (Object.keys(data).some(k => !this.fields.includes(k))) throw Error('分区放大参数包含未开放的字段');
    if (data.operation !== 'hybrid') throw Error('分区放大操作无效');
    if (typeof data.userQuote !== 'string' || !data.userQuote.trim() || data.userQuote.length > 1200 || !data.userQuote.includes('分区放大')) throw Error('分区放大计划须携带包含“分区放大”的真实用户原话片段');
    if (data.factor !== undefined ? data.target !== undefined : data.target === undefined) throw Error('分区放大须指定 target 或 factor，二者只能选一个');
    if (data.target !== undefined) agentDerivedTargetLong(data.target);
    if (data.factor !== undefined && (typeof data.factor !== 'number' || !Number.isFinite(data.factor) || data.factor < 1 || data.factor > 16)) throw Error('分区放大倍率须在1–16之间');
    if (data.vectorColorCount !== undefined && ![8, 16, 24, 32].includes(data.vectorColorCount as number)) throw Error('分区放大颜色数须为8、16、24或32');
  },
  assertAvailable(data, resources) { assertAgentHybridUserQuote(resources.userText, data.userQuote); },
  outputChecks(data, actual) {
    const f = actual.hybridFacts as Record<string, unknown> | undefined, checks: AgentQualityCheck[] = [];
    let target: ReturnType<typeof resolveAgentEnhanceTarget> | undefined;
    try { target = resolveAgentEnhanceTarget(data, { w: actual.sourceWidth!, h: actual.sourceHeight! }); } catch { /* 实际源尺寸缺失时不能推断通过。 */ }
    checks.push({ rule: 'derived-dimensions', passed: !!target && actual.width === target.width && actual.height === target.height && f?.width === actual.width && f?.height === actual.height, evidence: `分区放大目标 ${target ? `${target.width}×${target.height}` : '未核实'}；实际 ${actual.width ?? '?'}×${actual.height ?? '?'}` });
    checks.push({ rule: 'derived-quality-gate', passed: f?.productionReady === true && f?.qualityGate === 'passed', evidence: `沿用原分区放大全图、接缝和色块检查：${f?.qualityGate ?? '未核实'}` });
    const fallback = f?.hybridUsedLocal === true || /已改用本地|已回退/u.test(String(f?.report ?? '') + '\n' + String(f?.reportDetail ?? ''));
    checks.push({ rule: 'derived-fallback', passed: f?.hybridUsedLocal === false && !fallback, evidence: fallback ? '分区放大未采用，已改用本地放大；保留实际结果与原因，实验方式仍待检查' : f?.hybridUsedLocal === false ? '实际采用分区放大结果' : '未核实是否退回本地，不能自动交付' });
    return checks;
  },
  requiredChecks: ['derived-output', 'derived-dimensions', 'derived-quality-gate', 'derived-fallback'],
};
