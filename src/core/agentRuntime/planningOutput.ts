import { ollamaCompletionDiagnostic } from '../services/ollama';

type PlanningResponse = { text: string; completion?: Parameters<typeof ollamaCompletionDiagnostic>[0] };

/** 原生终行尚未确认时不能落received，更不能把EOF当作可安全校正的坏JSON。 */
export function assertAgentPlanningTerminal(protocol: string, response: PlanningResponse): void {
  if (protocol !== 'ollama') return;
  const completion = response.completion;
  if (!completion || completion.protocol !== 'ollama' || completion.complete !== true || completion.invalidFields?.includes('done')) {
    throw Error(`规划响应未确认可靠结束，结果未知，不会自动重试${ollamaCompletionDiagnostic(completion)}`);
  }
}

/** 只记录结束元数据；思考正文既不是JSON计划，也不能进入账本或校正消息。 */
export function assertAgentPlanningFinalOutput(protocol: string, response: PlanningResponse): void {
  if (!response.text.trim()) {
    throw Error(`规划模型未返回最终JSON正文${protocol === 'ollama' ? ollamaCompletionDiagnostic(response.completion) : ''}`);
  }
}
