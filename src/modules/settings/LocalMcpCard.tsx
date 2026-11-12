import { useEffect, useState } from "react";
import { Switch } from "../../ui/kit";
import { SetCard, SetRow } from "./SetUI";
import { useSettings } from "../../core/stores/settingsStore";
import { localMcpConfigs, localMcpSetupPrompt, refreshLocalMcp, useLocalMcpRuntime } from "../../core/localMcp/runtime";
import { approveLocalTask, cancelLocalTask, useLocalMcpTasks } from "../../core/localMcp/tasks";
import { compactError } from "../../core/errorText";
import { SecHelp } from "./shared";
const STATUS = { awaiting_review: "待审阅", running: "运行中", done: "完成", error: "失败", cancelled: "已取消" };

function processingResultSummary(result: unknown) {
  if (!result || typeof result !== "object") return "";
  const value = result as Record<string, unknown>;
  if (!["enhanceLocal", "vectorize", "imageEdit", "videoEnhance"].includes(String(value.type))) return "";
  const dimensions = value.dimensions as { width?: number; height?: number } | undefined;
  return [value.type === "vectorize" ? "已生成 SVG 资产" : value.type === "imageEdit" ? "已完成图片编辑" : value.type === "videoEnhance" ? "已完成视频放大" : "已生成放大图片",
    dimensions?.width && dimensions.height ? `实际尺寸 ${dimensions.width}×${dimensions.height}` : "",
    typeof value.report === "string" ? value.report : ""].filter(Boolean).join(" · ");
}

