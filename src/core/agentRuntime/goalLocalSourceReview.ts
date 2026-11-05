import type { AgentRuntimeRun, AgentRuntimeTask, ModelCard } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import type { GoalQualityArtifact, GoalQualityCriterion, GoalQualityFinding } from './goalQuality';

/** 只接纯来源句；混有作品内容或后续动作的要求仍交原内容审核。 */
export function agentGoalLocalSourceConstraint(source: string): boolean {
  const text = source.replace(/\s+/gu, '');
  return /上述|指定|本地/u.test(text) && /模板|模型|服务|[A-Za-z0-9_-]+::[A-Za-z0-9]/u.test(text)
    && (/^(?:图片|图像|生图)?(?:只|仅)(?:能|可)?使用(?:上述|该|指定|本地|安全|独立|的|ComfyUI|模板|模型|服务|[A-Za-z0-9_:.\/-])+$/u.test(text)
      || /^(?:文字|文本)(?:生成)?(?:与审核|及审核)?(?:只|仅)(?:能|可)?使用(?:上述|该|指定|本地|的|模型|服务|[A-Za-z0-9_:.\/-])+$/u.test(text));
}

/** 原提交签名绑定任务配置与模板；冻结范围本身不能代替实际attempt的来源。 */
export function reviewAgentGoalLocalSources(run: AgentRuntimeRun, task: AgentRuntimeTask, artifacts: GoalQualityArtifact[], criteria: GoalQualityCriterion[], ports: {
  signature: () => string; model: () => ModelCard;
}): GoalQualityFinding[] {
  const scope = run.localExecutionScope; if (!scope) return [];
  return criteria.filter(c => agentGoalLocalSourceConstraint(c.source)).map(c => {
    const a = task.attempts[task.attempts.length - 1]; let ok = false, evidence = '';
    try {
      const bound = a?.status === 'done' && !!a.signature && a.signature === ports.signature();
      if (task.kind === 'comfy') {
        const id = String(task.data.templateId ?? ''), template = scope.comfy.templates.find(t => t.id === id), host = a?.providerJob?.host;
        const fingerprint = template ? fp(template.template) : '缺失', branch = task.data.variantId ?? 'default';
        ok = !!bound && !!template && template.fingerprint === fingerprint && a.model === `comfy:${id}` && branch === 'default'
          && a.providerJob?.kind === 'comfy' && !!a.providerJob.id && host === scope.comfy.host;
        evidence = `模板 ${id}；实际模板指纹 ${fingerprint}；冻结指纹 ${template?.fingerprint ?? '缺失'}；分支 ${String(branch)}；providerJob.host ${host ?? '缺失'}；冻结host ${scope.comfy.host}；提交签名匹配 ${!!bound}`;
      } else if (task.kind === 'llmText') {
        const card = ports.model(), key = `${card.id}::${card.model}`;
        ok = !!bound && task.data.modelId === scope.chat.key && key === scope.chat.key && card.protocol === 'ollama' && scope.chat.protocol === 'ollama'
          && !!a.model?.endsWith(` · ${card.model}`);
        evidence = `实际模型 ${key}；任务模型 ${String(task.data.modelId)}；冻结模型 ${scope.chat.key}；协议 ${card.protocol}；attempt模型 ${a?.model ?? '缺失'}；提交签名匹配 ${!!bound}`;
      } else evidence = '本任务没有可核对的本地生成attempt，不能由静态正文自证来源';
    } catch (e) { evidence = `实际提交来源核对失败：${String(e).slice(0, 600)}`; }
    return { criterion: c.id, status: ok ? 'PASS' : 'FAIL', evidence, artifactIds: artifacts.map(a => a.id), repair: ok ? 'none' : 'wait' };
  });
}
