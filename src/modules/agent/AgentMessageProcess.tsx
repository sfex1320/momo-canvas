import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentMsg, AgentStep } from '../../core/types';

/** 展开选择只活在组件里，绝不写回对话。用户点过以后优先遵从用户选择。 */
export function AgentReasoning({ m, active }: { m: AgentMsg; active: boolean }) {
  const thinking = active && !m.text;
  const [manual, setManual] = useState<boolean | undefined>(undefined);
  const started = useRef<number | undefined>(thinking ? Date.now() : undefined);
  const [seconds, setSeconds] = useState<number | undefined>(undefined);
  const body = useRef<HTMLDivElement>(null);
  const expanded = manual ?? thinking;
  useEffect(() => {
    if (!thinking) {
      if (started.current !== undefined) setSeconds(Math.max(1, Math.round((Date.now() - started.current) / 1000)));
      return;
    }
    started.current ??= Date.now();
    const tick = () => setSeconds(Math.max(1, Math.round((Date.now() - started.current!) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [thinking]);
  useEffect(() => {
    if (expanded && thinking && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [m.reasoning, expanded, thinking]);
  return <div className="ag-think">
    <button className="ag-think-toggle" aria-expanded={expanded} onClick={() => setManual(!expanded)}>
      {expanded ? '▾' : '▸'} 思考过程{seconds !== undefined ? `（用时 ${seconds} 秒）` : ''}
    </button>
    {expanded ? <div className="ag-think-body" ref={body}>{m.reasoning}</div> : null}
  </div>;
}

export function AgentSteps({ steps, active, icon }: { steps: AgentStep[]; active: boolean; icon: (step: AgentStep) => ReactNode }) {
  const [manual, setManual] = useState<boolean | undefined>(undefined);
  const expanded = manual ?? active;
  const failed = steps.filter(s => s.status === 'error');
  const rows = expanded ? steps : manual === undefined ? failed : [];
  const label = active ? `正在执行 ${steps.length} 个步骤` : failed.length ? `${steps.length} 个步骤，${failed.length} 个失败` : `已完成 ${steps.length} 个步骤`;
  return <div className="ag-steps">
    <button className="ag-steps-toggle" aria-expanded={expanded} onClick={() => setManual(!expanded)}>{label} {expanded ? '▾' : '▸'}</button>
    {rows.map(s => <div key={s.id} className={`ag-step ${s.status}`}>
      {icon(s)}<span>{s.text}</span>
    </div>)}
  </div>;
}
