/** Tauri IPC 工作者：发布目录、领取短调用，长执行由本机会话任务管理。 */
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { isTauri } from "../utils";
import { useSettings } from "../stores/settingsStore";
import { compactError } from "../errorText";
import { LOCAL_MCP_TOOLS, handleLocalMcpTool } from "./tools";
import { cancelAllLocalTasks } from "./tasks";
import { ENHANCE_ENGINES, isEnhanceEngineRetired } from '../types';

export type LocalMcpInfo = { port: number; url: string; token: string; toolCount: number; workerReady: boolean };
type LocalCall = { id: string; name: string; arguments: unknown; expiresAt: number };
export const useLocalMcpRuntime = create<{ state: "off" | "starting" | "running" | "error" | "unavailable"; info?: LocalMcpInfo; error?: string }>(() => ({ state: isTauri ? "off" : "unavailable" }));
let initialized = false, generation = 0, timer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<void> = Promise.resolve(), unsubscribe: (() => void) | undefined;

function haltWorker() { generation++; if (timer) clearTimeout(timer); timer = undefined; cancelAllLocalTasks(); }
async function poll(epoch: number) {
  if (epoch !== generation) return;
  try {
    const calls = await invoke<LocalCall[]>("mcp_local_poll");
    if (epoch !== generation) return;
    for (const call of calls) {
      if (epoch !== generation) return;
      if (!Number.isFinite(call.expiresAt) || Date.now() >= call.expiresAt) throw Error("MCP 调用已过期，请客户端查询已有任务后再提交");
      const result = await handleLocalMcpTool(call.name, call.arguments);
      if (epoch !== generation) return;
      if (Date.now() >= call.expiresAt) throw Error("MCP 响应已过期，本轮外部任务已停止");
      const accepted = await invoke<boolean>("mcp_local_complete", { id: call.id, result });
      if (!accepted) throw Error("MCP 响应未被服务端接受，本轮外部任务已停止");
    }
    const info = await invoke<LocalMcpInfo | null>("mcp_local_status");
    if (epoch !== generation) return;
    if (!info) throw Error("本机 MCP 服务已停止");
    if (!info.workerReady) throw Error("本机 MCP 前端心跳已失效，本轮外部任务已停止");
    useLocalMcpRuntime.setState({ state: "running", info, error: undefined });
    timer = setTimeout(() => void poll(epoch), 350);
  } catch (e) {
    if (epoch !== generation) return;
    haltWorker(); useLocalMcpRuntime.setState({ state: "error", info: undefined, error: compactError(String((e as Error).message ?? e)) });
    // IPC 失联后不继续公开旧工具，也不自动恢复未完成任务。
    try { await invoke("mcp_local_stop"); } catch { /* 壳不可用时由进程退出清理 */ }
  }
}

export function refreshLocalMcp(): Promise<void> {
  if (!isTauri) { useLocalMcpRuntime.setState({ state: "unavailable", info: undefined }); return Promise.resolve(); }
  haltWorker(); const epoch = generation;
  chain = chain.catch(() => {}).then(async () => {
    if (epoch !== generation) return;
    const config = useSettings.getState().settings.mcp.localServer;
    try {
      useLocalMcpRuntime.setState({ state: config.enabled ? "starting" : "off", info: undefined, error: undefined });
      await invoke("mcp_local_stop");
      if (epoch !== generation || !config.enabled) return;
      const info = await invoke<LocalMcpInfo>("mcp_local_start", { port: config.port });
      if (epoch !== generation) { await invoke("mcp_local_stop"); return; }
      await invoke("mcp_local_publish", { tools: LOCAL_MCP_TOOLS });
      if (epoch !== generation) { await invoke("mcp_local_stop"); return; }
      useLocalMcpRuntime.setState({ state: "starting", info });
      void poll(epoch);
    } catch (e) {
      if (epoch === generation) {
        useLocalMcpRuntime.setState({ state: "error", info: undefined, error: compactError(String((e as Error).message ?? e)) });
        try { await invoke("mcp_local_stop"); } catch { /* 保留原始启动错误 */ }
      }
    }
  });
  return chain;
}
export function initLocalMcp() {
  if (initialized) return; initialized = true;
  let signature = JSON.stringify(useSettings.getState().settings.mcp.localServer);
  unsubscribe = useSettings.subscribe(s => {
    const next = JSON.stringify(s.settings.mcp.localServer);
    if (signature === next) return;
    signature = next; void refreshLocalMcp();
  });
  void refreshLocalMcp();
}
export function localMcpConfigs(info: LocalMcpInfo) {
  return {
    zcode: JSON.stringify({ mcpServers: { momo: { type: "http", url: info.url, headers: { Authorization: `Bearer ${info.token}` } } } }, null, 2),
    codex: `[mcp_servers.momo]\nurl = ${JSON.stringify(info.url)}\nhttp_headers = { Authorization = ${JSON.stringify(`Bearer ${info.token}`)} }\n`,
  };
}
/** 用户粘贴给本机 Agent 的安装说明；按客户端选用配置，不跨产品猜测配置路径。 */
export function localMcpSetupPrompt(info: LocalMcpInfo) {
  const configs = localMcpConfigs(info);
  return [
    "请帮我连接这台电脑上正在运行的 MOMO 智能画布 MCP 服务，服务器名称为 momo。",
    "请把对应配置合并到你当前客户端的 MCP 服务器配置，保留已有服务器和其他设置。若已有 momo 条目，请更新它，避免重复添加。",
    "下面包含本机连接密钥，只用于连接，不要写进聊天总结、运行日志或项目文件。请保留客户端原有的工具审批设置。",
    "ZCode：可在 MCP 设置的完整配置入口导入下方 JSON；如自行修改配置，请使用当前客户端实际的配置位置。其他支持此 JSON 结构的客户端也可选用。",
    "```json", configs.zcode, "```",
    "Codex：将下方 TOML 合并到用户级 ~/.codex/config.toml。不要把 JSON 和 TOML 两种配置都安装到同一个客户端。",
    "```toml", configs.codex.trimEnd(), "```",
    "添加后按客户端实际支持的方式重新加载 MCP；若需要我刷新或重开会话，请直接告诉我。若你无法管理自身 MCP 配置，请告诉我应在哪个 MCP 设置入口粘贴哪一段配置。",
    "配置好后，请调用 momo_workspace 验证连接，并告诉我当前画布名称和已加载的 MOMO 工具。若当前会话尚未加载该工具，请明确说明尚未验证连接成功。",
    "本次只连接和读取状态，不创建节点、不运行生成。后续生产任务通过 momo_submit_task 提交，由我在 MOMO 内审阅执行。",
    "可建立和运行本地放大（enhanceLocal）、智能矢量（vectorize）、图片编辑（imageEdit：裁剪、改尺寸、切图、抠图）及视频放大（videoEnhance），也支持原有生图、生视频和 ComfyUI。抠图需本机 SAM 并按识图对话模型计费；视频放大需本机 ComfyUI/SeedVR2。放大支持 " + ENHANCE_ENGINES.filter(engine => engine.value !== 'model' && !isEnhanceEngineRetired(engine.value)).map(engine => engine.value).join("、") + "（vosr（VOSR 超分）需要本机 ComfyUI 与插件权重）；付费方式需在 MOMO 内手动运行。结果可查询实际尺寸和检查状态。",
  ].join("\n\n");
}
if (import.meta.hot) import.meta.hot.dispose(() => {
  haltWorker(); unsubscribe?.(); initialized = false;
  if (isTauri) void invoke("mcp_local_stop").catch(() => {});
});
