import { useEffect, useState } from "react";
import { Field, Switch } from "../../ui/kit";
import { useSettings } from "../../core/stores/settingsStore";
import { localMcpConfigs, localMcpSetupPrompt, refreshLocalMcp, useLocalMcpRuntime } from "../../core/localMcp/runtime";
import { approveLocalTask, cancelLocalTask, useLocalMcpTasks } from "../../core/localMcp/tasks";
import { compactError } from "../../core/errorText";
import { SecHelp } from "./shared";
const STATUS = { awaiting_review: "待审阅", running: "运行中", done: "完成", error: "失败", cancelled: "已取消" };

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
  return <div className="set-card local-mcp-card">
    <div className="set-card-h">本机 MCP 服务<span className="sec-h-tail"><SecHelp>开启后复制连接指令，交给同一台电脑上的 Agent 帮你添加 MCP。也可以在客户端 MCP 设置粘贴专用配置。若客户端需要刷新或重开会话，按其提示完成。独立连接密钥由软件填写，无需模型 API 密钥。写入和生成在此审阅，既有预算仍生效。关闭会取消本轮外部任务，重启不自动续跑。</SecHelp></span></div>
    <div className="set-hint">开启服务 → 复制连接指令 → 粘贴给 Agent</div>
    <div className="local-mcp-row">
      <Switch label="允许外部 Agent 连接" on={mcp.localServer.enabled} onChange={enabled => update("mcp", { ...mcp, localServer: { ...mcp.localServer, enabled } })} />
      <span className="set-hint">允许外部 Agent 连接</span>
      <span className={`set-badge ${runtime.state === "running" ? "ok" : runtime.state === "error" ? "warn" : "dim"}`}>{runtime.state === "running" ? `${runtime.info?.toolCount ?? 0} 个工具 · 已就绪` : runtime.state === "starting" ? "启动中" : runtime.state === "error" ? "启动失败" : runtime.state === "unavailable" ? "桌面应用可用" : "已关闭"}</span>
    </div>
    <div className="local-mcp-row">
      <button className="btn sm primary" disabled={runtime.state !== "running"} onClick={() => void copy("agent")}>复制连接指令</button>
      {runtime.state === "error" && <button className="btn sm" onClick={() => void refreshLocalMcp()}>重新启动</button>}
    </div>
    {(runtime.error || feedback) && <div className="set-hint" role="status">{runtime.error ?? feedback}</div>}
    <details className="local-mcp-connection"><summary>专用配置与高级设置</summary>
      <div className="set-hint">ZCode 的 MCP 设置可直接粘贴 JSON；Codex 使用 TOML。导入后客户端会连接并加载工具。</div>
      <div className="local-mcp-row">
        <button className="btn sm" disabled={runtime.state !== "running"} onClick={() => void copy("zcode")}>复制 ZCode 配置</button>
        <button className="btn sm" disabled={runtime.state !== "running"} onClick={() => void copy("codex")}>复制 Codex 配置</button>
      </div>
      <Field label="本机端口" hint="修改端口会停止现有连接和外部任务，需要重新复制客户端配置。">
        <div className="local-mcp-row"><input aria-label="本机 MCP 端口" className="input sm" type="number" min={1024} max={65535} value={port} onChange={e => setPort(e.target.value)} onBlur={savePort} onKeyDown={e => { if (e.key === "Enter") savePort(); }} style={{ width: 120 }} /><span className="set-hint">{runtime.info?.url ?? `http://127.0.0.1:${mcp.localServer.port}/mcp`}</span></div>
      </Field>
    </details>
    <div className="set-hint">外部任务{waiting ? ` · ${waiting} 项待审` : ""}：读取直接返回，生成及写入须在下方审阅执行。</div>
    {visibleTasks.map(task => <div className="local-mcp-task" key={task.taskId}>
      <div className="local-mcp-row"><strong>{task.title}</strong><span className={`set-badge ${task.status === "done" ? "ok" : task.status === "error" ? "warn" : "dim"}`}>{STATUS[task.status]}</span></div>
      <div className="set-hint">{task.review}</div><div className="set-hint">画布 {task.boardId}{task.projectId ? ` · 项目 ${task.projectId}` : ""}</div>
      <details><summary>查看任务参数</summary><pre>{JSON.stringify(task.args, null, 2)}</pre></details>
      {task.error && <div className="set-hint warn">{task.error}</div>}
      <div className="local-mcp-row">
        {task.status === "awaiting_review" && <button className="btn sm primary" disabled={runtime.state !== "running" || tasks.some(t => t.status === "running")} onClick={() => void run(task.taskId)}>审阅并执行</button>}
        {(task.status === "awaiting_review" || task.status === "running") && <button className="btn sm" onClick={() => cancelLocalTask(task.taskId)}>{task.status === "running" ? "停止本任务" : "拒绝"}</button>}
      </div>
    </div>)}
  </div>;
}
