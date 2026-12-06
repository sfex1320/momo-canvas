import { useEffect, useState } from 'react';
import { IcLoading } from '../../ui/icons';
import type { AgentRunPlanView } from './agentRunPresentation';

const TASK_STATUS: Record<string, string> = { pending: '等待', ready: '等待', running: '进行中', succeeded: '已完成', failed: '失败', blocked: '受阻', waiting_approval: '等待确认', paused: '已暂停', canceled: '已停止', needs_review: '需要核对' };

export function AgentRunPlan({ rows, completed, locate }: { rows: AgentRunPlanView[]; completed: boolean; locate: (id: string) => void }) {
  const [manual, setManual] = useState<boolean | undefined>(undefined);
  useEffect(() => { setManual(undefined); }, [completed]);
  const expanded = manual ?? !completed;
  const done = rows.filter(t => t.status === 'succeeded').length;
  if (!rows.length) return null;
  return <details className="ag-run-plan" aria-label="任务计划" open={expanded}>
    <summary onClick={e => { e.preventDefault(); setManual(!expanded); }}>计划 {done}/{rows.length}{completed ? ' 已完成' : ''} <span>{expanded ? '▾' : '▸'}</span></summary>
    <ol>{rows.map(row => <li key={row.id} className={`ag-run-plan-item ${row.status}`}>
      <button className="ag-run-plan-task" disabled={!row.available} title={`${row.title}${row.metric ? ' · ' + row.metric : ''}`} aria-label={`定位任务：${row.title}`} onClick={() => locate(row.nodeId)}>
        <span className="ag-run-plan-icon" role="img" aria-label={TASK_STATUS[row.status] ?? '等待'}>{row.status === 'running' ? <IcLoading size={13} /> : row.status === 'succeeded' ? '✓' : ['failed', 'blocked', 'needs_review'].includes(row.status) ? '!' : row.status === 'canceled' ? '−' : '○'}</span>
        <span className="ag-run-plan-title">{row.title}</span>
        {row.metric ? <small>{row.metric}</small> : null}
      </button>
      {row.status === 'running' ? <progress aria-label={`${row.title}进度`} max={100} {...(row.progress === undefined ? {} : { value: row.progress })} /> : null}
    </li>)}</ol>
  </details>;
}
