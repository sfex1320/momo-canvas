import type { AgentModelAdmissionPolicy, AgentAdmissionIdentity, AgentAdmissionOwner, AgentAdmissionLease, AgentAdmissionLedger } from '../types';
export type AgentAdmissionRequest = {
    identity: AgentAdmissionIdentity;
    owner: AgentAdmissionOwner;
    intervalMs: number;
    deadlineAt: number;
};
export type AgentAdmissionDecision = {
    kind: 'acquired';
    lease: AgentAdmissionLease;
} | {
    kind: 'waiting';
    notBefore?: number;
    reason: string;
};
export type AgentAdmissionPorts = {
    load: () => Promise<unknown>;
    save: (ledger: AgentAdmissionLedger) => Promise<void>;
    clock: {
        wall: () => number;
        mono: () => number;
        wait: (ms: number, signal: AbortSignal) => Promise<void>;
    };
    id: () => string;
};
const fail = (s: string): never => { throw Error(`模型准入：${s}`); }, MAX_KEYS = 128;
const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, value]) => [k, ordered(value)])) : v;
const stable = (v: unknown) => JSON.stringify(ordered(v));
const text = (s: unknown, max = 512): s is string => typeof s === 'string' && !!s.trim() && s.length <= max && !/[\u0000-\u001f]/.test(s);
export function agentModelAdmissionPolicy(interval: unknown): AgentModelAdmissionPolicy | undefined {
    if (interval === undefined || interval === 0)
        return undefined;
    if (!Number.isSafeInteger(interval) || Number(interval) < 1 || Number(interval) > 600000)
        fail('本轮间隔必须为0至600000的整数毫秒');
    return { schemaVersion: 1, source: 'ui-round', intervalMs: Number(interval) };
}
export function validateAgentModelAdmissionPolicy(value: unknown): asserts value is AgentModelAdmissionPolicy {
    const p = value as AgentModelAdmissionPolicy;
    if (!p || p.schemaVersion !== 1 || p.source !== 'ui-round' || stable(Object.keys(p).sort()) !== stable(['intervalMs', 'schemaVersion', 'source']) || !agentModelAdmissionPolicy(p.intervalMs))
        fail('本轮政策快照无效');
}
function keys(value: object, allowed: string[]) { return Object.keys(value).every(k => allowed.includes(k)); }
function identity(i: AgentAdmissionIdentity) { if (!i || !keys(i, ['key', 'kind', 'role', 'protocol', 'configFingerprint', 'resource']) || !text(i.key) || !['model', 'comfy-queue'].includes(i.kind) || !text(i.role, 32) || !text(i.protocol, 64) || !text(i.configFingerprint, 256) || !text(i.resource, 512) || i.kind === 'model' && !i.key.includes('::') || i.kind === 'comfy-queue' && (!i.key.startsWith('comfy-host:') || /[?#@]/.test(i.key)))
    fail('缺少真实稳定模型/队列身份'); }
function owner(o: AgentAdmissionOwner) { if (!o || !keys(o, ['runId', 'boardId', 'revision', 'stage', 'taskId', 'intentId']) || ![o.runId, o.boardId].every(s => text(s, 128)) || !Number.isSafeInteger(o.revision) || o.revision < 1 || !['planning', 'generate', 'review'].includes(o.stage) || o.taskId !== undefined && !text(o.taskId, 128) || o.intentId !== undefined && !text(o.intentId, 128))
    fail('owner归属无效'); }
export function validateAgentAdmissionLedger(value: unknown): asserts value is AgentAdmissionLedger {
    const l = value as AgentAdmissionLedger;
    if (!l || !keys(l, ['schemaVersion', 'observedAt', 'entries']) || l.schemaVersion !== 1 || !Number.isFinite(l.observedAt) || l.observedAt < 0 || !Array.isArray(l.entries) || l.entries.length > MAX_KEYS)
        fail('账本格式/数量无效，保留原文件');
    let bytes: string;
    try {
        bytes = JSON.stringify(l);
    }
    catch {
        fail('账本不是可持久化数据');
    }
    if (new TextEncoder().encode(bytes!).byteLength > 2 * 1024 * 1024)
        fail('账本超过2MiB，不淘汰未知占位');
    const identities = new Set<string>(), leaseIds = new Set<string>();
    for (const e of l.entries) {
        if (!e || !keys(e, ['identity', 'intervalMs', 'notBefore', 'lastTerminalAt', 'lease']))
            fail('条目字段无效');
        identity(e.identity);
        if (identities.has(e.identity.key))
            fail('key重复');
        identities.add(e.identity.key);
        if (!Number.isSafeInteger(e.intervalMs) || e.intervalMs < 0 || e.intervalMs > 600000 || !Number.isFinite(e.notBefore) || e.notBefore < 0 || e.lastTerminalAt !== undefined && (!Number.isFinite(e.lastTerminalAt) || e.lastTerminalAt < 0))
            fail('冷却边界无效');
        if (e.lease) {
            const s = e.lease;
            owner(s.owner);
            identity(s.identity);
            if (!keys(s, ['id', 'identity', 'owner', 'intervalMs', 'reservedAt', 'deadlineAt', 'phase']) || leaseIds.has(s.id) || !text(s.id, 128) || stable(s.identity) !== stable(e.identity) || !['reserved', 'intent', 'unknown'].includes(s.phase) || s.phase === 'intent' && !s.owner.intentId || !Number.isFinite(s.reservedAt) || s.reservedAt < 0 || !Number.isFinite(s.deadlineAt) || s.deadlineAt <= s.reservedAt || !Number.isSafeInteger(s.intervalMs) || s.intervalMs < 1 || s.intervalMs > 600000)
                fail('lease凭证无效');
            leaseIds.add(s.id);
        }
    }
}
/** 一个实例共享全部opt-in run；保存前占位，保存失败后仍保守持有，绝不从空库继续。 */
export function createAgentModelAdmissionCoordinator(ports: AgentAdmissionPorts) {
    let ledger: AgentAdmissionLedger | undefined, loading: Promise<void> | undefined, chain: Promise<unknown> = Promise.resolve(), clockError: string | undefined, lastWall = 0, lastMono = 0;
    const issued = new Set<string>(), coldSince = new Map<string, number>(), coldMono = new Map<string, number>(), terminalMono = new Map<string, number>(), tainted = new Set<string>(), listeners = new Set<() => void>();
    function now() { const wall = ports.clock.wall(), mono = ports.clock.mono(); if (!Number.isFinite(wall) || !Number.isFinite(mono) || wall < 0 || mono < 0 || clockError)
        fail(clockError ?? '时钟无效'); if (lastWall && (wall < lastWall || mono < lastMono || Math.abs((wall - lastWall) - (mono - lastMono)) > 1000)) {
        clockError = '系统时钟异常，保留准入占位并待核对';
        fail(clockError);
    } lastWall = wall; lastMono = mono; return wall; }
    async function load() { return loading ??= (async () => { const raw = await ports.load(), wall = now(); if (raw === null) {
        ledger = { schemaVersion: 1, observedAt: wall, entries: [] };
        return;
    } validateAgentAdmissionLedger(raw); ledger = structuredClone(raw); if (wall < ledger.observedAt) {
        clockError = '冷恢复时钟倒退，不能放行';
        fail(clockError);
    }
    // 本宿主重新建立完整冷却下界；不把跨进程performance.now伪装成连续时间。
    const loadedAt = now(), loadedMono = lastMono;
    for (const e of ledger.entries) if (e.lastTerminalAt !== undefined && !e.lease) {
        coldSince.set(e.identity.key, loadedAt);
        coldMono.set(e.identity.key, loadedMono);
    } })(); }
    async function serial<T>(fn: () => Promise<T>) { const result = chain.catch(() => { }).then(async () => { await load(); return fn(); }); chain = result; return result; }
    async function commit(next: AgentAdmissionLedger, key: string) {
        validateAgentAdmissionLedger(next);
        const previous = ledger!, payload = structuredClone(next), frozen = stable(payload);
        tainted.add(key);
        try {
            await ports.save(payload);
            now();
            if (stable(payload) !== frozen)
                fail('保存端改写凭证');
            ledger = next;
            tainted.delete(key);
            for (const wake of listeners)
                wake();
        }
        catch (error) {
            // 主写可能已成功而Promise失败；保留尝试写入的占位，后续其他key保存也不能抹除。
            const attempted = next.entries.find(e => e.identity.key === key), prior = previous.entries.find(e => e.identity.key === key), uncertain = attempted?.lease ?? prior?.lease;
            ledger = { ...next, entries: next.entries.map(e => e.identity.key === key && uncertain ? { ...e, lease: { ...uncertain, phase: 'unknown' } } : e) };
            throw error;
        }
    }
    const find = (s: AgentAdmissionLease) => { const e = ledger!.entries.find(e => e.identity.key === s.identity.key); if (!e?.lease || e.lease.id !== s.id || stable(e.lease.owner) !== stable(s.owner) || stable(e.lease.identity) !== stable(s.identity) || e.lease.intervalMs !== s.intervalMs || e.lease.reservedAt !== s.reservedAt || e.lease.deadlineAt !== s.deadlineAt)
        fail('lease已变化或不属于原owner'); return e!; };
    return {
        async tryAcquire(request: AgentAdmissionRequest, signal: AbortSignal): Promise<AgentAdmissionDecision> {
            return serial(async () => {
                signal.throwIfAborted();
                const at = now();
                identity(request.identity);
                owner(request.owner);
                if (!agentModelAdmissionPolicy(request.intervalMs) || !Number.isFinite(request.deadlineAt) || request.deadlineAt <= at)
                    fail('原deadline已到，不建立新意图');
                const old = ledger!.entries.find(e => e.identity.key === request.identity.key);
                if (tainted.has(request.identity.key) || old?.lease)
                    return { kind: 'waiting', reason: '原lease在途或未知，保留占位并等待核对' };
                const eligible = Math.max(old?.notBefore ?? 0, old?.lastTerminalAt === undefined ? 0 : old.lastTerminalAt + Math.max(old.intervalMs, request.intervalMs), coldSince.has(request.identity.key) ? coldSince.get(request.identity.key)! + Math.max(old?.intervalMs ?? 0, request.intervalMs) : 0);
                const required = Math.max(old?.intervalMs ?? 0, request.intervalMs);
                const monoEligible = Math.max(terminalMono.has(request.identity.key) ? terminalMono.get(request.identity.key)! + required : 0, coldMono.has(request.identity.key) ? coldMono.get(request.identity.key)! + required : 0);
                // 小于时钟异常阈值的前跳也不能缩短毫秒级间隔；wall与本宿主mono必须同时过闸。
                if (at < eligible || lastMono < monoEligible)
                    return { kind: 'waiting', notBefore: Math.max(eligible, at + Math.max(0, monoEligible - lastMono)), reason: '等待同一模型前次终态后的本轮间隔' };
                if (!old && ledger!.entries.length >= MAX_KEYS)
                    fail('准入key达到128项，不淘汰未知记录');
                const lease: AgentAdmissionLease = { id: ports.id(), identity: structuredClone(request.identity), owner: structuredClone(request.owner), intervalMs: request.intervalMs, reservedAt: at, deadlineAt: request.deadlineAt, phase: 'reserved' };
                const row = { identity: lease.identity, intervalMs: old?.intervalMs ?? 0, notBefore: old?.notBefore ?? 0, ...(old?.lastTerminalAt !== undefined ? { lastTerminalAt: old.lastTerminalAt } : {}), lease };
                const next = { ...ledger!, observedAt: at, entries: old ? ledger!.entries.map(e => e === old ? row : e) : [...ledger!.entries, row] };
                await commit(next, lease.identity.key);
                issued.add(lease.id);
                if (signal.aborted) {
                    const clean = { ...next, observedAt: now(), entries: next.entries.map(e => e.lease?.id === lease.id ? { ...e, lease: undefined } : e) };
                    await commit(clean, lease.identity.key);
                    issued.delete(lease.id);
                    signal.throwIfAborted();
                }
                return { kind: 'acquired', lease: structuredClone(lease) };
            });
        },
        async intent(lease: AgentAdmissionLease, intentId: string) { await serial(async () => { const e = find(lease); if (tainted.has(lease.identity.key) || !issued.has(lease.id) || e.lease!.phase !== 'reserved' || !text(intentId, 128))
            fail('不可发布新的提交意图'); const at = now(); if (at >= lease.deadlineAt)
            fail('原deadline已到'); const nextLease = { ...e.lease!, phase: 'intent' as const, owner: { ...lease.owner, intentId } }; await commit({ ...ledger!, observedAt: at, entries: ledger!.entries.map(x => x === e ? { ...x, lease: nextLease } : x) }, lease.identity.key); lease.owner.intentId = intentId; lease.phase = 'intent'; }); },
        async finish(lease: AgentAdmissionLease, outcome: 'terminal' | 'unknown' | 'unsubmitted') { await serial(async () => { const e = find(lease), at = now(), terminalAtMono = lastMono; if (outcome === 'unsubmitted' && (!issued.has(lease.id) || e.lease!.phase !== 'reserved' || tainted.has(lease.identity.key)))
            fail('不能把未知或旧意图当未提交释放'); if (outcome === 'terminal' && (!issued.has(lease.id) || tainted.has(lease.identity.key) || e.lease!.phase !== 'intent'))
            fail('缺本次已保存意图，不能结算终态'); const row = outcome === 'unknown' ? { ...e, lease: { ...e.lease!, phase: 'unknown' as const } } : outcome === 'unsubmitted' ? { ...e, lease: undefined } : { ...e, lease: undefined, lastTerminalAt: at, intervalMs: lease.intervalMs, notBefore: Math.max(e.notBefore, at + lease.intervalMs) }; await commit({ ...ledger!, observedAt: at, entries: ledger!.entries.map(x => x === e ? row : x) }, lease.identity.key);
            if (outcome === 'terminal') {
                terminalMono.set(lease.identity.key, terminalAtMono);
                coldSince.delete(lease.identity.key);coldMono.delete(lease.identity.key);
            }
            if (outcome !== 'unknown') issued.delete(lease.id); }); },
        /** 仅真人重新规划放弃纯规划文本；不当作未提交退款，不释放生成/审核占位。 */
        async abandonPlanning(lease: AgentAdmissionLease) { await serial(async () => {
            const e = find(lease), at = now(), mono = lastMono;
            if (tainted.has(lease.identity.key) || lease.owner.stage !== 'planning' || e.lease!.phase !== 'unknown') fail('只能显式放弃已中断的原规划占位');
            const row = { ...e, lease: undefined, lastTerminalAt: at, intervalMs: lease.intervalMs, notBefore: Math.max(e.notBefore, at + lease.intervalMs) };
            await commit({ ...ledger!, observedAt: at, entries: ledger!.entries.map(x => x === e ? row : x) }, lease.identity.key);
            terminalMono.set(lease.identity.key, mono); coldSince.delete(lease.identity.key); coldMono.delete(lease.identity.key); issued.delete(lease.id);
        }); },
        async wait(signal: AbortSignal, deadlineAt: number, notBefore?: number) { signal.throwIfAborted(); const at = now(); if (at >= deadlineAt)
            fail('达到原总时限，未建立新提交'); const ms = Math.max(1, Math.min(1000, deadlineAt - at, notBefore === undefined ? 1000 : Math.max(1, notBefore - at))); let wake!: () => void; const changed = new Promise<void>(resolve => { wake = resolve; listeners.add(wake); }); try {
            await Promise.race([ports.clock.wait(ms, signal), changed]);
            signal.throwIfAborted();
            now();
        }
        finally {
            listeners.delete(wake);
        } },
        async inspect() { return serial(async () => structuredClone(ledger!)); },
    };
}
