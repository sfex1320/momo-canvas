import type { AgentMsg, AgentResult, AgentStep } from '../types';
import { loadJSONChecked, saveJSON } from '../persist';
import { compactError } from '../errorText';

const FILE = 'agent-conversation.json';
const KEY = 'v1';
const ERROR = '本地对话检查点未保存；原记录已保留，请先核对后再继续。';
const INTERRUPTED = '【上次执行已中断；不会自动继续生成或采用，请重新说明要求。】';
export type AgentConversationSnapshot = { conversationId: string; messages: AgentMsg[]; summary: string; summaryUpto: number; running: boolean };
type Source = AgentConversationSnapshot;
type Message = Omit<AgentMsg, 'reasoning' | 'question'> & { questionHistory?: string; interrupted?: true };
type RecordV1 = { schemaVersion: 1; conversationId: string; messages: Message[]; summary: string; summaryUpto: number };
type Slot = { owner: object; chain: Promise<void>; source?: Source };
const slotKey = Symbol.for('momo.agent-conversation-journal.v1');
const slots = globalThis as typeof globalThis & { [slotKey]?: Slot };
function need(value: unknown): asserts value { if (!value) throw Error(ERROR); }
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function keys(value: Record<string, unknown>, allowed: string[]) { need(Object.keys(value).every(k => allowed.includes(k))); }
function text(value: unknown): asserts value is string { need(typeof value === 'string'); }
function id(value: unknown): asserts value is string { need(typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)); }
// 不改写用户正文；发现明显凭据时拒绝这次检查点，避免把密钥静默写进本地聊天文件。
function safe(value: string) { need(!/\bBearer\s+[A-Za-z0-9._~+\/-]{12,}|\bsk-[A-Za-z0-9_-]{16,}|\b(?:api[_-]?key|access[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9._~+\/-]{12,}/i.test(value)); }
function media(value: unknown): asserts value is string {
  text(value); need(!!value && !value.startsWith('blob:')); safe(value);
  if (/^https?:/i.test(value)) { const url = new URL(value); need(!url.username && !url.password); need(![...url.searchParams.keys()].some(k => /^(?:api[_-]?key|access[_-]?token|authorization)$/i.test(k))); }
}
function validate(value: unknown): RecordV1 {
  need(object(value)); keys(value, ['schemaVersion', 'conversationId', 'messages', 'summary', 'summaryUpto']); need(value.schemaVersion === 1); id(value.conversationId); text(value.summary); safe(value.summary);
  need(Array.isArray(value.messages)); need(Number.isSafeInteger(value.summaryUpto) && Number(value.summaryUpto) >= 0 && Number(value.summaryUpto) <= value.messages.length && (!!value.summary || value.summaryUpto === 0));
  const seen = new Set<string>();
  for (const row of value.messages) {
    need(object(row)); keys(row, ['id','role','text','details','images','media','referenceMode','steps','results','kind','time','agentRunId','questionHistory','interrupted']); id(row.id); need(!seen.has(row.id)); seen.add(row.id); need(row.role === 'user' || row.role === 'assistant'); text(row.text); safe(row.text); need(Number.isSafeInteger(row.time) && Number(row.time) >= 0);
    if (row.details !== undefined) { text(row.details); safe(row.details); need(row.role === 'assistant'); }
    if (row.agentRunId !== undefined) id(row.agentRunId);
    if (row.referenceMode !== undefined) need(['auto','none'].includes(String(row.referenceMode)));
    if (row.kind !== undefined) need(['chat','agent','edit'].includes(String(row.kind)));
    if (row.interrupted !== undefined) need(row.interrupted === true && row.role === 'assistant');
    if (row.questionHistory !== undefined) { text(row.questionHistory); safe(row.questionHistory); need(row.role === 'assistant'); }
    if (row.images !== undefined) { need(Array.isArray(row.images)); row.images.forEach(media); }
    if (row.media !== undefined) {
      need(Array.isArray(row.media) && row.media.length <= 3); const sources = new Set<string>();
      for (const item of row.media) {
        need(object(item)); keys(item, ['kind', 'src', 'name', 'dur']); need(item.kind === 'video'); media(item.src); need(!/^(?:blob:|data:)/i.test(String(item.src))); text(item.name); safe(item.name); need(!sources.has(String(item.src))); sources.add(String(item.src));
        if (item.dur !== undefined) need(typeof item.dur === 'number' && Number.isFinite(item.dur) && item.dur >= 0);
      }
    }
    if (row.results !== undefined) { need(Array.isArray(row.results)); for (const result of row.results) { need(object(result)); keys(result,['kind','src','prompt']); need(result.kind === 'image' || result.kind === 'video'); media(result.src); if (result.prompt !== undefined) { text(result.prompt); safe(result.prompt); } } }
    if (row.steps !== undefined) { need(Array.isArray(row.steps)); const steps = new Set<string>(); for (const step of row.steps) { need(object(step)); keys(step,['id','kind','text','status']); id(step.id); need(!steps.has(step.id)); steps.add(step.id); need(['search','ask','image','video','tool'].includes(String(step.kind))); text(step.text); safe(step.text); need(['running','done','error'].includes(String(step.status))); } }
  }
  return structuredClone(value) as RecordV1;
}
function freeze(source: Source): RecordV1 {
  const latest = source.running ? [...source.messages].reverse().find(m => m.role === 'assistant')?.id : undefined;
  const messages: Message[] = source.messages.map(m => {
    const row: Message = { id: m.id, role: m.role, text: m.text, time: m.time };
    if (m.details !== undefined) row.details = m.details;
    if (m.agentRunId !== undefined) row.agentRunId = m.agentRunId;
    if (m.images !== undefined) row.images = [...m.images];
    if (m.media !== undefined) row.media = m.media.map(({kind, src, name, dur}) => ({kind, src, name, ...(dur === undefined ? {} : {dur})}));
    if (m.referenceMode !== undefined) row.referenceMode = m.referenceMode;
    if (m.kind !== undefined) row.kind = m.kind;
    if (m.results !== undefined) row.results = m.results.map(({kind,src,prompt}) => ({kind,src,...(prompt === undefined ? {} : {prompt})}));
    if (m.steps !== undefined) row.steps = m.steps.filter(s => s.kind !== 'think').map(({id,kind,text,status}) => ({id,kind,text,status}));
    if (m.question) row.questionHistory = `【${m.question.answer === undefined ? '上次确认未完成，须重新确认' : '历史回答，仅供回顾，不构成本轮授权'}】\n${m.question.text}\n${m.question.options.join(' / ')}${m.question.answer === undefined ? '' : '\n当时回答：' + m.question.answer}`;
    if (m.id === latest) row.interrupted = true;
    return row;
  });
  return validate({ schemaVersion: 1, conversationId: source.conversationId, messages, summary: source.summary, summaryUpto: source.summaryUpto });
}
function restore(record: RecordV1): Source {
  return { conversationId: record.conversationId, summary: record.summary, summaryUpto: record.summaryUpto, running: false,
    messages: record.messages.map(({questionHistory,interrupted,...row}) => ({...row,
      text: [row.text,questionHistory,interrupted ? INTERRUPTED : undefined].filter(Boolean).join('\n\n'),
      ...(row.steps ? {steps: row.steps.map((step): AgentStep => step.status === 'running' ? {...step,status:'error',text:step.text + '（上次执行已中断）'} : step)} : {}),
      ...(row.results ? {results: row.results as AgentResult[]} : {}),
    })),
  };
}

type JournalLocation = { file: string; check: () => void };

/** 只管理本地对话快照。共享串行队列隔离HMR旧实例，不恢复工具/确认/执行句柄。 */
export function createAgentConversationJournal(read: () => Source, report: (error?: string) => void, location?: JournalLocation) {
  const file = location?.file ?? FILE;
  const key = location ? Symbol.for(`momo.agent-conversation-journal.${file}`) : slotKey;
  const owner = {};
  const allSlots = slots as typeof globalThis & Record<symbol, Slot | undefined>;
  const slot: Slot = allSlots[key] ?? { owner, chain: Promise.resolve() };
  allSlots[key] = slot; slot.owner = owner;
  let ready = false, blocked = false, loading: Promise<Source | undefined> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  let maxWait: ReturnType<typeof setTimeout> | undefined;
  let persisted = '', revision = 0;
  const current = () => slot.owner === owner;
  const fail = (cause?: unknown) => {
    const reason = cause === undefined ? '' : compactError(cause instanceof Error ? cause.message : String(cause));
    const message = reason && !reason.startsWith(ERROR) ? `${ERROR} 原因：${reason}` : reason || ERROR;
    report(message); return Error(message);
  };
  const capture = () => { const s = read(); slot.source = {conversationId:s.conversationId,messages:s.messages,summary:s.summary,summaryUpto:s.summaryUpto,running:s.running}; };
  async function load(): Promise<Source | undefined> {
    if (loading) return loading;
    loading = (async () => {
      await slot.chain;
      location?.check();
      const loaded = await loadJSONChecked<unknown>(file,KEY);
      location?.check();
      if (!current()) return;
      if (!loaded.ok) { blocked = true; throw fail(); }
      const record = loaded.value === null ? undefined : validate(loaded.value);
      persisted = record ? JSON.stringify(record) : '';
      // HMR之前尚未debounce落盘的有效内存优先；坏磁盘仍不能被它覆盖。
      const chosen = slot.source ? freeze(slot.source) : record;
      return chosen ? restore(chosen) : undefined;
    })().catch(() => { if (current()) { blocked = true; report(ERROR); } return undefined; }).finally(() => { ready = true; });
    return loading;
  }
  async function flush(followLatest = true): Promise<void> {
    if (!current()) throw fail();
    if (timer) { clearTimeout(timer); timer = undefined; }
    if (maxWait) { clearTimeout(maxWait); maxWait = undefined; }
    await load();
    if (!current() || blocked) throw fail();
    capture();
    let record: RecordV1;
    try { record = freeze(slot.source!); } catch { throw fail(); }
    const signature = JSON.stringify(record), mine = revision;
    const pending = slot.chain.then(async () => {
      if (!current()) throw fail();
      if (mine !== revision) return;
      location?.check();
      if (signature !== persisted) { await saveJSON(file,KEY,record,{throwOnError:true}); persisted = signature; }
      if (current()) report(undefined);
    });
    slot.chain = pending.catch(() => {});
    try { await pending; } catch (cause) { throw fail(cause); }
    if (!current()) throw fail();
    if (followLatest && mine !== revision) await flush();
  }
  function changed() {
    if (!current()) return;
    revision++; capture();
    if (timer) clearTimeout(timer);
    if (ready && !blocked) {
      // flush 已记录包含原因的保护错误，后台保存不得再用通用提示覆盖它。
      const save = () => { void flush(false).catch(() => {}); };
      timer = setTimeout(save,200);
      // 连续流式不能永远推迟检查点；上限计时只在第一条变更时启动。
      if (!maxWait) maxWait = setTimeout(save,1000);
    }
  }
  function dispose() {
    if (timer) clearTimeout(timer);
    if (maxWait) clearTimeout(maxWait);
    if (current()) {
      slot.owner = {};
      delete allSlots[key];
    }
  }
  return { current, load, flush, changed, dispose, failed: () => blocked, revision: () => revision };
}
