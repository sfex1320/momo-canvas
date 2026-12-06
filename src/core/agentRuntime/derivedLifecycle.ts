import type { AgentRuntimeRun, AgentRuntimeTask, AgentQualityCheck } from '../types';
import type { GoalQualityArtifact, GoalQualityCriterion, GoalQualityReport } from './goalQuality';
import { getAgentDerivedCapability, agentDerivedOutputKind } from './derivedCapabilities/index';
import { agentDerivedEvidenceCurrent } from './derivedQuality';

/** S3仍读真实文件和尺寸；本步骤没有模型端口，也不请求视觉审核。 */
export async function reviewAgentDerivedArtifacts(input: { run: AgentRuntimeRun; task: AgentRuntimeTask; artifacts: GoalQualityArtifact[]; criteria: GoalQualityCriterion[]; snapshot: string; signal: AbortSignal }, ports: { dataUrl: (path: string, signal: AbortSignal) => Promise<string>; dimensions: (src: string) => Promise<{ w: number; h: number } | null>; inspectDerivedMedia?: (run: AgentRuntimeRun, task: AgentRuntimeTask, path: string, signal: AbortSignal) => Promise<Record<string, unknown>>; inspectDerivedVideo?: (run: AgentRuntimeRun, task: AgentRuntimeTask, path: string, signal: AbortSignal) => Promise<import('./derivedCapabilities/videoEnhance').AgentDerivedVideoFacts> }): Promise<GoalQualityReport> {
  const { run, task, artifacts, criteria, snapshot, signal } = input, a = task.attempts[task.attempts.length - 1], d = agentDerivedEvidenceCurrent(run, task);
  const checks: AgentQualityCheck[] = [{ rule: 'derived-receipt', passed: !!d, evidence: '本轮派生attempt的归属、输入输出指纹和确定性检查回执' }];
  if (d) {
    checks.push(...d.checks);
    checks.push({ rule: 'derived-file-count', passed: artifacts.length === d.assets.length, evidence: '真实文件数量与派生回执一致' });
    const psdReport = task.kind === 'psdExport' ? await (await import('./psdExportHost')).reviewAgentPsdExport(run, task, { status: 'done', outputs: d.assets.map(a => a.path), assetIds: d.assets.map(a => a.assetId) }, undefined, signal) : undefined;
    if (psdReport?.quality) checks.push(...psdReport.quality);
    for (const asset of d.assets) {
      signal.throwIfAborted();
      const artifact = artifacts.find(v => v.assetId === asset.assetId);
      checks.push({ rule: 'derived-file-version', passed: !!artifact && artifact.path === asset.path && artifact.sha256 === asset.sha256 && artifact.attemptId === d.attemptId && artifact.sourceSignature === d.outputFingerprint, evidence: `真实资产 ${asset.assetId} 与派生字节 SHA-256/attempt 一致` });
      let dims: { w: number; h: number } | null = null;
      const mediaKind = agentDerivedOutputKind(task.kind), manual = task.kind === 'sceneComposite' || task.kind === 'imageEdit' && task.data.operation === 'mark';
      if (mediaKind === 'audio' || task.kind === 'videoDub' || manual) {
        const facts = artifact?.path ? await ports.inspectDerivedMedia?.(run, task, artifact.path, signal) : undefined;
        const c = getAgentDerivedCapability(task.kind)!;
        const f = (facts?.audioFacts ?? facts?.dubFacts ?? facts?.manualFacts) as Record<string, unknown> | undefined;
        const original = (d.facts?.audioFacts ?? d.facts?.dubFacts ?? d.facts?.manualFacts) as Record<string, unknown> | undefined;
        const originalSource = original?.sourceVideoSha256 ?? original?.sourceSha256;
        const currentSource = f?.sourceVideoSha256 ?? f?.sourceSha256;
        checks.push({ rule: 'derived-media-file-proof', passed: !!facts && !!f && (f.sha256 ?? f.outputSha256) === asset.sha256 && (!originalSource || originalSource === currentSource), evidence: '重新读取实际音频或人工编辑结果，核对解码、原素材和文件SHA-256，不能只用保存的通过状态' });
        if (facts) checks.push(...c.outputChecks({ ...task.data, status: 'done', result: artifact?.path, resultUrl: artifact?.path, results: [artifact?.path], productionReady: true, agentManualMedia: task.manualMedia }, { ...facts, width: (facts.videoFacts as {width?: number} | undefined)?.width ?? f?.width as number | undefined, height: (facts.videoFacts as {height?: number} | undefined)?.height ?? f?.height as number | undefined }));
        if (mediaKind === 'audio') continue;
        if (task.kind === 'videoDub') { const v = facts?.videoFacts as { width?: number; height?: number } | undefined; if (v?.width && v.height) dims = { w: v.width, h: v.height }; }
        else dims = artifact?.path ? await ports.dimensions(await ports.dataUrl(artifact.path, signal)) : null;
      } else if (mediaKind === 'video') {
        const actual = artifact?.path ? await ports.inspectDerivedVideo?.(run, task, artifact.path, signal) : undefined;
        const original = d.facts?.videoFacts as { sourceSha256?: string } | undefined;
        checks.push({ rule: 'derived-video-file-proof', passed: actual?.productionReady === true && !!original?.sourceSha256 && actual.sourceSha256 === original.sourceSha256 && actual.outputSha256 === asset.sha256, evidence: '重新逐帧读取原片与结果，核对原音轨及两份文件SHA-256；不使用图片解码器或估算帧数' });
        if (actual?.width && actual.height) dims = { w: actual.width, h: actual.height };
      } else if (task.kind === 'psdExport') {
        const file = psdReport?.derived?.assets.find(a => a.assetId === asset.assetId);
        if (file?.width && file.height) dims = { w: file.width, h: file.height };
      } else dims = artifact?.path ? await ports.dimensions(await ports.dataUrl(artifact.path, signal)) : null;
      signal.throwIfAborted();
      checks.push({ rule: 'derived-file-dimensions', passed: !!dims && dims.w === asset.width && dims.h === asset.height, evidence: `真实解码 ${dims ? `${dims.w}×${dims.h}` : '不可用'} / 派生回执 ${asset.width ?? '?'}×${asset.height ?? '?'}` });
    }
  }
  const passed = checks.every(q => q.passed || q.severity === 'warning'), evidence = checks.map(q => `${q.passed ? '通过' : '待核对'} ${q.rule}：${q.evidence}`).join('\n').slice(0, 2200);
  return { schemaVersion: 1, checkedAt: Date.now(), originalGoal: run.goal, binding: { runId: run.id, boardId: run.boardId, revision: run.revision, taskId: task.id, nodeId: task.nodeId, attemptId: a.id, attemptSignature: a.signature, sourceSnapshot: snapshot, artifacts: artifacts.map(({ id, assetId, path, sha256, sourceSignature }) => ({ id, assetId, path, sha256, sourceSignature })) }, verdict: passed ? 'PASS' : 'FAIL', findings: criteria.map(c => ({ criterion: c.id, status: passed ? 'PASS' : 'FAIL', evidence, artifactIds: artifacts.map(v => v.id), repair: passed ? 'none' : 'wait' })), repair: passed ? 'none' : 'wait' };
}