export function LocalMcpCard() {
  const mcp = useSettings(s => s.settings.mcp), update = useSettings(s => s.update);
  const runtime = useLocalMcpRuntime(), tasks = useLocalMcpTasks(s => s.tasks);
  const [port, setPort] = useState(String(mcp.localServer.port)), [feedback, setFeedback] = useState("");
  useEffect(() => setPort(String(mcp.localServer.port)), [mcp.localServer.port]);
  const savePort = () => {
    const value = Number(port);
    if (!Number.isInteger(value) || value < 1024 || value > 65535) { setFeedback("端口应为 1024–65535 的整数"); return; }
    if (value !== mcp.localServer.port) update("mcp", { ...mcp, localServer: { ...mcp.localServer, port: value } });
    setFeedback("");
  };
  const copy = async (kind: "agent" | "zcode" | "codex") => {
    if (!runtime.info || runtime.state !== "running") return;
    try {
      await navigator.clipboard.writeText(kind === "agent" ? localMcpSetupPrompt(runtime.info) : localMcpConfigs(runtime.info)[kind]);
      setFeedback(kind === "agent" ? "已复制连接指令（包含本机连接密钥），粘贴给同一台电脑上的 Agent 即可请它添加连接。" : `已复制 ${kind === "zcode" ? "ZCode JSON" : "Codex TOML"} 配置（包含本机连接密钥）`);
    }
    catch (e) { setFeedback(`复制失败：${compactError(String((e as Error).message ?? e))}`); }
  };
  const run = async (id: string) => { try { await approveLocalTask(id); } catch (e) { setFeedback(compactError(String((e as Error).message ?? e))); } };
  const waiting = tasks.filter(t => t.status === "awaiting_review").length;
  const visibleTasks = [...tasks.filter(t => t.status === "awaiting_review" || t.status === "running"), ...tasks.filter(t => t.status !== "awaiting_review" && t.status !== "running").slice(0, 15)];
  const statusBadge = <span className={`set-badge ${runtime.state === "running" ? "ok" : runtime.state === "error" ? "warn" : "dim"}`}>{runtime.state === "running" ? `${runtime.info?.toolCount ?? 0} 个工具 · 已就绪` : runtime.state === "starting" ? "启动中" : runtime.state === "error" ? "启动失败" : runtime.state === "unavailable" ? "需桌面版" : "已关闭"}</span>;
  return <SetCard title="本机 MCP 服务" badge={statusBadge} className="local-mcp-card"
    desc="让同一台电脑上的外部 Agent 连接 MOMO：开启服务 → 复制连接指令 → 粘贴给 Agent。"
    help="开启后复制连接指令，交给同一台电脑上的 Agent 帮你添加 MCP；也可以在客户端的 MCP 设置里粘贴专用配置。若客户端需要刷新或重开会话，按其提示完成。独立连接密钥由软件填写，无需模型 API 密钥。支持本地放大、智能矢量、图片裁剪、改尺寸、切图、抠图和视频放大；抠图需本机 SAM，并使用识图对话模型计费；视频放大需本机 ComfyUI 和 SeedVR2。付费模型重绘需在 MOMO 内手动运行。写入和生成须在这里审阅，既有预算仍然生效；关闭会取消本轮外部任务，重启后不自动续跑。">
    <SetRow label="允许外部 Agent 连接">
      <Switch label="允许外部 Agent 连接" on={mcp.localServer.enabled} onChange={enabled => update("mcp", { ...mcp, localServer: { ...mcp.localServer, enabled } })} />
    </SetRow>
    <SetRow label="连接指令" desc="复制后粘贴给 Agent，它会自行添加连接">
      {runtime.state === "error" && <button className="btn sm" onClick={() => void refreshLocalMcp()}>重新启动</button>}
      <button className="btn sm primary" disabled={runtime.state !== "running"} onClick={() => void copy("agent")}>复制连接指令</button>
    </SetRow>
    {(runtime.error || feedback) && <p className="set-hint" role="status">{runtime.error ?? feedback}</p>}
    <details className="local-mcp-connection"><summary>专用配置与高级设置</summary>
      <SetRow label="客户端配置" desc="ZCode 粘贴 JSON；Codex 使用 TOML">
        <button className="btn sm" disabled={runtime.state !== "running"} onClick={() => void copy("zcode")}>复制 ZCode 配置</button>
        <button className="btn sm" disabled={runtime.state !== "running"} onClick={() => void copy("codex")}>复制 Codex 配置</button>
      </SetRow>
      <SetRow label="本机端口" desc={runtime.info?.url ?? `http://127.0.0.1:${mcp.localServer.port}/mcp`} help="修改端口会停止现有连接和外部任务，需要重新复制客户端配置。">
        <input aria-label="本机 MCP 端口" className="input sm" type="number" min={1024} max={65535} value={port} onChange={e => setPort(e.target.value)} onBlur={savePort} onKeyDown={e => { if (e.key === "Enter") savePort(); }} style={{ width: 120 }} />
      </SetRow>
    </details>
    <div className="local-mcp-tasks-h">
      <span>外部任务</span>
      {waiting ? <span className="set-badge warn">{waiting} 项待审</span> : null}
      <SecHelp>读取类请求直接返回；生成和写入须在这里审阅后执行。</SecHelp>
    </div>
    {!visibleTasks.length ? <p className="set-hint">暂无外部任务。</p> : null}
    {visibleTasks.map(task => <div className="local-mcp-task" key={task.taskId}>
      <div className="local-mcp-row"><strong>{task.title}</strong><span className={`set-badge ${task.status === "done" ? "ok" : task.status === "error" ? "warn" : "dim"}`}>{STATUS[task.status]}</span></div>
      <div className="set-hint">{task.review}</div><div className="set-hint">画布 {task.boardId}{task.projectId ? ` · 项目 ${task.projectId}` : ""}</div>
      {task.status === "done" && processingResultSummary(task.result) ? <div className="set-hint">{processingResultSummary(task.result)}</div> : null}
      <details><summary>查看任务参数</summary><pre>{JSON.stringify(task.args, null, 2)}</pre></details>
      {task.error && <div className="set-hint warn">{task.error}</div>}
      <div className="local-mcp-row">
        {task.status === "awaiting_review" && <button className="btn sm primary" disabled={runtime.state !== "running" || tasks.some(t => t.status === "running")} onClick={() => void run(task.taskId)}>审阅并执行</button>}
        {(task.status === "awaiting_review" || task.status === "running") && <button className="btn sm" onClick={() => cancelLocalTask(task.taskId)}>{task.status === "running" ? "停止本任务" : "拒绝"}</button>}
      </div>
    </div>)}
  </SetCard>;
}
