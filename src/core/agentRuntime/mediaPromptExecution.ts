import { appendAgentMediaModification, cleanAgentMediaText, type AgentMediaTextMetadata } from './mediaText';

type Options = { kind: 'imageGen' | 'videoGen' | 'comfy'; cleanText: boolean; modification?: string; operation?: 'generate' | 'edit' };
type Scope = Options & { active: boolean; metadata: AgentMediaTextMetadata[]; metadataKeys: Set<string> };
const pending = new Map<string, Scope>(), bound = new WeakMap<AbortSignal, Scope>();
const APPLIED: unique symbol = Symbol('agent-media-prompt-applied');
/** 只登记当前Agent执行；既有节点和画布文本不改写，结束后立即撤销。 */
export function registerAgentMediaPromptExecution(nodeId: string, options: Options): (() => void) & { metadata: AgentMediaTextMetadata[] } {
  if (pending.has(nodeId)) throw Error('当前图片或视频任务仍在执行，请等待完成');
  const scope: Scope = { ...options, active: true, metadata: [], metadataKeys: new Set() };
  pending.set(nodeId, scope);
  return Object.assign(() => { scope.active = false; if (pending.get(nodeId) === scope) pending.delete(nodeId); }, { metadata: scope.metadata });
}
/** 只绑定本轮节点任务新建的信号，不影响普通画布或其他任务的请求。 */
export function bindAgentMediaPromptSignal(nodeId: string, signal: AbortSignal): void {
  const scope = pending.get(nodeId);
  if (scope?.active) bound.set(signal, scope);
}
function scopeFor(signal?: AbortSignal): Scope | undefined {
  const scope = signal && bound.get(signal);
  return scope?.active ? scope : undefined;
}
function clean(scope: Scope, text: string): string {
  const value = cleanAgentMediaText(text);
  if (value.metadata.titles.length || value.metadata.environmentSounds.length || value.metadata.assetReferences.length || value.metadata.parameters?.length) {
    const key = JSON.stringify(value.metadata);
    if (!scope.metadataKeys.has(key)) { scope.metadataKeys.add(key); scope.metadata.push(value.metadata); }
  }
  return value.body;
}
/** 准备快照和实际提交共用；标记随副本保留，避免再次清洗或重复追加修改。 */
export function normalizeAgentMediaRequest<T extends { prompt: string; signal?: AbortSignal; operation?: string }>(request: T): T {
  const scope = scopeFor(request.signal);
  if (!scope || scope.kind === 'comfy' || (request as T & { [APPLIED]?: Scope })[APPLIED] === scope) return request;
  const editing = scope.operation === 'edit' || request.operation === 'edit';
  let prompt = !editing && scope.cleanText ? clean(scope, request.prompt) : request.prompt;
  if (!editing && scope.modification?.trim()) prompt = appendAgentMediaModification(prompt, scope.modification);
  return { ...request, prompt, [APPLIED]: scope };
}
/** Comfy文本映射读取清洗后的提交副本；原参数和画布展示仍保持原样。 */
export function normalizeAgentComfyTextInputs<T extends { signal?: AbortSignal; upstreamTexts?: string[]; upstreamTextParts?: Array<{ text: string }> }>(options: T): T {
  const scope = scopeFor(options.signal);
  if (!scope || scope.kind !== 'comfy' || (options as T & { [APPLIED]?: Scope })[APPLIED] === scope) return options;
  return { ...options,
    ...(options.upstreamTexts ? { upstreamTexts: options.upstreamTexts.map(text => clean(scope, text)) } : {}),
    ...(options.upstreamTextParts ? { upstreamTextParts: options.upstreamTextParts.map(part => ({ ...part, text: clean(scope, part.text) })) } : {}),
    [APPLIED]: scope,
  };
}
