import type { AgentRunLimits } from '../types';
import { agentRequirementPrefixNegated } from './capabilityDemand';

type UserLimits = Partial<Pick<AgentRunLimits, 'maxCalls' | 'maxRetries'>>;

/** 只认本轮原话中的明确整数上限；引用、历史和示例不能授权或限制本次任务。 */
export function agentUserCallLimits(originalUserGoal: string): UserLimits {
  const limits: UserLimits = {};
  const text = originalUserGoal.replace(/[０-９]/gu, value => String.fromCharCode(value.charCodeAt(0) - 0xfee0))
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/gu, ' ')
    .replace(/^\s*>[^\n]*/gmu, ' ')
    .replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"\n]*(?:"|$)|'[^'\n]*(?:'|$)|`[^`\n]*(?:`|$)/gu, ' ');
  const callPatterns = [
    /(?:最多|不超过|至多)\s*(?:本(?:轮|次|分项|任务)\s*)?(\d+)\s*次\s*(?:模型)?(?:请求|调用)/gu,
    /(?:请求|调用)(?:次数)?\s*(?:的)?(?:上限|最多|不超过|至多)\s*(?:为|是|[:：=])?\s*(\d+)\s*次/gu,
    /(?:最多|至多)\s*(?:请求|调用)\s*(\d+)\s*次/gu,
  ];
  const retryPatterns = [
    /(?:最多|至多|不超过)\s*重试\s*(\d+)\s*次/gu,
    /重试(?:次数)?\s*(?:上限|最多|不超过|至多)\s*(?:为|是|[:：=])?\s*(\d+)\s*次/gu,
    /(?<![\d.])([0])\s*(?:次\s*)?重试/gu,
    /(?:不要|不得|禁止|不再|不)\s*重试/gu,
  ];
  // 历史/示例的范围可以跨逗号和换行，直到明确转回本轮；不能丢掉上下文后单独认数字。
  let ignoredContext = false;
  for (const clause of text.split(/[，,；;。.!?！？\n]|(?=但是|但|而是|然后|不过|却)/u)) {
    if (/^\s*(?:但是|但|而是|不过|现在|本轮|本次|这次|此次|当前|接下来)/u.test(clause)) ignoredContext = false;
    const matches = [...callPatterns, ...retryPatterns].flatMap(pattern => [...clause.matchAll(pattern)]);
    const firstLimit = Math.min(...matches.map(match => match.index!));
    const context = clause.slice(0, firstLimit);
    if (/上次|之前|以前|以往|原先|曾经|历史|示例|例如|比如|假设|如果|引用|举例|他说|她说|提到/u.test(context)) ignoredContext = true;
    if (ignoredContext) continue;
    for (const [key, patterns] of [['maxCalls', callPatterns], ['maxRetries', retryPatterns]] as const) {
      for (const pattern of patterns) for (const match of clause.matchAll(pattern)) {
        const prefix = clause.slice(0, match.index);
        const suffix = clause.slice(match.index! + match[0].length);
        if (agentRequirementPrefixNegated(prefix)
          || /不是|并非|不能|不想|不打算/u.test(prefix)
          || /(?:不是|并非|不作|不算).*(?:要求|限制|上限)|(?:不要|不用|无需|不得).*(?:采用|使用|执行|当成|作为)|(?:仅|只)是(?:引用|举例|示例)|(?:上次|之前|历史)(?:的)?(?:要求|限制|上限)/u.test(suffix)
          || /(?:每(?:张|幅|个|项|天|分钟|小时|轮)|单(?:张|个|次))[^，,；;。]*$/u.test(prefix)) continue;
        const value = match[1] === undefined ? 0 : Number(match[1]);
        if (Number.isSafeInteger(value) && value >= 0) limits[key] = Math.min(limits[key] ?? value, value);
      }
    }
  }
  return limits;
}

const describe = (limits: UserLimits) => [
  ...(limits.maxCalls !== undefined ? [`最多 ${limits.maxCalls} 次请求`] : []),
  ...(limits.maxRetries !== undefined ? [limits.maxRetries === 0 ? '不重试' : `最多重试 ${limits.maxRetries} 次`] : []),
].join('、');

/** 仅首次建任务调用；设置与用户原话逐项取更严值，不回填历史记录。 */
export function freezeAgentUserCallLimits(settings: AgentRunLimits, originalUserGoal: string): { limits: AgentRunLimits; note?: string } {
  const requested = agentUserCallLimits(originalUserGoal), limits = { ...settings }, applied: UserLimits = {}, stricter: UserLimits = {};
  for (const key of ['maxCalls', 'maxRetries'] as const) if (requested[key] !== undefined) {
    limits[key] = Math.min(settings[key], requested[key]); applied[key] = limits[key];
    if (settings[key] < requested[key]) stricter[key] = requested[key];
  }
  return { limits, ...(Object.keys(applied).length ? { note: `按你的要求：${describe(applied)}。${Object.keys(stricter).length ? `你写的上限为${describe(stricter)}；按设置的更严上限执行。` : ''}` } : {}) };
}
