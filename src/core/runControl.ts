/**
 * 运行控制 — 节点任务的停止通道 + 全局并发闸门
 *
 * 以前取消能力做了一半就断了：VideoGenReq.signal / StreamCallbacks.signal 都定义好了，
 * 但 runner 从来不传，UI 上也没有停止按钮——视频点错参数只能干等 2-6 分钟照样扣费。
 * 这里补齐两件事：
 *  ① 每个运行中的节点注册一个 AbortController，节点上/标题栏可随时停止；
 *  ② 简单信号量限流：runAllFlows 连通分量数 × 节点内并行不再无上限地打中转站（429 雪崩）。
 */
import { create } from "zustand";
import {compactError} from './errorText';
import { bindAgentMediaPromptSignal } from './agentRuntime/mediaPromptExecution';

export type RunEditor = "vector" | "quick" | "poster" | "planar" | "scene" | "director" | "media" | "edit";
export type RunTask = { kind: string; startedAt: number; nodeId?: string; boardId?: string; projectId?:string; segmentId?:string; title?: string; cancellable?: boolean; editView?: string; reopen?:()=>void; sessionId?:number; boardName?: string; progress?: string; percent?: number; editor?: RunEditor; mediaMode?: "crop" | "inpaint" | "mark" | "gridsplit" | "outpaint" | "caption" | "blurSharpen"; scope?: "global"; error?: string; runId?: string; batchId?: string; batchNodes?: string[]; batchProgress?: { completed: number; total: number } };
export type RunTaskDetails = Partial<Omit<RunTask, "startedAt" | "kind">>;
export type RunOutcome = { error?: string; cancelled?: boolean };
export type RunCompletion = RunTask & { id: string; finishedAt: number; status: "succeeded" | "failed"; viewed: boolean };
const KIND_LABELS:Record<string,string>={imageEdit:'图片编辑',chat:'节点对话',imageGen:'生图',videoGen:'生视频',comfy:'ComfyUI',llmText:'文本生成',enhanceLocal:'本地超分',vectorize:'智能矢量',vectorRebuild:'矢量重建',矢量操作:'矢量重建',sceneComposite:'智能合成',multiAngle:'多角度',relight:'打光',audioGen:'音频生成',charCard:'角色卡',ecomImage:'电商长图',storyboard:'分镜',videoDub:'视频配音',videoEnhance:'视频放大'};
export const runTaskLabel=(kind:string)=>KIND_LABELS[kind]??kind;
export const RUN_NOTICE_MIN_MS=5000;
/** 标题栏与画布共用：同一画布的同节点命令只展示一次，保留引擎的有效进度。 */
export function mergeRunTasks(tasks:Record<string,RunTask>):RunTask[]{
  const grouped=new Map<string,RunTask>();
  for(const [id,task] of Object.entries(tasks)){
    if(task.batchNodes&&!task.batchProgress)continue;
    const key=task.scope==='global'||!task.nodeId?id:task.boardId+':'+task.nodeId,previous=grouped.get(key);
    grouped.set(key,previous?{...previous,...task,cancellable:previous.cancellable!==false||task.cancellable!==false,editor:task.editor??previous.editor,progress:task.progress??previous.progress,percent:task.percent??previous.percent,startedAt:Math.min(previous.startedAt,task.startedAt)}:task);
  }
  return [...grouped.values()].sort((a,b)=>a.startedAt-b.startedAt);
}
const viewedRunNotice=(row:RunCompletion)=>row.status==='succeeded'&&row.finishedAt-row.startedAt>=RUN_NOTICE_MIN_MS;
let resolveContext: (id: string, kind: string, details: RunTaskDetails) => RunTaskDetails = () => ({});
let resolveOutcome: (task: RunTask) => RunOutcome = () => ({});
/** 由画布桥注入归属，避免运行控制反向依赖 store。 */
export function configureRunTaskContext(resolve: typeof resolveContext, outcome?: typeof resolveOutcome) { resolveContext = resolve; resolveOutcome = outcome ?? (() => ({})); }
let notifications: {isViewing: (task: RunTask) => boolean; onComplete: (rows: RunCompletion[]) => void} = {isViewing: () => false, onComplete: () => {}};
export function configureRunTaskNotifications(next: typeof notifications) { notifications = next; }

type RunTasksState = {
  /** 运行/排队中的节点任务（UI 响应式展示停止按钮/全部停止） */
  tasks: Record<string, RunTask>;
  /** 本次应用会话的最近 30 项；不保存闭包或媒体到磁盘。 */
  recent: RunCompletion[];
};

export const useRunTasks = create<RunTasksState>(() => ({ tasks: {}, recent: [] }));

