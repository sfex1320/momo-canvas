import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AgentRuntimeRun } from '../../core/types';
import { agentTechnicalRecordText } from '../../core/agentRuntime/qualityReportText';
import { IcLoading } from '../../ui/icons';
import { agentDetailMessage, agentRunCheckRows, agentRunDetailSteps, agentRunUsage, DETAIL_TASK_STATUS, detailStatusIcon } from './agentRunDetailModel';
import type { AgentRunPresentation } from './agentRunPresentation';

/** 各层独立记忆；存储不可用时仍可正常展开。 */
function RememberedDetails({ name, className, label, initial = false, children }: { name: string; className: string; label: ReactNode; initial?: boolean; children: ReactNode }) {
  const storageKey = 'momo.agent.details.' + name;
  const [open, setOpen] = useState(() => {
    try { const saved = localStorage.getItem(storageKey); return saved === null ? initial : saved === 'true'; }
    catch { return initial; }
  });
  return <details className={className} open={open} onToggle={event => {
    if (event.target !== event.currentTarget) return;
    const next = event.currentTarget.open;
    setOpen(next);
    try { localStorage.setItem(storageKey, String(next)); } catch { /* 不影响查看记录。 */ }
  }}><summary>{label}</summary>{children}</details>;
}

export function AgentPlanningWait({ run }: { run: AgentRuntimeRun }) {
  const [now, setNow] = useState(Date.now);
  const stageStart = useRef(run.activeSince ?? run.updatedAt);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const planning = run.planningReceipts?.[run.planningReceipts.length - 1];
  const start = planning?.revision === run.revision && planning.finishedAt === undefined ? Math.min(stageStart.current, planning.startedAt) : stageStart.current;
  const seconds = Math.floor(Math.max(0, now - start) / 1000);
  return <p className="gp-hint ag-run-planning-wait" role="status">正在规划（通常 1–4 分钟）· 已用 {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</p>;
}

export function AgentRunDetails({ run, view, working, locate, explain, technicalControls }: {
  run: AgentRuntimeRun; view: AgentRunPresentation; working: boolean;
  locate: (nodeId: string) => void; explain: (title: string) => void; technicalControls?: ReactNode;
}) {
  const [copyState, setCopyState] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const steps = useMemo(() => agentRunDetailSteps(run), [run]);
  const checks = useMemo(() => agentRunCheckRows(run, view), [run, view]);
  const usage = useMemo(() => agentRunUsage(run), [run]);
  const technicalText = useMemo(() => agentTechnicalRecordText(run, [
    `活动执行 ${view.stats.activeDone}/${view.stats.active} · 封存 ${view.stats.disposed}`,
    view.snapshot?.note ?? '', `交付要求（${view.requirements.length}）`,
    ...view.requirements.map(row => `${row.id} · ${row.title} · ${row.delivered ? '最终交付已核对' : '尚未通过最终交付'} · 候选数 ${row.candidateCount ?? '未知'}`),
    view.snapshot?.candidateCount === undefined ? '' : `共享候选 ${view.snapshot.candidateCount} 个，候选不等于通过`,
    view.manifestNote ?? '', view.dispositionIssue ?? '', view.layoutStatus ?? '', view.lastIssue ?? '',
    ...[...view.results, ...(view.oldVersions ?? [])].flatMap(result => [`${result.title}：${result.review}；${result.locationNote}`, ...(result.rawText !== undefined ? [result.rawText] : []), ...(result.versionNote ? [result.versionNote] : [])]),
    ...(view.oldVersions ?? []).flatMap(result => result.text !== undefined ? [`旧版本：${result.title}\n${result.text}`] : []),
  ]), [run, view]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(technicalText); if (mounted.current) setCopyState('已复制全部记录'); }
    catch { if (mounted.current) setCopyState('复制未完成，请选中下方文字复制'); }
  };
  return <RememberedDetails name="main" className="ag-run-details" label="详细记录">
    <div className="ag-run-detail-body">
      <RememberedDetails name="steps" className="ag-run-detail-section" label={<>做了什么 <small>{steps.length} 步</small></>} initial>
        <ol className="ag-run-step-list">{steps.map(step => <li className={`ag-run-step ${step.status}`} data-task-id={step.id} key={step.id}>
          <div className="ag-run-step-heading"><span className="ag-run-step-icon" role="img" aria-label={DETAIL_TASK_STATUS[step.status] ?? '需要核对'}>{step.status === 'running' ? <IcLoading size={13} /> : detailStatusIcon(step.status)}</span><b>{step.title}</b><small>{DETAIL_TASK_STATUS[step.status] ?? '需要核对'}</small><button className="btn sm" disabled={!view.plan.some(row => row.id === step.id && row.available)} onClick={() => locate(step.nodeId)} aria-label={`定位步骤：${step.title}`}>定位</button></div>
          <div className="ag-run-step-meta"><span>{step.elapsed}</span>{step.model ? <span>{step.model}</span> : null}{step.cost ? <span>{step.cost}</span> : null}</div>
          {step.parameters.length ? <div className="ag-run-parameter-tags">{step.parameters.map(label => <span key={label}>{label}</span>)}</div> : null}
          {step.error ? <p className="gp-hint">{step.error}</p> : null}
          {step.prompt ? <details className="ag-run-reading ag-run-prompt"><summary>给模型的要求</summary>{step.imagePrompt ? <small className="gp-hint">原记录未保存最终发送要求，以下为{step.promptFromUpstream ? "保存的上游画面描述" : "保存的创作要求"}。</small> : null}<pre>{step.prompt}</pre></details> : null}
        </li>)}</ol>
        {!steps.length ? <p className="gp-hint">计划准备好后，会按顺序列出每一步。</p> : null}
        {view.results.some(result => result.kind === 'section') ? <p className="gp-hint ag-run-layout-hint">排版完成后会自动对准分区；期间调整视图或切换画布时保留当前位置。</p> : null}
      </RememberedDetails>
      <RememberedDetails name="checks" className="ag-run-detail-section ag-run-checks" label={<>检查结果 <small>{checks.length} 项</small></>}>
        <ol>{checks.map(row => <li className={`ag-run-check ${row.status}`} data-requirement-id={row.id} key={row.id}>
          <div><b>{row.title}</b><span>{row.status === 'pass' ? '✓ 通过' : row.status === 'fail' ? '✗ 未通过' : '⚠ 无法自动确认'}</span></div>
          <p className="gp-hint">{row.reason}</p>
          {row.status !== 'pass' ? <button className="btn sm" disabled={working} onClick={() => explain(row.title)}>在输入框说明修改</button> : null}
        </li>)}</ol>
        {!checks.length ? <p className="gp-hint">还没有可逐项核对的要求，先查看已有成果。</p> : null}
      </RememberedDetails>
      <RememberedDetails name="usage" className="ag-run-detail-section" label="用量">
        <div className="ag-run-usage" aria-label="用量">
          <p>调用次数 <b>{usage.calls} / {run.limits.maxCalls}</b></p>
          <p>已计费用 <b>约 ¥{usage.cost.toFixed(2)} / ¥{run.limits.maxCost}</b></p>
          {run.limits.maxRetries !== undefined ? <p>最多重试 <b>{run.limits.maxRetries} 次</b></p> : null}
          {run.events.filter(event => event.type === 'user-limits').map(event => <p key={event.id}>{agentDetailMessage(event.message)}</p>)}
          <small className="gp-hint">{usage.unknown ? '部分调用费用未知，未计入上方金额；实际费用以服务商为准。' : '按本任务保存的估算汇总，实际费用以服务商为准。'}</small>
          <small className="gp-hint">调用次数包含规划、生成和内容检查；建任务前理解需求、读取设计来源的对话不计入。</small>
          {run.limitGrants?.length ? <div className="ag-run-limit-grants"><b>放宽记录</b>{run.limitGrants.map((grant, index) => <p key={index}>{new Date(grant.approvedAt).toLocaleString()} · {grant.kind === 'cost' ? `费用上限 ¥${grant.from} → ¥${grant.to}` : `调用上限 ${grant.from} → ${grant.to} 次`}</p>)}</div> : null}
        </div>
      </RememberedDetails>
      <RememberedDetails name="technical" className="ag-run-technical ag-run-detail-section" label={<>技术记录 <small>排查问题时使用</small></>}>
        <div className="ag-run-technical-actions"><button className="btn sm" aria-label="复制技术记录全文" onClick={copy}>复制</button>{copyState ? <small role="status">{copyState}</small> : null}</div>
        <pre className="ag-run-technical-text">{technicalText}</pre>
        {technicalControls}
      </RememberedDetails>
    </div>
  </RememberedDetails>;
}
