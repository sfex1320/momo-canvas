import type { AgentRuntimeRun } from '../types';
import { agentPlanningRejection } from './planningPolicy';
import { agentPlainText } from './agentPlainText';
import { agentTaskDisplayTitle } from './taskDisplayTitle';
export { agentPlainText } from './agentPlainText';

/** 只改展示：原始原因仍由任务卡的详细记录完整保留。规则从具体原因到通用包装匹配。 */
const STOP_MESSAGES: Array<[RegExp, string]> = [
  [/上下文.*(?:超过|超出).*上限|总控上下文/, '任务记录太长，上次停在这里。点「继续任务」会先整理记录再接着做，已有成果都保留。'],
  [/maxCalls|调用(?:次数|预算).*(?:上限|耗尽)/i, '本任务的模型调用次数已用完。请查看已有成果，缩小剩余要求后新建任务。'],
  [/maxCost|费用.*(?:预算|上限)|预算.*(?:费用|金额)/i, '本任务已达到费用上限。请在任务卡上确认追加费用，或结束并保留已有成果。'],
  [/总时限|时间.*(?:上限|耗尽)/, '本任务已达到时间上限。请查看已完成的部分，把剩余要求另开为一个任务。'],
  [/轮(?:数|上限)|本地\d+轮上限/, '本任务已达到处理次数上限。请查看已有成果，再单独提出剩余要求。'],
  [/费用未知|费用.*无法估算|未授权未知费用/, '模型费用暂时无法估算，任务已暂停。请查看任务卡的费用授权或费用设置，明确可接受的费用后再继续。'],
  [/模型配置已变化|模型身份\/配置\/估价变化/, '模型设置已改变，任务已暂停。请恢复原模型设置，或带着已有成果新建任务。'],
  [/模型不可用/, '对话模型暂时不可用。请在创作助手设置中检查模型和连接，再回到任务卡继续。'],
  [/已启动或永久封口|续做窗口.*封口|继续机会/, '这次任务的继续机会已用完。请保留现有成果，把剩余要求新建为一个任务。'],
  [/原资产复用意图.*完成/, '已有图片已核对，可以继续。请点击「继续任务」接着完成剩余要求。'],
  [/终提交未完成/, '成果的最终保存尚未完成。请先检查画布和详细记录，核对已有成果后再处理剩余要求。'],
  [/结果未知|未知(?:或在途|提交结果)|未知.*回执|调用结果尚未确认|(?:提交|生成|操作)结果(?:仍|还)?尚未确认|仍有.*(?:在途|待核对)/, '有一次操作的结果尚未确认，任务已暂停。请先核对画布和详细记录中的原结果，再决定如何继续。'],
  [/用户取消|status.*canceled/i, '任务已停止，已有成果已保留。请查看成果，需要接着做时可重新提出剩余要求。'],
  [/用户停止|用户暂停|手动接管|执行已停止|校验已取消/, '任务已暂停，已有成果已保留。请查看成果；「继续任务」可用时，点击它接着做。'],
  [/工具要求用户确认|等待关键用户答案|未回答的问题|先回答/, '需要你确认下一步。请回答任务卡中的问题，也可以在下方输入自己的要求。'],
  [/工具结果超出\d+字/, '一次读取的内容太多，任务已暂停。请缩小查询范围，或把需要处理的内容分段提出。'],
  [/正文读取参数无效/, '读取内容时遇到问题，已有成果已保留。请查看详细记录，明确要读取哪部分内容后再继续。'],
  [/交付门拒绝|交付.*(?:未通过|拒绝|缺少|不足|遗漏|无效)|交付覆盖|派生交付|原始目标不能/, '成果还没通过完整检查，目标尚未完成。请查看详细记录中的未完成要求，再继续补齐或调整。'],
  [/完整证据预检未提交|交付前准备未通过|质量.*(?:阻断|未通过)|确定性检查.*未通过/, '成果检查暂未完成，任务已暂停。请核对已有成果和详细记录，再决定继续或调整要求。'],
  [/连续两个总控决定未采用|总控决定未采用/, '助手还没有形成可执行的下一步，任务已暂停。请补充更具体的要求，再尝试继续任务。'],
  [/不是可显式继续的已知停止状态/, '成果已保留。你可以查看并采用已有成果，或在输入框中说明需要调整的地方。'],
  [/原目标的画布和对话/, '请回到原来的画布和对话，再点击「继续任务」。'],
  [/画布.*(?:仍有|执行中)|仍有任务执行中|仍有执行在途/, '画布上还有任务正在执行。请等待它结束，再继续当前任务。'],
  [/尚待核对|已隔离|变更尚待|写入尚待|内容审核/, '此前的修改或检查还需要核对。请查看详细记录，确认画布上的实际结果后再继续。'],
  [/任务或画布已变化|版本已变化|任务记录尚未|记录尚未就绪/, '任务或画布有变化，当前操作尚未执行。请查看最新进度，待记录加载完成后再继续。'],
  [/工具.*(?:权限|授权)|不在.*(?:权限|目录)|禁止布局调整/, '这一步需要额外确认，任务已暂停。请查看详细记录中的操作范围，确认后再安排任务。'],
  [/批次执行或增量落图停止|工具写入结果需核对/, '处理过程中遇到问题，已有成果已保留。请查看画布和详细记录，确认未完成的部分后再继续。'],
];

