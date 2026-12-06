import { xfetch } from '../services/http';
import type { AgentSeedvrAvailability } from './derivedTask';

/** 只读本机探活；不启动服务、不清队列、不释放模型、不发生成请求。 */
export async function readAgentSeedvrAvailability(host: string, signal?: AbortSignal): Promise<AgentSeedvrAvailability> {
  try {
    const url = new URL(host);
    if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash) return { available: false, reason: '只允许用户已配置的本机 ComfyUI' };
    const base = host.replace(/\/+$/, '');
    const responses = await Promise.all([xfetch(`${base}/system_stats`, { signal }, { timeoutMs: 5000 }), xfetch(`${base}/queue`, { signal }, { timeoutMs: 5000 })]);
    signal?.throwIfAborted();
    if (responses.some(r => !r.ok)) return { available: false, reason: '本机 ComfyUI 离线或无法读取资源/队列' };
    const [stats, queue] = await Promise.all(responses.map(r => r.json()));
    if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) return { available: false, reason: '无法确认 ComfyUI 队列空闲' };
    if (queue.queue_running.length || queue.queue_pending.length) return { available: false, reason: 'ComfyUI 队列忙，请等待空闲' };
    if (!Array.isArray(stats.devices) || !stats.devices.some((d: { type?: string; vram_free?: number }) => d.type !== 'cpu' && typeof d.vram_free === 'number' && Number.isFinite(d.vram_free) && d.vram_free > 0)) return { available: false, reason: '未核实可用 GPU 显存' };
    return { available: true };
  } catch (e) { signal?.throwIfAborted(); return { available: false, reason: '本机 ComfyUI 离线或资源/队列读取失败' }; }
}

/** VOSR 除节点/权重外仍须核实队列与显存；只探活，不启动或改动 ComfyUI。 */
export async function readAgentVosrAvailability(host: string, signal?: AbortSignal): Promise<AgentSeedvrAvailability> {
  const status = await (await import('../enhanceVosr')).checkVosrAvailability({ host, signal, refresh: true });
  signal?.throwIfAborted();
  return status.ok ? readAgentSeedvrAvailability(status.host, signal) : { available: false, reason: status.message };
}
