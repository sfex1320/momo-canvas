import type { McpServerCfg } from "../types";

export type LocalMcpHost = NonNullable<McpServerCfg["localHost"]>;

export const LOCAL_MCP_HOSTS = {
  browser: { title: "浏览器 · Playwright", url: "http://127.0.0.1:8931/mcp", source: "https://github.com/microsoft/playwright-mcp" },
  windows: { title: "桌面 · Windows MCP", url: "http://127.0.0.1:8000/mcp", source: "https://github.com/CursorTouch/Windows-MCP" },
  blender: { title: "3D · Blender MCP", url: "http://127.0.0.1:8933/mcp", source: "https://github.com/ahujasid/mcp-for-blender" },
  resolve: { title: "剪辑 · DaVinci Resolve", url: "http://127.0.0.1:8934/mcp", source: "https://github.com/samuelgursky/davinci-resolve-mcp" },
} satisfies Record<LocalMcpHost, { title: string; url: string; source: string }>;

const tools: Record<LocalMcpHost, ReadonlySet<string>> = {
  browser: new Set(["browser_navigate", "browser_navigate_back", "browser_snapshot", "browser_click", "browser_hover", "browser_type", "browser_press_key", "browser_select_option", "browser_fill_form", "browser_tabs", "browser_close", "browser_wait_for"]),
  windows: new Set(["snapshot", "click", "move", "scroll", "type", "controlstatus"]),
  blender: new Set(["get_scene_info", "get_object_info", "get_addon_status", "create_object", "modify_object", "set_material"]),
  resolve: new Set(["project_manager", "timeline", "media_pool", "get_current_project", "get_project_info", "get_timeline_items", "get_timeline_info", "list_timelines", "get_media_pool_clips", "get_media_pool_structure", "get_clip_properties", "get_current_timeline", "list_media_pool_clips"]),
};

const resolveActions = new Map<string, string[]>([
  ["project_manager", ["get_current"]],
  ["timeline", ["get_current", "get_track_count", "get_track_name", "get_items"]],
  ["media_pool", ["get_root_folder", "get_current_folder"]],
]);

export function describeLocalMcpTool<T extends { name: string; description?: string; inputSchema?: unknown }>(profile: LocalMcpHost, tool: T): T {
  const actions = profile === "resolve" && resolveActions.get(tool.name);
  if (actions) return { ...tool, description: `读取剪辑工程信息。可用 action 为 ${actions.join("、")}。`, inputSchema: {
    type: "object", properties: { action: { type: "string", enum: actions }, params: { type: "object" } }, required: ["action"],
  } };
  if (profile === "browser" && tool.name === "browser_snapshot") {
    return { ...tool, description: "读取当前网页的无障碍树与元素引用。打开或操作网页后使用本工具读取更新内容。",
      inputSchema: { type: "object", properties: { depth: { type: "integer", minimum: 1, maximum: 60 } } } };
  }
  return tool;
}

export function assertLoopbackMcpUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== "127.0.0.1" || !url.port
    || url.username || url.password || url.search || url.hash || !/^\/mcp\/?$/.test(url.pathname)) throw Error("本机工具需要 127.0.0.1 的 /mcp 地址和明确端口");
}

export function filterLocalMcpTools<T extends { name: string }>(profile: LocalMcpHost, discovered: T[]): T[] {
  const release = discovered.some(tool => tool.name.toLowerCase() === "controlstatus");
  return discovered.filter(tool => tools[profile].has(tool.name.toLowerCase())
    && (profile !== "windows" || release));
}

export function confirmLocalMcpArguments(profile: LocalMcpHost, toolName: string, args: Record<string, unknown>) {
  const fields = JSON.stringify(args);
  if (fields.length > 2500) throw Error("请把这次外部工具操作拆成更短的步骤");
  if (profile === "browser" && toolName === "browser_navigate") {
    const address = new URL(String(args.url ?? ""));
    if (!["http:", "https:"].includes(address.protocol) || address.username || address.password) throw Error("浏览器只接受网页地址");
  }
  if (profile === "browser" && toolName === "browser_snapshot" && Object.keys(args).some(key => key !== "depth")) {
    throw Error("浏览器快照返回到对话中，支持 depth 参数");
  }
  const actions = profile === "resolve" && resolveActions.get(toolName);
  if (actions && !actions.includes(String(args.action))) throw Error("当前剪辑工具只开放读取操作");
  return fields;
}