const ctrls = new Map<string, AbortController>();
const settling = new Map<string, RunCompletion>(), pendingNotices = new Map<string, RunCompletion>();
const cancelledRuns = new Set<string>();
let serial = 0, noticeTimer: ReturnType<typeof setTimeout> | undefined;
export function markRunViewed(id: string) {
  pendingNotices.delete(id);
  useRunTasks.setState(s => ({recent: s.recent.map(row => row.id === id ? {...row, viewed: true} : row)}));
}
/** 650ms 内结束的任务合并；显式批次等待全部成员结束，避免慢批次逐条刷屏。 */
export function flushRunNotifications() {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = undefined;
  const tasks = Object.values(useRunTasks.getState().tasks), ready: RunCompletion[] = [];
  for (const [id, row] of pendingNotices) {
    if (row.batchId && tasks.some(t => t.batchId === row.batchId || t.runId === row.batchId)) continue;
    pendingNotices.delete(id);
    if (!row.viewed||viewedRunNotice(row)) ready.push(row);
  }
  if (ready.length) notifications.onComplete(ready);
}
function scheduleNotices() {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(flushRunNotifications, 650);
}
/** 已有 pushError 仍记报错中心，任务的红色通知在终态统一合并并附查看操作。 */
export function isRunTaskError(message: string) {
  const matches = (error?: string) => !!error && (message.includes(error) || error.includes(message));
  return Object.values(useRunTasks.getState().tasks).some(task => matches(task.error ?? resolveOutcome(task).error)) ||
    useRunTasks.getState().recent.some(row => Date.now() - row.finishedAt < 1500 && matches(row.error));
}

/** 注册一个节点任务，返回它的中止信号 */
export function beginTask(id: string, kind: string, details: RunTaskDetails = {}): AbortSignal {
  // 同一节点重复注册（理论上 runner 有短路，防御一下）：先掐掉旧的
  ctrls.get(id)?.abort();
  const ctrl = new AbortController();
  ctrls.set(id, ctrl);
  bindAgentMediaPromptSignal(id, ctrl.signal);
  // undefined 的可选字段不能抹掉桥接器解析出的归属与编辑器。
  const defined = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined));
  const context = {...resolveContext(id, kind, details), ...defined};
  const live = Object.entries(useRunTasks.getState().tasks).filter(([key]) => key !== id).map(([, task]) => task);
  const peer = live.find(task => task.nodeId && task.nodeId === context.nodeId && task.boardId === context.boardId);
  const batch = live.find(task => task.boardId === context.boardId && task.batchNodes?.includes(context.nodeId!));
  const runId = peer?.runId ?? `${id}:${++serial}`;
  useRunTasks.setState((s) => ({ tasks: { ...s.tasks, [id]: { ...context, kind, startedAt: Date.now(), runId, batchId: batch?.runId ?? peer?.batchId } } }));
  return ctrl.signal;
}

/** 无独立引擎账本的长命令共用登记；只包围既有执行，不重试、不改提交协议。 */
export async function trackRunCommand<T>(kind:string,details:RunTaskDetails,command:()=>Promise<T>,options?:{cancelOnNull?:boolean}):Promise<T>{
  const id=`command:${++serial}`,signal=beginTask(id,kind,{cancellable:false,...details});
  let outcome:RunOutcome|undefined;
  try{
    const result=await command();
    if(result===null)outcome=options?.cancelOnNull?{cancelled:true}:{error:'任务没有产生结果，请查看报错中心'};
    else if(result&&typeof result==='object'&&'failed' in result&&typeof result.failed==='number'&&result.failed>0)outcome={error:`${result.failed} 项未完成，请查看报错中心`};
    return result;
  }catch(error){outcome={error:error instanceof Error?error.message:String(error),cancelled:isAbortError(error)};throw error;}
  finally{endTask(id,signal,outcome);}
}

/** 只允许本次任务更新进度；旧回调不能污染同名新任务。 */
export function updateTask(id: string, patch: RunTaskDetails, signal?: AbortSignal) {
  if (signal && ctrls.get(id)?.signal !== signal) return;
  useRunTasks.setState(s => {
    const task=s.tasks[id];
    if(!task||Object.entries(patch).every(([key,value])=>Object.is(task[key as keyof RunTask],value)))return s;
    return {tasks:{...s.tasks,[id]:{...task,...patch}}};
  });
}

export function abortNodeTasks(nodeId: string): number {
  let count = 0;
  for (const [id, task] of Object.entries(useRunTasks.getState().tasks)) if (task.nodeId === nodeId || id === nodeId) { if (abortNode(id)) count++; }
  return count;
}