function qualityDetails(text: string): string {
  return agentPlainText(text.replace(/UNVERIFIED[:：]?/giu, '').replace(/programFacts/giu, '').replace(/本?run/giu, '本次任务')
    .replace(/(?:确认)?本次任务已采用\s*\d+\s*张[^。；;]*[。；;]?/gu, '')
    .replace(/(?:当前)?(?:插图|图片|作品)?外观无法(?:证明|确认|判断)[^。；;]*(?:画质|质量|尺寸|模型)[^。；;]*/gu, '生成设置缺少可核对的记录')
    .replace(/(?:第[一二三四五六七八九十\d]+张|其余|部分)(?:实际)?图片未提供[^。；;]*/gu, '部分图片内容尚未核对')
    .replace(/(?:所给|所提供)?(?:资料|材料|记录)[^。；;]*(?:未包含|缺少)[^。；;]*(?:画质|质量|尺寸|模型)[^。；;]*/gu, '生成设置缺少可核对的记录')).replace(/^[：:；;，,。\s]+|[。；;\s]+$/gu, '').slice(0, 500);
}
/** 未核实事项与已有成果分开说明，原始诊断仍保存在详细记录。 */
export function agentQualityStopMessage(report: { verdict: string; findings: readonly { status: string; evidence: string; advisory?: true }[] }, completed: { imageCount?: number; imageLabel?: string } = {}): string {
  const count = completed.imageCount ?? 0, label = completed.imageLabel ?? '图片';
  const done = count === 2 ? `两张${label}已完成` : count ? `${count} 张${label}已完成` : '已有成果已保留';
  const issues = [...new Set(report.findings.filter(f => f.status !== 'PASS' && !f.advisory).map(f => qualityDetails(f.evidence)).filter(Boolean))];
  const state = report.findings.some(f => f.status === 'FAIL' && !f.advisory) ? '需要调整' : '无法自动确认';
  return `${done}。还有 ${issues.length || '部分'} 项${state}：${issues.join('；') || '成果检查尚未完成'}。你可以直接采用，或说明需要调整的地方。`;
}

export function agentStopMessage(reason?: string): string {
  const raw = reason?.trim() ?? '';
  if (/^UNVERIFIED[：:]/iu.test(raw)) {
    const match = /(?:已采用|已完成)\s*(\d+)\s*张/u.exec(raw);
    const pending = raw.split(/[；;]|(?<=[。！？])/u).filter(part => /无法|未提供|未包含|未核实|缺少|不足|尚未|不能确认/u.test(part));
    return agentQualityStopMessage({ verdict: 'UNVERIFIED', findings: (pending.length ? pending : [raw]).map(evidence => ({ status: 'UNVERIFIED', evidence })) }, { imageCount: match ? Number(match[1]) : undefined, imageLabel: /插图|插画/u.test(raw) ? '插图' : '图片' });
  }
  if (/^(?:两张(?:插图|图片)已完成|\d+ 张(?:插图|图片)已完成|已有成果已保留)。还有 .*(?:无法自动确认|需要调整)/u.test(raw)) return raw;
  const planning = raw.replace(/^Error:\s*/, '');
  const rejection = agentPlanningRejection(planning);
  if (rejection) return rejection.message;
  if (planning.startsWith('规划超时：') || planning.startsWith('规划时网络连接中断')) return planning;
  if (raw.startsWith('任务内容太多，整理后仍无法一次处理')) return raw;
  // 明确同步拒绝的中文首句优先于服务端后文的“结果未知”“内容审核”等泛匹配。
  if (/^(?:服务商不支持生图参数「|生图参数「|生图请求未通过服务商内容审核|生图身份验证失败，服务商未受理本次请求|服务商拒绝了本次生图请求，请检查账号权限|生图请求内容超过服务商允许的大小|生图请求的媒体格式不受服务商支持|服务商明确拒绝了本次生图请求)/u.test(planning)) {
    const first = planning.split('。')[0];
    if (/（(?:400|401|403|404|413|415|422)）$/u.test(first)) return first + '。';
  }
  for (const [pattern, message] of STOP_MESSAGES) if (pattern.test(raw)) return message;
  const first = raw.replace(/^(?:Error|错误)[:：]\s*/i, '').split(/[。！？!?\n]|\.(?=\s|$)/u)[0];
  const readable = agentPlainText(first ?? '').replace(/\s+/g, ' ').slice(0, 100);
  // 只剩诊断标识的文本没有用户可用信息，不把它当成解释。
  const meaningful = readable && !/^(?:助手|记录|来源标记|版本|\d|\s)+$/u.test(readable);
  return `${meaningful ? readable : '任务暂时停下了'}。请查看已有成果和详细记录，确认剩余要求后再继续。`;
}

