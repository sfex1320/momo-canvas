// 运行：node --experimental-strip-types src/core/skinTextureLocal.test.ts
// 纯逻辑与命令替身，不连接真实模型、不打开桌面或浏览器。
import {
  runSkinTextureRequest,
  skinTextureDefaultStrength,
  skinTextureLocal,
  skinTextureProgress,
  skinTextureStatus,
  validateSkinTextureParameters,
  validateSkinTexturePath,
  validateSkinTextureResult,
} from "./skinTextureLocal.ts";
import type { SkinTextureEvent, SkinTextureNativeRequest, SkinTextureNativeResult, SkinTextureProgress } from "./skinTextureLocal.ts";

let passed = 0;
function equal(name: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${name}：${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`);
  passed++;
}
function rejectsSync(name: string, run: () => unknown, message?: RegExp) {
  try { run(); } catch (error) {
    if (error instanceof Error && (!message || message.test(error.message))) { passed++; return; }
    throw error;
  }
  throw new Error(`${name}：未拒绝无效输入`);
}
async function rejects(name: string, run: () => Promise<unknown>, message?: RegExp) {
  try { await run(); } catch (error) {
    if (error instanceof Error && (!message || message.test(error.message))) { passed++; return error; }
    throw error;
  }
  throw new Error(`${name}：未拒绝无效输入`);
}

const baseResult = (): SkinTextureNativeResult => ({
  outPath: "G:/assets/skin-texture-1.png", width: 1024, height: 2048,
  applied: true, reason: "applied", faceCount: 1, skinPixels: 100,
  lumaHfRmsBefore: 1.2, lumaHfRmsAfter: 1.4, elapsedMs: 450,
  model: "4xFaceUpDAT_fp32_opset17.onnx", backend: "DirectML",
  timings: { detectionMs: 5, loadMs: 0, inferenceMs: 350, compositeMs: 90, writeMs: 5 },
});
const request: SkinTextureNativeRequest = {
  taskId: "skin_texture_test_1", basePath: "G:/assets/base.png", originalPath: "G:/assets/original.jpg",
  tier: "medium", strength: null, maskPath: null,
};

equal("默认强度对应评测", skinTextureDefaultStrength, 0.8);
equal("缺省强度交由原生档位常量", validateSkinTextureParameters("medium"), { tier: "medium", strength: null });
equal("保留轻档零强度", validateSkinTextureParameters("light", 0), { tier: "light", strength: 0 });
equal("保留强度上限", validateSkinTextureParameters("medium", 1), { tier: "medium", strength: 1 });
equal("不量化自定义强度", validateSkinTextureParameters("light", 0.73), { tier: "light", strength: 0.73 });
for (const strength of [-1, 1.01, NaN, Infinity, -Infinity, "0.8", null]) {
  rejectsSync(`拒绝无效强度 ${String(strength)}`, () => validateSkinTextureParameters("medium", strength), /0–1/);
}
for (const tier of ["strong", "", undefined, null, 1]) {
  rejectsSync(`拒绝无效档位 ${String(tier)}`, () => validateSkinTextureParameters(tier), /档位/);
}

equal("本地路径含中文", validateSkinTexturePath("G:/资产/底图.png"), "G:/资产/底图.png");
equal("规范化原生扩展盘符路径", validateSkinTexturePath("\\\\?\\G:\\assets\\base.png"), "G:\\assets\\base.png");
for (const path of [null, "", "../x.png", "G:relative.png", "\\\\server\\share\\x.png", "//server/share/x.png", "G:/a/../x.png", "G:/a/./x.png", "G:/x.png:secret", "G://server/x.png", "G:/x\0.png", "https://example.com/x.png"]) {
  rejectsSync(`拒绝非本地或不安全路径 ${String(path)}`, () => validateSkinTexturePath(path));
}

for (const [reason, expected] of [
  ["applied", "已补充中档皮肤细纹"], ["no-face", "未检测到人脸，已保留底图"],
  ["empty-mask", "没有可处理的皮肤区域，已保留底图"], ["misaligned", "原图与底图人脸未对齐，已保留底图"],
  ["zero-strength", "皮肤纹理强度为零，已保留底图"],
] as const) equal(`状态 ${reason}`, skinTextureStatus(reason, "medium"), expected);
equal("轻档状态", skinTextureStatus("applied", "light"), "已补充轻档皮肤细纹");

equal("合法原生结果", validateSkinTextureResult(baseResult()), baseResult());
equal("支持 16K 元数据且不解码整图", validateSkinTextureResult({ ...baseResult(), width: 8791, height: 15360 }).height, 15360);
equal("接收未应用状态", validateSkinTextureResult({ ...baseResult(), applied: false, reason: "no-face", faceCount: 0, skinPixels: 0 }).reason, "no-face");
for (const patch of [
  { width: 0 }, { height: 40000 }, { width: 32768, height: 32768 }, { width: 1.5 },
  { faceCount: 65 }, { faceCount: -1 }, { skinPixels: -1 }, { skinPixels: 3_000_000 },
  { applied: false }, { applied: true, reason: "no-face", faceCount: 0 },
  { reason: "unknown" }, { faceCount: 0 }, { skinPixels: 0 },
  { lumaHfRmsBefore: NaN }, { elapsedMs: Infinity }, { outPath: "https://bad/x.png" },
  { timings: { ...baseResult().timings, writeMs: -1 } }, { timings: null },
]) rejectsSync(`拒绝无效原生结果 ${JSON.stringify(patch)}`, () => validateSkinTextureResult({ ...baseResult(), ...patch }));
rejectsSync("空原生结果", () => validateSkinTextureResult(null));

equal("阶段进度", skinTextureProgress({ kind: "stage", data: { stage: "补充细纹", pct: 0.653 } }, "准备"), { stage: "补充细纹", percent: 65 });
equal("进度沿用阶段且封顶", skinTextureProgress({ kind: "progress", data: { pct: 2 } }, "推理"), { stage: "推理", percent: 100 });
equal("进度下限", skinTextureProgress({ kind: "progress", data: { pct: -1 } }, "推理").percent, 0);
equal("无效进度", skinTextureProgress({ kind: "progress", data: { pct: NaN } }, "推理").percent, 0);

await rejects("浏览器/Node 明确仅桌面版", () => skinTextureLocal(request.basePath, request.originalPath, "medium"), /仅桌面版/);

const calls: Array<{ command: string; args: Record<string, unknown> }> = [];
let channel = { onmessage: (_event: SkinTextureEvent) => {} };
const progress: SkinTextureProgress[] = [];
const completedSignal = new AbortController();
const result = await runSkinTextureRequest(request, {
  channel: () => channel,
  invoke: async (command, args) => {
    calls.push({ command, args });
    channel.onmessage({ kind: "stage", data: { stage: "纹理推理", pct: 0.4 } });
    channel.onmessage({ kind: "progress", data: { pct: 0.9 } });
    return baseResult();
  },
  assetUrl: (path) => `asset:${path}`,
}, { signal: completedSignal.signal, onProgress: (p) => progress.push(p) });
equal("原生命令", calls[0].command, "skin_texture_run");
equal("图片只传路径", [calls[0].args.basePath, calls[0].args.originalPath, calls[0].args.inputBytes], [request.basePath, request.originalPath, undefined]);
equal("缺省强度/蒙版保持 null", [calls[0].args.strength, calls[0].args.maskPath], [null, null]);
equal("结果含资产地址与状态", [result.url, result.status], [`asset:${baseResult().outPath}`, "已补充中档皮肤细纹"]);
equal("阶段与进度联动", progress, [{ stage: "纹理推理", percent: 40 }, { stage: "纹理推理", percent: 90 }]);
channel.onmessage({ kind: "progress", data: { pct: 1 } });
completedSignal.abort();
equal("完成后清理取消与迟到进度", [calls.length, progress.length], [1, 2]);

const abort = new AbortController();
const abortCalls: string[] = [];
const discarded: string[] = [];
let finish: ((value: unknown) => void) | undefined;
channel = { onmessage: (_event: SkinTextureEvent) => {} };
const cancelled = runSkinTextureRequest({ ...request, taskId: "cancel_test" }, {
  channel: () => channel,
  invoke: async (command) => {
    abortCalls.push(command);
    if (command === "skin_texture_cancel") return;
    return await new Promise((resolve) => { finish = resolve; });
  },
  assetUrl: (path) => path,
  discardResult: async result => { discarded.push(result.outPath); },
}, { signal: abort.signal });
abort.abort();
finish!(baseResult());
const cancelledError = await rejects("运行中取消拒收迟到成功", () => cancelled);
equal("取消类型", cancelledError.name, "AbortError");
equal("只取消本任务一次", abortCalls, ["skin_texture_run", "skin_texture_cancel"]);
equal("清理取消后才返回的新成品", discarded, [baseResult().outPath]);

let beforeCalls = 0;
await rejects("提前取消不提交原生任务", () => runSkinTextureRequest(request, {
  channel: () => { beforeCalls++; return channel; }, invoke: async () => { beforeCalls++; }, assetUrl: (path) => path,
}, { signal: abort.signal }));
equal("提前取消没有构造通道或调用命令", beforeCalls, 0);

const failedSignal = new AbortController();
const failedCalls: string[] = [];
await rejects("原生字符串转 Error", () => runSkinTextureRequest(request, {
  channel: () => channel,
  invoke: async (command) => { failedCalls.push(command); throw "FaceUpDAT 模型校验失败"; },
  assetUrl: (path) => path,
}, { signal: failedSignal.signal }), /模型校验失败/);
failedSignal.abort();
equal("失败后清理取消监听", failedCalls, ["skin_texture_run"]);

const noOp = await runSkinTextureRequest(request, {
  channel: () => channel,
  invoke: async () => ({ ...baseResult(), outPath: request.basePath, applied: false, reason: "empty-mask", skinPixels: 0 }),
  assetUrl: (path) => path,
});
equal("跳过仍返回底图与明确状态", [noOp.outPath, noOp.applied, noOp.status], [request.basePath, false, "没有可处理的皮肤区域，已保留底图"]);
console.log(`皮肤纹理 TS：${passed} 项通过（纯逻辑与命令替身，未执行真实模型推理）`);
