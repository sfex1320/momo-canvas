/** 会话内显式请求作用域。只收紧上限并记录真实调用，不修改模型、账户或请求结果。 */
export type ModelRequestMetadata = { model: string; protocol: string; system?: string; messages: Array<{ role: string; text: string; imageCount: number }> };
export type ModelRequestRecord = ModelRequestMetadata & { id: string; startedAt: number; finishedAt?: number; status: "intent" | "received" | "unknown"; responseText?: string; error?: string };
type Scope = { maxCalls: number; records: ModelRequestRecord[]; inFlight: number; closed: boolean; assertCurrent: () => void; record: (records: readonly ModelRequestRecord[]) => void | Promise<void> };
let active: Scope | undefined;

/** 由本机协调方安装；模型动作协议无此入口。记录成功后才进入原服务请求。 */
export function installModelRequestScope(options: { maxCalls: number; assertCurrent: () => void; record: (records: readonly ModelRequestRecord[]) => void | Promise<void> }) {
  if (active || !Number.isInteger(options.maxCalls) || options.maxCalls < 1 || options.maxCalls > 120) throw Error("请求作用域已存在或上限无效");
  const scope: Scope = { ...options, records: [], inFlight: 0, closed: false }; active = scope;
  return {
    snapshot: () => structuredClone(scope.records),
    release() { if (scope.inFlight) throw Error("仍有原模型请求在途，不能清除作用域或计数"); if (active === scope) active = undefined; scope.closed = true; },
  };
}

export async function withModelRequestScope<T extends { text: string }>(metadata: ModelRequestMetadata, work: () => Promise<T>): Promise<T> {
  const scope = active; if (!scope) return work();
  scope.assertCurrent();
  if (scope.closed || scope.records.length >= scope.maxCalls) throw Error("达到本轮模型请求上限，未提交新请求");
  const record: ModelRequestRecord = { ...structuredClone(metadata), id: `model_request_${Date.now()}_${scope.records.length + 1}`, startedAt: Date.now(), status: "intent" };
  scope.records.push(record); scope.inFlight++;
  const persist = async () => { try { await scope.record(structuredClone(scope.records)); } catch (error) { scope.closed = true; throw Error(`调用意图或回执保存失败，已关闭本轮新请求：${String(error).slice(0,300)}`); } };
  try {
    await persist(); scope.assertCurrent();
    const result = await work();
    record.status = "received"; record.finishedAt = Date.now(); record.responseText = result.text;
    await persist(); return result;
  } catch (error) {
    if (record.status === "intent") { record.status = "unknown"; record.finishedAt = Date.now(); record.error = String(error).slice(0,1000); try { await persist(); } catch { /* 保留关闭状态与内存意图，不自动重试。 */ } }
    throw error;
  } finally { scope.inFlight--; }
}
