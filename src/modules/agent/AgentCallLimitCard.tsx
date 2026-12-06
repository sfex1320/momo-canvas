import type { AgentRuntimeRun } from '../../core/types';
import { AGENT_MAX_COST, agentCallLimitPending, agentCallLimitTarget } from '../../core/agentRuntime/callLimits';
import { agentCallsWithImageRequests } from '../../core/agentRuntime/imageRequestLedger';

const money = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 4 });
export function AgentCallLimitCard({ run, disabled, decide, end, currentMaxCost }: { run: AgentRuntimeRun; disabled: boolean; decide: (raise: boolean, requestedCost?: number) => void; end: () => void; currentMaxCost?: number }) {
  if (!agentCallLimitPending(run)) return null;
  const state = run.callLimitState!, target = agentCallLimitTarget(run), plan = state.reason === 'plan-estimate';
  if (state.kind === 'cost') {
    const max = run.limits.maxCost, settingsTarget = currentMaxCost !== undefined && Number.isFinite(currentMaxCost) && currentMaxCost > max && currentMaxCost <= AGENT_MAX_COST ? currentMaxCost : undefined;
    return <section className="ag-run-questions ag-run-call-limit" aria-label={plan ? '本任务费用上限确认' : '本任务追加费用'}>
      <p>{state.estimatedCost === null ? '当前费用上限 ¥' + money(max) + '，尚未形成可执行计划。请先确认本任务可用的费用。'
        : plan ? '这个任务预计费用约 ¥' + money(state.estimatedCost) + '（按已配置单价估算），当前上限 ¥' + money(max) + '。'
        : '当前费用上限 ¥' + money(max) + ' 不足以完成下一步，继续完成预计共需约 ¥' + money(state.estimatedCost) + '。'}</p>
      <div className="ag-run-actions">
        {target > max ? <button className="btn sm primary" disabled={disabled} onClick={() => decide(true)}>{plan ? '放宽到 ¥' + money(target) + ' 并继续' : '追加到 ¥' + money(target) + ' 并继续'}</button> : null}
        {settingsTarget !== undefined ? <button className="btn sm" disabled={disabled} onClick={() => decide(true, settingsTarget)}>按当前设置的 ¥{money(settingsTarget)} 继续</button> : null}
        {plan ? <button className="btn sm" disabled={disabled} onClick={() => decide(false)}>按 ¥{money(max)} 执行（可能做不完）</button>
          : <button className="btn sm" disabled={disabled} onClick={end}>结束，保留已完成的成果</button>}
      </div>
      <small className="gp-hint">费用是估算，实际以服务商账单为准；放宽只改本任务。</small>
      {state.estimatedCost === null && settingsTarget === undefined ? <small className="gp-hint">可在设置中提高默认费用上限，再回到这里按当前设置继续。</small> : null}
      {state.estimatedCost !== null && state.estimatedCost > AGENT_MAX_COST ? <small className="gp-hint">本任务费用上限最高 ¥10,000；不足时会暂停并保留成果。</small> : null}
    </section>;
  }
  const max = run.limits.maxCalls;
  const used = agentCallsWithImageRequests(run);
  return <section className="ag-run-questions ag-run-call-limit" aria-label={plan ? '本任务请求次数确认' : '本任务追加请求次数'}>
    <p>{plan ? `这个任务预计需要约 ${state.estimatedCalls} 次请求，当前上限 ${max} 次。`
      : used >= max ? `已用完 ${max} 次请求上限，还有 ${state.remainingSteps} 个步骤没完成。`
      : `当前 ${max} 次请求上限不足以完成下一步，还有 ${state.remainingSteps} 个步骤没完成。`}</p>
    {!plan && state.remainingSteps === 0 ? <p className="gp-hint">作品已生成，最后的检查或整理还没完成。</p> : null}
    <div className="ag-run-actions">
      {target > max ? <button className="btn sm primary" disabled={disabled} onClick={() => decide(true)}>{plan ? `放宽到 ${target} 次并继续` : `追加 ${target - max} 次并继续`}</button> : null}
      {plan ? <button className="btn sm" disabled={disabled} onClick={() => decide(false)}>按 {max} 次执行</button>
        : <button className="btn sm" disabled={disabled} onClick={end}>结束，保留已完成的成果</button>}
    </div>
    <small className="gp-hint">每次请求都按模型计费；放宽只改本任务{target >= 100 ? '，最多100次' : ''}。</small>
    {plan && state.estimatedCalls > 100 ? <small className="gp-hint">预计次数超过100次；达到上限时会暂停并保留成果。</small> : null}
  </section>;
}
