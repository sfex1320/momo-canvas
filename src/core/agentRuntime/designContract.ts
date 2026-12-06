import type { AgentDesignBinding, AgentRuntimeRun, AgentRuntimeTask } from "../types";

/** 无store/bridge/服务依赖；只有真实输入合同进入模型签名，交付历史和current不进入。 */
export function agentDesignBindingCore(b: AgentDesignBinding) {
  return { schemaVersion: b.schemaVersion, ...(b.layoutProtocol === undefined ? {} : { layoutProtocol: b.layoutProtocol }), ...(b.layoutInstruction === undefined ? {} : { layoutInstruction: b.layoutInstruction }), id: b.id, runId: b.runId, boardId: b.boardId, taskId: b.taskId, nodeId: b.nodeId, originalInstruction: b.originalInstruction, instruction: b.instruction, modelId: b.modelId, contract: b.contract, sources: b.sources, fonts: b.fonts, ...(b.designSkillScope === undefined ? {} : { designSkillScope: b.designSkillScope }) };
}
export function agentDesignContractForTask(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  const b = run.designBinding;
  return b && b.taskId === task.id ? structuredClone({ ...agentDesignBindingCore(b), configFingerprint: b.configFingerprint }) : undefined;
}
