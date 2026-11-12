/** 人工步骤和媒体检查共用灰字说明；仅展示已保存结果，不触发运行。 */
export function AgentMediaNotice({ data }: { data: Record<string, unknown> }) {
  const summary = typeof data.agentSummary === 'string' ? data.agentSummary : undefined;
  const step = data.agentManualMedia as { kind?: string; status?: string } | undefined;
  const audio = (data.mediaFacts as { audioFacts?: { decoded?: boolean; durationSec?: number; format?: string } } | undefined)?.audioFacts;
  const detail = typeof data.reportDetail === 'string' ? data.reportDetail : undefined;
  if (!summary && !step && !audio) return null;
  return <div aria-label="Agent 处理说明">
    {summary ? <p className="gp-hint" role="status">{summary}</p> : null}
    {step?.status === 'waiting' ? <p className="gp-hint">{step.kind === 'videoDub' ? '请在创作助手中选择音轨方式。' : step.kind === 'mark' ? '合并标记后，在创作助手中点「已画好」。' : '在编辑器中放置并输出后，在创作助手中点「已放好」。'}</p> : null}
    {audio?.decoded && typeof audio.durationSec === 'number' ? <p className="gp-hint">实际 {audio.durationSec.toFixed(2)} 秒 · {audio.format?.toUpperCase()}</p> : null}
    {detail ? <details className="gp-hint"><summary>详细记录</summary><p style={{ whiteSpace: 'pre-wrap' }}>{detail}</p></details> : null}
  </div>;
}
