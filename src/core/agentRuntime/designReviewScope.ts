import { readAgentDesignModelSpec } from "./designObjectProtocol";
import type { AgentDesignReviewSource, AgentRuntimeRun, AgentTextRequest } from "../types";
import { agentDesignContractForTask } from "./designContract";

/** 仅纯同步端口；不读取store、字体、文件或模型，不给任意展示标题豁免。 */
export type AgentDesignReviewSourcePorts = {
  parseJsonLoose: (text: string) => unknown;
  renderCandidate: (request: AgentTextRequest, value: unknown) => string;
};
function check(ok: unknown, reason: string): asserts ok { if (!ok) throw Error(`设计审核来源无效：${reason}`); }
function plain(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function ordered(v: unknown): unknown { return Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v; }
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));

/** 由本attempt真实原请求/原回包重建全部展示文字成功后，才划分程序外壳与模型content。历史revision可低于当前revision，原请求不能被新返工追写。 */
export function agentDesignReviewSource(run: AgentRuntimeRun, taskId: string, attemptId: string, candidateText: string, ports: AgentDesignReviewSourcePorts): AgentDesignReviewSource | undefined {
  const binding = run.designBinding;
  if (!binding || binding.taskId !== taskId) return;
  check(binding.runId === run.id && binding.boardId === run.boardId, "绑定不属于原run/画布");
  const tasks = run.tasks.filter(t => t.id === taskId), task = tasks[0];
  check(tasks.length === 1 && task.kind === "llmText" && task.data.op === "custom" && task.nodeId === binding.nodeId && task.nodeId === `${run.id}_${task.id}` && task.textContract?.kind === "text", "任务/节点归属或交付种类不符");
  const attempts = task.attempts.filter(a => a.id === attemptId), attempt = attempts[0], request = attempt?.request;
  check(attempts.length === 1 && attempt.status === "done" && request && request.outputKind === "text" && !request.repairBase, "缺少本任务完成的整稿原请求");
  check(typeof request.user === "string" && request.user.length <= 48000, "原请求为空或超限");
  const input: unknown = JSON.parse(request.user);
  check(plain(input) && plain(input.scope), "原请求scope缺失");
  const scope = input.scope;
  check(scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision, "原请求scope或revision不符");
  check(same(input.designContract, agentDesignContractForTask(run, task)), "原请求设计core不符");
  check(input.outputType === "text" && typeof input.currentContract === "string" && (!request.contractSnapshot || request.contractSnapshot.kind === "text" && !request.contractSnapshot.repair && request.contractSnapshot.instruction === input.currentContract), "原请求合同种类/指令不同");
  check(typeof attempt.modelResponseText === "string" && attempt.modelResponseText.length <= 60000 && typeof candidateText === "string" && candidateText === attempt.textOutput, "真实原回包或候选不符");
  check((binding.layoutProtocol === undefined || binding.layoutProtocol === 2) && request.designLayoutProtocol === binding.layoutProtocol, "原请求与binding的对象协议版本不符");
  const raw = ports.parseJsonLoose(attempt.modelResponseText);
  check(plain(raw) && raw.artifact === "text" && (binding.layoutProtocol === 2 ? plain(raw.content) : typeof raw.content === "string" && raw.content.length <= 12000), "缺少本版本真实text.content");
  check(ports.renderCandidate(request, raw) === candidateText, "不能按本attempt原请求重建完整候选");
  const envelope = { artifact: "text" as const, references: structuredClone(raw.references) as string[], environmentSoundSources: structuredClone(raw.environmentSoundSources) as string[] };
  if (binding.layoutProtocol === 2) return { schemaVersion: 2, modelContent: readAgentDesignModelSpec(request, raw.content, agentDesignContractForTask(run, task)), envelope };
  return { schemaVersion: 1, modelContent: raw.content as string, envelope };
}

const FORMAT_SCOPE = "\n设计格式检查范围：designReviewSource.modelContent是本attempt真实模型content原文；“content仅为布局JSON、不得有标题/代码围栏/解释”等格式要求只检查该字段。candidateText仍是完整展示正文及所有事实/文案/引用的证据真源，allowedEvidenceQuotes与其作用域不变。程序从原request与原raw精确重建的标题、引用/环境音尾注属于展示外壳，不将外壳误判成模型输出；不得豁免modelContent内部的任意标题、解释、围栏或多余文字。envelope是同一真实原包的artifact/references/environmentSoundSources，仍须按冻结合同审核。不能因尚无后续CPU PNG误拒布局，审核通过不证明像素/视觉质量。";
/** 先derive一次供Schema与请求共同使用；保留完整candidateText、allowedEvidenceQuotes、scope和合同，不回写历史。 */
export function withAgentDesignReviewSource(request: AgentTextRequest, source?: AgentDesignReviewSource): AgentTextRequest {
  if (source === undefined) return request;
  check((source.schemaVersion === 1 && request.designLayoutProtocol === undefined) || (source.schemaVersion === 2 && request.designLayoutProtocol === 2), "审核请求与来源协议版本不符");
  const input: unknown = JSON.parse(request.user);
  check(plain(input), "审核请求user不是对象");
  check(!Object.prototype.hasOwnProperty.call(input, "designReviewSource"), "审核请求来源已存在，不能覆盖");
  const user = JSON.stringify({ ...input, designReviewSource: structuredClone(source) }), system = request.system + FORMAT_SCOPE;
  check(user.length <= 48000 && system.length <= 16000, "新增完整审核来源后请求超限；保留待审，不截断");
  return { ...request, user, system };
}

/** 仅新review声明来源时调用；旧无字段的审核原样兼容。同步记录校验不宣称对资产SHA重新摘要。 */
export function assertAgentDesignReviewSource(run: AgentRuntimeRun, taskId: string, attemptId: string, candidateText: string, source: unknown, ports: AgentDesignReviewSourcePorts): void {
  const expected = agentDesignReviewSource(run, taskId, attemptId, candidateText, ports);
  check(expected !== undefined && same(source, expected), "审核声明的modelContent/envelope与本attempt真实原包不同");
}
