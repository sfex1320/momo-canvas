/**
 * 设置面板 · MCP 工具页 —— Streamable HTTP 服务器管理
 * 连接成功的服务器其工具自动注册进能力层（mcp__<服务器>__<工具>），
 * 创作助手的 tool 动作可直接调用。
 */
import { useState } from "react";
import { useSettings } from "../../../core/stores/settingsStore";
import { testMcpServer, useMcpStatus } from "../../../core/capability/mcp";
import { IcLink, IcCheck, IcClose, IcPlus, IcTrash, IcRefresh } from "../../../ui/icons";
import type { McpServerCfg } from "../../../core/types";
import { uid, errMsg } from "../../../core/utils";
import { SecHelp } from "../shared";
import { LocalMcpCard } from "../LocalMcpCard";
import { SetCard, SetPage } from "../SetUI";
import { getPlatformCapabilities } from "../../../platform/env";
import { LOCAL_MCP_HOSTS, type LocalMcpHost } from "../../../core/services/localMcpHosts";

export function McpTab() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const status = useMcpStatus((s) => s.byId);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authLine, setAuthLine] = useState("");
  const [busy, setBusy] = useState("");
  const [lastTest, setLastTest] = useState("");

  const servers = settings.mcp.servers;
  const patch = (next: McpServerCfg[]) => update("mcp", { ...settings.mcp, servers: next });
  const desktop = getPlatformCapabilities().nativeDesktopIntegrations;
  const addHost = (kind: LocalMcpHost) => {
    const host = LOCAL_MCP_HOSTS[kind];
    patch([...servers, { id: uid(6), localHost: kind, name: host.title, url: host.url, enabled: false }]);
    setLastTest(`已添加「${host.title}」。启动宿主后可测试连接并启用。`);
  };

  /** 「Authorization: Bearer xxx」单行鉴权头 → headers（写回时也渲染成单行） */
  const headerLine = (s: McpServerCfg) => {
    const e = Object.entries(s.headers ?? {})[0];
    return e ? `${e[0]}: ${e[1]}` : "";
  };
  const parseHeader = (line: string): Record<string, string> | undefined => {
    const t = line.trim();
    if (!t) return undefined;
    const i = t.indexOf(":");
    if (i <= 0) return undefined;
    return { [t.slice(0, i).trim()]: t.slice(i + 1).trim() };
  };

  const add = () => {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) {
      setLastTest("地址必须是 http(s):// 开头的 Streamable HTTP 端点");
      return;
    }
    patch([...servers, { id: uid(6), name: name.trim() || u.replace(/^https?:\/\//, "").slice(0, 24), url: u, enabled: true, headers: parseHeader(authLine) }]);
    setName("");
    setUrl("");
    setAuthLine("");
    setLastTest("");
  };

  const test = async (s: McpServerCfg) => {
    setBusy(s.id);
    setLastTest("");
    try {
      const r = await testMcpServer(s);
      setLastTest(r.ok ? `「${s.name}」连接成功，发现 ${r.toolCount} 个可用工具${s.enabled ? "" : "，启用后可在创作助手调用"}` : `「${s.name}」连接失败：${r.error}`);
    } catch (e) {
      setLastTest(`「${s.name}」连接失败：${errMsg(e)}`);
    } finally {
      setBusy("");
    }
  };

  return (
    <SetPage title="MCP 工具" desc="让外部 Agent 连接 MOMO，或为创作助手接入外部工具。">
      <LocalMcpCard />
      {desktop && <SetCard title="本机工具接入" desc="连接正在本机运行的工具宿主。创作助手会在调用前显示操作与参数。">
        <div className="mcp-add-fields">
          {(Object.keys(LOCAL_MCP_HOSTS) as LocalMcpHost[]).map(kind => <button className="btn sm" key={kind}
            disabled={servers.some(server => server.localHost === kind)} onClick={() => addHost(kind)}>
            <IcPlus size={13} />{LOCAL_MCP_HOSTS[kind].title}
          </button>)}
        </div>
      </SetCard>}
      <SetCard
        title="外部工具服务器"
        badge={<span className="set-badge dim">{servers.length} 个</span>}
        desc="接入外部 MCP 服务器后，创作助手即可调用它的工具。"
        help={<>填写 Streamable HTTP 端点。外部工具可能读取或操作对应的应用，请连接可信的宿主。鉴权头可填一行 Header。</>}
      >
        {servers.length ? (
          <div className="mcp-servers">
            {servers.map((s) => {
              const st = status[s.id];
              return (
                <div key={s.id} className="mcp-server">
                  <div className="mcp-server-main">
                    <input
                      className="input sm mcp-server-name"
                      aria-label="服务器名称"
                      value={s.name}
                      onChange={(e) => patch(servers.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))}
                    />
                    <input
                      className="input sm mcp-server-url"
                      aria-label="服务器地址"
                      value={s.url}
                      onChange={(e) => patch(servers.map((x) => (x.id === s.id ? { ...x, url: e.target.value.trim() } : x)))}
                    />
                    <span className={`set-badge ${st?.state === "connected" ? "ok" : st?.state === "error" ? "warn" : "dim"}`}>
                      {st?.state === "connected" ? `${st.toolCount} 个工具` : st?.state === "connecting" ? "连接中" : st?.state === "error" ? "离线" : "未连接"}
                    </span>
                    <button className="btn sm" disabled={busy === s.id} title="握手并拉取工具清单" onClick={() => void test(s)}>
                      <IcRefresh size={13} /> 测试
                    </button>
                    <button
                      className={`icon-btn ${s.enabled ? "on" : ""}`}
                      aria-label={s.enabled ? "停用服务器" : "启用服务器"}
                      title={s.enabled ? "停用（工具从能力目录移除）" : "启用"}
                      onClick={() => patch(servers.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))}
                    >
                      {s.enabled ? <IcCheck size={14} /> : <IcClose size={14} />}
                    </button>
                    <button className="icon-btn danger" aria-label="删除服务器" title="删除" onClick={() => patch(servers.filter((x) => x.id !== s.id))}>
                      <IcTrash size={14} />
                    </button>
                  </div>
                  <input
                    className="input sm"
                    aria-label="鉴权头"
                    placeholder="鉴权头（可选），如 Authorization: Bearer xxx"
                    value={headerLine(s)}
                    onChange={(e) => patch(servers.map((x) => (x.id === s.id ? { ...x, headers: parseHeader(e.target.value) } : x)))}
                  />
                  {s.localHost && <p className="set-hint">{LOCAL_MCP_HOSTS[s.localHost].title}，可用操作将在助手中确认。 <a href={LOCAL_MCP_HOSTS[s.localHost].source} target="_blank" rel="noreferrer">宿主说明</a></p>}
                  {st?.state === "error" ? <p className="set-hint warn">{(st.error ?? "").slice(0, 120)}</p> : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="set-hint">还没有服务器。在下方添加第一个，例如搜索类或知识库类 MCP。</p>
        )}
        <div className="mcp-add">
          <div className="mcp-add-h">
            添加服务器
            <SecHelp>保存后自动连接；修改地址或鉴权后点「测试」可立即重连，设置变更也会自动重连。</SecHelp>
          </div>
          <div className="mcp-add-fields">
            <input className="input sm" aria-label="新服务器名称" placeholder="名称（可省）" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="input sm" aria-label="新服务器地址" placeholder="https://example.com/mcp" value={url} onChange={(e) => setUrl(e.target.value)} />
            <input className="input sm" aria-label="新服务器鉴权头" placeholder="鉴权头（可选）" value={authLine} onChange={(e) => setAuthLine(e.target.value)} />
            <button className="btn sm primary" onClick={add}>
              <IcPlus size={13} /> 添加
            </button>
          </div>
        </div>
        {lastTest ? (
          <p className={`set-hint ${lastTest.includes("失败") || lastTest.includes("必须") ? "warn" : "ok"}`}>
            <IcLink size={12} /> {lastTest}
          </p>
        ) : null}
      </SetCard>
    </SetPage>
  );
}
