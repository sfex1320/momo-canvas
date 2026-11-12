import { compactError } from "../errorText";
import type { AgentProviderJob, AgentTextRequest, AgentImageRequestHooks } from "../types";

/** 画布任务与手动运行共用的在途账本；入队即占位，完成后才释放。 */
export type CanvasTaskNodeResult = {
  status: 'done' | 'failed' | 'unknown' | 'blocked';
  outputs: string[];
  assetIds?: string[];
  error?: string;
  observed?: boolean;
  modelResponseText?: string;
  contentRejected?: boolean;
};

export class CanvasRunnerPolicy {
  submitted = false;
  imageRequests?: AgentImageRequestHooks;
  outputs: string[] = [];
  assetIds: string[] = [];
  error?: unknown;
  completed = false;
  modelResponseText?: string;
  derivedUserText?: string;
  constructor(
    readonly boardId: string,
    readonly beforeSubmit?: () => Promise<void | AgentImageRequestHooks>,
    readonly assertCurrent?: () => void,
    readonly onProviderJob?: (job: AgentProviderJob) => Promise<void>,
    readonly textRequest?: AgentTextRequest,
  ) {}
  get strict() { return Boolean(this.beforeSubmit); }
  /** 回执即使晚于取消也必须记录，不能因 signal 已停止丢失远端任务 ID。 */
  async recordProviderJob(job: AgentProviderJob) { await this.onProviderJob?.(job); }
  async submit() {
    this.assertCurrent?.();
    if (this.strict && this.submitted) throw new Error('该画布任务已提交，禁止自动重复提交');
    this.imageRequests = await this.beforeSubmit?.() || undefined;
    this.assertCurrent?.();
    this.submitted = true;
  }
  result(): CanvasTaskNodeResult {
    if (this.completed) return { status: 'done', outputs: [...this.outputs], assetIds: [...this.assetIds], ...(this.modelResponseText !== undefined ? { modelResponseText: this.modelResponseText } : {}) };
    const error = compactError(this.error instanceof Error ? this.error.message : String(this.error ?? '节点未完成生成'));
    // 请求已发出后，仅明确拒绝/参数错误可确定失败；网络、取消与无法识别的异常全部留待人工核验。
    const uncertain = /超时|timeout|timed out|网络|network|fetch failed|failed to fetch|abort|取消|cancell?ed|下载|download|\b(?:408|499)\b/i.test(error);
    // 普通 HTTP 4xx 也可能来自提交成功后的轮询/下载，不能据此允许新建付费任务。
    const providerTaskFailed = (this.error as { providerTaskFailed?: unknown } | undefined)?.providerTaskFailed === true;
    const notDispatched = (this.error as { codexNotDispatched?: unknown } | undefined)?.codexNotDispatched === true;
    const certain = notDispatched || providerTaskFailed || !uncertain && /供应商任务失败|任务(?:已)?失败|视频生成失败[:：（]|task\s+failed|generation\s+failed|content[_ ]policy|safety.*(?:reject|block)/i.test(error);
    const contentRejected = (this.error as { knownContentFailure?: boolean } | undefined)?.knownContentFailure === true;
    const environmentBlocked = (this.error as { agentDerivedBlocked?: boolean } | undefined)?.agentDerivedBlocked === true;
    return { status: environmentBlocked || !this.submitted ? 'blocked' : certain || contentRejected ? 'failed' : 'unknown', outputs: [...this.outputs], assetIds: [...this.assetIds], error, ...(this.modelResponseText !== undefined ? { modelResponseText: this.modelResponseText } : {}), ...(contentRejected ? { contentRejected: true } : {}) };
  }
}

const flights = new Map<string, Promise<CanvasTaskNodeResult>>();
/** 入队即有锁，先于节点的 running 状态；外部任务不得认领已有手动执行。 */
export function hasCanvasNodeFlight(boardId: string, nodeId: string): boolean { return flights.has(`${boardId}:${nodeId}`); }
export function canvasNodeFlight(
  key: string,
  run: () => Promise<CanvasTaskNodeResult>,
): { promise: Promise<CanvasTaskNodeResult>; observed: boolean } {
  const existing = flights.get(key);
  if (existing) return { promise: existing, observed: true };
  // 延迟执行到微任务；先写入锁，消除 acquireSlot 前的同步重入窗口。
  const promise = Promise.resolve().then(run).finally(() => { if (flights.get(key) === promise) flights.delete(key); });
  flights.set(key, promise);
  return { promise, observed: false };
}
