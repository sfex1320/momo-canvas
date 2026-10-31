import { loadJSONChecked, saveJSON } from '../persist';
import { isTauri } from '../utils';
import { createAgentModelAdmissionCoordinator } from './modelAdmission';
const FILE = 'agent-model-admission.json';
type NativePort = { file: string; fs: typeof import('@tauri-apps/plugin-fs') };
let nativePort: Promise<NativePort> | undefined, nativeBytes: Uint8Array | null | undefined;
const sameBytes = (a: Uint8Array | null, b: Uint8Array | null) => a === null || b === null ? a === b : a.length === b.length && a.every((v, i) => v === b[i]);
const native = () => nativePort ??= (async () => {
    const [{ appDataDir, join }, fs] = await Promise.all([import('@tauri-apps/api/path'), import('@tauri-apps/plugin-fs')]);
    return { file: await join(await appDataDir(), FILE), fs };
})();
/** 专用文件只走fs，避免plugin-store的load失败注册空cache及Exit隐式save。 */
async function readNative(port: NativePort): Promise<Uint8Array | null> {
    if (!await port.fs.exists(port.file)) return null;
    const before = await port.fs.stat(port.file);
    // 兼容原plugin pretty JSON；ledger本体仍由kernel按2MiB/128key校验。
    if (!before.isFile || before.isSymlink || !Number.isSafeInteger(before.size) || before.size < 1 || before.size > 4 * 1024 * 1024) throw Error('模型准入文件类型或大小无效，保留原文件');
    const bytes = await port.fs.readFile(port.file), after = await port.fs.stat(port.file);
    if (!after.isFile || after.isSymlink || before.size !== bytes.byteLength || after.size !== before.size || after.mtime?.getTime() !== before.mtime?.getTime()) throw Error('模型准入文件读取期间变化，保留待核');
    return bytes;
}
/** 单JS宿主唯一实例；不声称跨应用进程文件锁。缺省未启用时不加载或创建文件。 */
export const agentModelAdmission = createAgentModelAdmissionCoordinator({
    load: async () => {
        if (isTauri) {
            const bytes = await readNative(await native());
            if (bytes === null) { nativeBytes = null; return null; }
            const book: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            if (!book || typeof book !== 'object' || Array.isArray(book) || Object.keys(book).length !== 1 || !Object.prototype.hasOwnProperty.call(book, 'v1') || !(book as { v1?: unknown }).v1) throw Error('已有模型准入文件缺少唯一v1账本，保留原文件');
            nativeBytes = bytes;
            return (book as { v1: unknown }).v1;
        }
        const r = await loadJSONChecked<unknown>(FILE, 'v1');
        if (!r.ok) throw Error(`模型准入读取失败：${r.reason}；保留原文件`);
        return r.value;
    },
    save: async ledger => {
        if (!isTauri) return saveJSON(FILE, 'v1', ledger, { throwOnError: true });
        if (nativeBytes === undefined) throw Error('模型准入原文件尚未完整只读加载，禁止保存');
        const port = await native(), current = await readNative(port);
        if (!sameBytes(current, nativeBytes)) throw Error('模型准入原文件已变化，禁止覆盖或重置');
        const payload = new TextEncoder().encode(JSON.stringify({ v1: ledger }));
        // 首建用OS createNew，exists的false也可能是IO不可见；旧书则禁止重建。
        await port.fs.writeFile(port.file, payload, nativeBytes === null ? { createNew: true } : { create: false });
        if (!sameBytes(await readNative(port), payload)) throw Error('模型准入写入回读不完整，保留未知占位');
        nativeBytes = payload;
    },
    id: () => crypto.randomUUID(),
    clock: { wall: () => Date.now(), mono: () => performance.now(), wait: (ms, signal) => new Promise<void>((resolve, reject) => {
            signal.throwIfAborted();
            const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(signal.reason); };
            const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
            signal.addEventListener('abort', stop, { once: true });
        }) },
});
