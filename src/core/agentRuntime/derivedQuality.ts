import type { AgentDerivedEvidence, AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import { AGENT_DERIVED_OUTPUT_KEYS, isAgentDerivedKind, resolveAgentEnhanceTarget } from './derivedTask';

export const agentDerivedNodeOutputFingerprint = (data: Record<string, unknown>) => fp(Object.fromEntries(Object.entries(data).filter(([key]) => ['text', 'result', 'results', 'resultUrl', 'resultUrls', 'videoResults', 'textOut', 'picked', ...AGENT_DERIVED_OUTPUT_KEYS].includes(key))));

export type AgentDerivedOutputFacts = { width?: number; height?: number; sourceWidth?: number; sourceHeight?: number; svg?: string };
/** 跳过 XML 声明后的注释和 DOCTYPE；引号、内部子集中的 > 不结束声明。 */
function startsWithSvgRoot(svg: string): boolean {
  let index = /^\s*(?:<\?xml[^>]*>\s*)?/i.exec(svg)![0].length;
  for (;;) {
    if (svg.startsWith('<!--', index)) {
      const end = svg.indexOf('-->', index + 4);
      if (end < 0) return false;
      index = end + 3;
    } else {
      const declaration = /^<!DOCTYPE\s+[A-Za-z_:][\w:.-]*/i.exec(svg.slice(index));
      if (!declaration) break;
      index += declaration[0].length;
      let depth = 0, quote = '', closed = false;
      for (; index < svg.length; index++) {
        const char = svg[index];
        if (quote) { if (char === quote) quote = ''; continue; }
        if (svg.startsWith('<!--', index)) {
          const end = svg.indexOf('-->', index + 4);
          if (end < 0) return false;
          index = end + 2; continue;
        }
        if (char === '"' || char === "'") quote = char;
        else if (char === '[') depth++;
        else if (char === ']') { if (!depth) return false; depth--; }
        else if (char === '>' && !depth) { index++; closed = true; break; }
      }
      if (!closed) return false;
    }
    while (/\s/.test(svg[index] ?? '')) index++;
  }
  return /^<svg(?=[\s/>])/i.test(svg.slice(index));
}
/** 使用实际解码/文件正文，与节点已写回的原生产门禁交叉核对。 */
export function agentDerivedOutputChecks(kind: string, data: Record<string, unknown>, actual: AgentDerivedOutputFacts): AgentQualityCheck[] {
  const checks: AgentQualityCheck[] = [];
  const add = (rule: string, passed: boolean, evidence: string, severity?: 'warning') => checks.push({ rule, passed, evidence, ...(severity ? { severity } : {}) });
  add('derived-output', data.status === 'done' && typeof data.result === 'string' && !!data.result, '读取本轮原节点输出与实际文件');
  if (kind === 'enhanceLocal') {
    let target: ReturnType<typeof resolveAgentEnhanceTarget> | undefined;
    try { target = resolveAgentEnhanceTarget(data, { w: actual.sourceWidth!, h: actual.sourceHeight! }); } catch { /* 缺实际源尺寸不能推断通过。 */ }
    add('derived-dimensions', !!target && actual.width === target.width && actual.height === target.height && data.resultW === actual.width && data.resultH === actual.height, `目标 ${target ? `${target.width}×${target.height}` : '未核实'} / 实际 ${actual.width ?? '?'}×${actual.height ?? '?'}`);
    const engine = data.engine ?? 'local';
    add('derived-quality-gate', data.productionReady === true && (data.qualityGate === 'passed' || data.qualityGate === undefined && (engine === 'vector' || engine === 'seedvr')), `原节点生产门禁：${data.qualityGate ?? (data.productionReady === true ? '回评通过' : '未通过/未回评')}`);
    const report = String(data.report ?? '') + '\n' + String(data.reportDetail ?? ''), localFallback = /已改用本地|SeedVR2[^\n]*(?:空白|回退)/.test(report), fallback = localFallback || /已回退/.test(report);
    add('derived-fallback', !fallback, fallback ? `${localFallback ? '本次已改用本地' : '本次发生运行退回'}，保留实际产物与原报告；所请求方式的交付仍待核对` : `实际方式：${engine}，未发现方式退回`);
  } else if (kind === 'vectorize') {
    const svg = actual.svg ?? '';
    add('derived-svg', startsWithSvgRoot(svg) && /<\/(?:svg)\s*>\s*$/i.test(svg) && data.svg === svg, '实际SVG文件与节点SVG正文一致');
    const count = (svg.match(/<(?:path|rect|circle|ellipse|polygon|polyline|line|use)\b/gi) ?? []).length;
    add('derived-objects', Number.isSafeInteger(data.pathCount) && Number(data.pathCount) > 0 && count > 0, `原节点 ${data.pathCount ?? '?'} 路径 / SVG ${count} 个几何对象`);
    add('derived-vector-review', data.productionReady === true && typeof data.qualityScore === 'number' && Number.isFinite(data.qualityScore), `原回评 ${data.productionReady === true ? '通过' : data.productionReady === false ? '未通过' : '未回评'}；评分 ${data.qualityScore ?? '未知'}`);
    add('derived-dimensions', typeof actual.width === 'number' && actual.width > 0 && typeof actual.height === 'number' && actual.height > 0 && actual.width === data.resultW && actual.height === data.resultH, `SVG实际尺寸 ${actual.width ?? '?'}×${actual.height ?? '?'}`);
  }
  return checks;
}

/** attempt 是原调度器的执行回执，免费派生步骤不伪造总控 tool 调用。 */
export function agentDerivedEvidenceCurrent(run: AgentRuntimeRun, task: AgentRuntimeTask): AgentDerivedEvidence | undefined {
  const a = task.attempts[task.attempts.length - 1], d = a?.derived;
  if (!isAgentDerivedKind(task.kind) || !a || a.status !== 'done' || !d || d.schemaVersion !== 1 || d.runId !== run.id || d.boardId !== run.boardId || d.taskId !== task.id || d.nodeId !== task.nodeId || d.attemptId !== a.id || d.kind !== task.kind || d.costClass !== 'free-local'
    || !a.signature || d.inputSignature !== a.signature || d.inputSignature !== task.inputSignature || !a.outputFingerprint || d.outputFingerprint !== a.outputFingerprint || d.outputFingerprint !== task.outputFingerprint
    || fp(d.sourceTaskIds) !== fp(task.dependsOn) || fp(d.inputNodeIds) !== fp(task.inputs) || !d.checks.length || d.checks.some(q => !q.passed && q.severity !== 'warning')
    || !d.checks.some(q => q.rule === 'derived-dimensions' && q.passed) || !d.checks.some(q => q.rule === (task.kind === 'vectorize' ? 'derived-svg' : 'derived-quality-gate') && q.passed)
    || task.dependsOn.some(id => run.tasks.find(t => t.id === id)?.status !== 'succeeded')
    || !['derived-output', 'derived-dimensions', task.kind === 'vectorize' ? 'derived-svg' : 'derived-quality-gate', task.kind === 'vectorize' ? 'derived-objects' : 'derived-fallback', ...(task.kind === 'vectorize' ? ['derived-vector-review'] : [])].every(rule => d.checks.some(q => q.rule === rule && q.passed))
    || !d.assets.length || d.assets.some(s => !/^[a-f0-9]{64}$/.test(s.sha256) || !(Number(s.width) > 0 && Number(s.height) > 0) || s.kind !== (task.kind === 'vectorize' ? 'vector' : 'image') || !task.outputAssetIds.includes(s.assetId) || !a.assetIds?.includes(s.assetId)) || new Set(d.assets.map(s => s.assetId)).size !== d.assets.length) return;
  return d;
}

/** 只验证持久回执格式与原attempt身份；历史失败检查保留，不把格式合法当作质量通过。 */
export function validateAgentDerivedRecords(runs: readonly AgentRuntimeRun[]): void {
  const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 32 && v.every(x => typeof x === 'string' && !!x && x.length <= 256) && new Set(v).size === v.length;
  for (const run of runs) for (const task of run.tasks) for (const a of task.attempts) {
    const d = a.derived; if (d === undefined) continue;
    if (!d || !isAgentDerivedKind(task.kind) || d.schemaVersion !== 1 || d.kind !== task.kind || d.costClass !== 'free-local' || d.runId !== run.id || d.boardId !== run.boardId || d.taskId !== task.id || d.nodeId !== task.nodeId || d.attemptId !== a.id || d.inputSignature !== a.signature || !d.outputFingerprint || d.outputFingerprint !== a.outputFingerprint
      || !ids(d.sourceTaskIds) || !ids(d.inputNodeIds) || !['local', 'vector', 'seedvr', 'vectorize'].includes(d.engine)
      || !Array.isArray(d.checks) || !d.checks.length || d.checks.length > 16 || d.checks.some(q => !q || typeof q.rule !== 'string' || !q.rule || q.rule.length > 128 || typeof q.passed !== 'boolean' || typeof q.evidence !== 'string' || q.evidence.length > 1200 || /data:[^;]+;base64,/i.test(q.evidence) || q.severity !== undefined && !['error', 'warning'].includes(q.severity))
      // 解码失败时尺寸缺失是负面证据；当前交付仍要求实际正尺寸和全部必需检查通过。
      || !Array.isArray(d.assets) || d.assets.length > 2 || new Set(d.assets.map(s => s.assetId)).size !== d.assets.length || d.assets.some(s => typeof s.assetId !== 'string' || !s.assetId || typeof s.path !== 'string' || !s.path || s.path.length > 4096 || /^data:/i.test(s.path) || s.kind !== (task.kind === 'vectorize' ? 'vector' : 'image') || !/^[a-f0-9]{64}$/.test(s.sha256) || s.width !== undefined && (!Number.isSafeInteger(s.width) || s.width <= 0) || s.height !== undefined && (!Number.isSafeInteger(s.height) || s.height <= 0))) throw Error('派生执行回执格式或原任务/attempt来源无效，保留记录并停止写入');
  }
}
export const captureAgentDerivedHistory = (runs: readonly AgentRuntimeRun[]) => runs.flatMap(r => r.tasks.flatMap(t => t.attempts.flatMap(a => a.derived ? [{ runId: r.id, taskId: t.id, attemptId: a.id, evidence: structuredClone(a.derived) }] : [])));
export function assertAgentDerivedHistory(history: ReturnType<typeof captureAgentDerivedHistory>, runs: readonly AgentRuntimeRun[]): void {
  for (const old of history) { const run = runs.find(r => r.id === old.runId); if (!run) continue;
    const d = run.tasks.find(t => t.id === old.taskId)?.attempts.find(a => a.id === old.attemptId)?.derived;
    if (fp(d) !== fp(old.evidence)) throw Error('既有派生执行回执不得删除或改写');
  }
}