export function endTask(id: string, expectedSignal?: AbortSignal, outcome?: RunOutcome) {
  // expectedSignal（可选，vector 重建独占）：只有注册的还是本任务的信号才删除，
  // 防止旧任务的 finally 把同节点新任务的注册删掉。旧调用不传参，行为不变。
  if (expectedSignal && ctrls.get(id)?.signal !== expectedSignal) return;
  const task = useRunTasks.getState().tasks[id], signal = ctrls.get(id)?.signal;
  if (!task) return;
  const result = {...resolveOutcome(task), ...Object.fromEntries(Object.entries(outcome??{}).filter(([,value])=>value!==undefined))};
  const cancelled = signal?.aborted || result.cancelled || !!result.error && isAbortError(result.error);
  ctrls.delete(id);
  useRunTasks.setState((s) => {
    const t = { ...s.tasks };
    delete t[id];
    return { tasks: t };
  });
  if (task.batchNodes) {
    // 有进度的显式批次自行给出汇总通知；成员历史保留，不再重复弹通用完成提示。
    if (task.batchProgress) for (const [key, row] of pendingNotices) if (row.batchId === task.runId) pendingNotices.delete(key);
    scheduleNotices(); return;
  }
  const runId = task.runId ?? id, previous = settling.get(runId);
  if (cancelled) cancelledRuns.add(runId);
  const rawError = result.error || task.error || previous?.error,error=rawError?compactError(rawError):undefined;
  const row: RunCompletion = {...previous, ...task, id: runId, startedAt: Math.min(previous?.startedAt ?? task.startedAt, task.startedAt),
    finishedAt: Date.now(), status: error ? "failed" : "succeeded", error, viewed: !!cancelled || notifications.isViewing(task)};
  // 同节点父面板与引擎共同持有一条命令；最后一个 finally 才发布终态。
  const peers = Object.values(useRunTasks.getState().tasks).filter(t => t.runId === runId);
  if (peers.length) { settling.set(runId, row); return; }
  settling.delete(runId);
  if (cancelledRuns.delete(runId)) return;
  useRunTasks.setState(s => ({recent: [row, ...s.recent].slice(0, 30)}));
  if (!row.viewed||viewedRunNotice(row)) { pendingNotices.set(row.id, row); scheduleNotices(); }
}

/** 节点当前的中止信号（runner 往服务层传） */
export function taskSignal(id: string): AbortSignal | undefined {
  return ctrls.get(id)?.signal;
}

/** 停止一个节点任务；不在运行中返回 false */
export function abortNode(id: string): boolean {
  const c = ctrls.get(id);
  if (!c) return false;
  c.abort();
  return true;
}

/** 停止全部运行中的任务，返回停掉的个数 */
export function abortAll(): number {
  let n = 0;
  for (const c of ctrls.values()) {
    c.abort();
    n++;
  }
  return n;
}

/** 是不是「用户主动停止」类错误（这类不该弹红报错、不该进报错中心） */
export function isAbortError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /已取消|已手动停止|abort|cancell?ed/i.test(m);
}

/* ---------------- 全局并发闸门（简单信号量） ---------------- */

let maxConcurrent = 3;
let active = 0;
const waiters: Array<{ wake: () => void; drop: (e: Error) => void; signal?: AbortSignal }> = [];

export function setMaxConcurrent(n: number) {
  maxConcurrent = Math.max(1, Math.min(10, Math.round(n) || 3));
  // 上限调大时唤醒排队者
  while (active < maxConcurrent && waiters.length) {
    active++;
    waiters.shift()!.wake();
  }
}

function releaseSlot() {
  active = Math.max(0, active - 1);
  while (active < maxConcurrent && waiters.length) {
    const w = waiters.shift()!;
    if (w.signal?.aborted) {
      w.drop(new Error("已取消"));
      continue;
    }
    active++;
    w.wake();
  }
}

/** 占一个并发额度；满了就排队（可被 signal 取消）。返回释放函数（必须在 finally 里调） */
export function acquireSlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) return Promise.reject(new Error("已取消"));
  if (active < maxConcurrent) {
    active++;
    let released = false;
    return Promise.resolve(() => {
      if (released) return;
      released = true;
      releaseSlot();
    });
  }
  return new Promise<() => void>((resolve, reject) => {
    const entry = {
      wake: () => {
        let released = false;
        resolve(() => {
          if (released) return;
          released = true;
          releaseSlot();
        });
      },
      drop: reject,
      signal,
    };
    waiters.push(entry);
    signal?.addEventListener("abort", () => {
      const i = waiters.indexOf(entry);
      if (i >= 0) {
        waiters.splice(i, 1);
        reject(new Error("已取消"));
      }
    });
  });
}