/** 兼容已保存的旧停止消息，只处理旧引擎固定前缀，不改写普通创作正文。 */
export function agentMessageText(text: string): string {
  const prefix = '已保留当前批次产物，目标交付尚未完成。';
  return text.startsWith(prefix) ? agentStopMessage(text.slice(prefix.length)) : text;
}

type UserStatusView = {
  delivered: boolean;
  stats: { active: number; activeDone: number };
  results: readonly { kind: string; title: string; dimensions?: string; overview?: boolean }[];
  plan?: readonly { id: string }[];
};
export type AgentRunUserStatus = { label: '进行中' | '已完成' | '需要你处理' | '已暂停' | '未完成'; tone: 'working' | 'done' | 'attention' | 'paused' | 'failed'; message: string };

/** 持久目标只认 completed；所有执行项成功也不能冒充完整交付。 */
export function agentRunUserStatus(run: AgentRuntimeRun, view: UserStatusView, options: { working?: boolean; blocked?: string; question?: boolean; costConsent?: boolean; designPending?: boolean } = {}): AgentRunUserStatus {
  if (run.callLimitState?.decision === 'pending' && !['canceled', 'succeeded'].includes(run.status)) return { label: '需要你处理', tone: 'attention', message: run.callLimitState.kind === 'cost' ? '请确认本任务的费用上限，已有成果会保留。' : '请确认本任务的请求次数，已有成果会保留。' };
  if (view.delivered || !run.goalSupervisor && run.status === 'succeeded' && !options.designPending) {
    const sections = view.results.filter(r => r.kind === 'section' && r.overview !== false).map(r => agentPlainText(r.title));
    const outputs = view.results.filter(r => r.kind !== 'section' && r.overview !== false);
    const descriptions = outputs.slice(0, 3).map(r => agentPlainText(r.title).replace(/ · (.+)$/u, '（$1）'));
    const done = descriptions.length ? descriptions.join('、') : '任务已完成';
    return { label: '已完成', tone: 'done', message: `已完成：${done}${sections.length ? `，并整理成「${sections.slice(0, 4).join(' / ')}」${sections.length} 个分区` : ''}。可点击成果查看，或继续提出修改要求。` };
  }
  const working = options.working ?? (['planning', 'running'].includes(run.status) || ['supervising', 'executing'].includes(run.goalSupervisor?.phase ?? ''));
  if (working) {
    const current = run.tasks.find(t => t.status === 'running');
    return { label: '进行中', tone: 'working', message: current ? `正在${agentTaskDisplayTitle(current)}。完成后会继续下一项，并在这里展示成果。` : run.status === 'planning' ? '正在理解你的要求并安排计划。请稍候，计划就绪后会显示进度。' : '正在检查成果与剩余要求。请稍候，确认完成后会显示「已完成」。' };
  }
  if (options.costConsent) return { label: '需要你处理', tone: 'attention', message: agentStopMessage('费用未知') };
  if (options.question || run.goalSupervisor?.phase === 'waiting_user') return { label: '需要你处理', tone: 'attention', message: '需要你确认下一步。请回答下方问题，或在输入框中补充要求。' };
  if (run.status === 'waiting_approval') return { label: '需要你处理', tone: 'attention', message: '计划已准备好，等待你的确认。请查看计划后点击「继续任务」。' };
  if (options.designPending) return { label: '未完成', tone: 'attention', message: '设计还需要保存为最终成果。请点击「继续交付」完成保存，再查看结果。' };
  const activeIds = view.plan ? new Set(view.plan.map(t => t.id)) : undefined;
  const activeTasks = activeIds ? run.tasks.filter(t => activeIds.has(t.id)) : run.tasks;
  const reason = run.goalSupervisor?.stopReason || run.error || activeTasks.find(t => t.status === 'failed')?.error || options.blocked;
  const failed = run.status === 'failed' || activeTasks.some(t => t.status === 'failed');
  return { label: options.blocked || run.status === 'needs_review' ? '需要你处理' : failed ? '未完成' : '已暂停', tone: options.blocked || run.status === 'needs_review' ? 'attention' : failed ? 'failed' : 'paused', message: agentStopMessage(reason) };
}
