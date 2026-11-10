import type { AgentRuntimeRun, AgentRuntimeTask, AgentQualityCheck } from '../types';
import type { GoalQualityArtifact, GoalQualityCriterion, GoalQualityReport } from './goalQuality';
import { agentDerivedEvidenceCurrent } from './derivedQuality';

/** S3仍读真实文件和尺寸；本步骤没有模型端口，也不请求视觉审核。 */
export async function reviewAgentDerivedArtifacts(input: { run: AgentRuntimeRun; task: AgentRuntimeTask; artifacts: GoalQualityArtifact[]; criteria: GoalQualityCriterion[]; snapshot: string; signal: AbortSignal }, ports: { dataUrl: (path: string, signal: AbortSignal) => Promise<string>; dimensions: (src: string) => Promise<{ w: number; h: number } | null> }): Promise<GoalQualityReport> {
  const { run, task, artifacts, criteria, snapshot, signal } = input, a = task.attempts[task.attempts.length - 1], d = agentDerivedEvidenceCurrent(run, task);
  const checks: AgentQualityCheck[] = [{ rule: 'derived-receipt', passed: !!d, evidence: '本轮派生attempt的归属、输入输出指纹和确定性检查回执' }];
  if (d) {
    checks.push(...d.checks);
    checks.push({ rule: 'derived-file-count', passed: artifacts.length === d.assets.length, evidence: '真实文件数量与派生回执一致' });
    for (const asset of d.assets) {
      signal.throwIfAborted();
      const artifact = artifacts.find(v => v.assetId === asset.assetId);
      checks.push({ rule: 'derived-file-version', passed: !!artifact && artifact.path === asset.path && artifact.sha256 === asset.sha256 && artifact.attemptId === d.attemptId && artifact.sourceSignature === d.outputFingerprint, evidence: `真实资产 ${asset.assetId} 与派生字节 SHA-256/attempt 一致` });
      const dims = artifact?.path ? await ports.dimensions(await ports.dataUrl(artifact.path, signal)) : null;
      signal.throwIfAborted();
      checks.push({ rule: 'derived-file-dimensions', passed: !!dims && dims.w === asset.width && dims.h === asset.height, evidence: `真实解码 ${dims ? `${dims.w}×${dims.h}` : '不可用'} / 派生回执 ${asset.width ?? '?'}×${asset.height ?? '?'}` });
    }
  }
  const passed = checks.every(q => q.passed || q.severity === 'warning'), evidence = checks.map(q => `${q.passed ? '通过' : '待核对'} ${q.rule}：${q.evidence}`).join('\n').slice(0, 2200);
  return { schemaVersion: 1, checkedAt: Date.now(), originalGoal: run.goal, binding: { runId: run.id, boardId: run.boardId, revision: run.revision, taskId: task.id, nodeId: task.nodeId, attemptId: a.id, attemptSignature: a.signature, sourceSnapshot: snapshot, artifacts: artifacts.map(({ id, assetId, path, sha256, sourceSignature }) => ({ id, assetId, path, sha256, sourceSignature })) }, verdict: passed ? 'PASS' : 'FAIL', findings: criteria.map(c => ({ criterion: c.id, status: passed ? 'PASS' : 'FAIL', evidence, artifactIds: artifacts.map(v => v.id), repair: passed ? 'none' : 'wait' })), repair: passed ? 'none' : 'wait' };
}
