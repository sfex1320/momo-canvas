import { cloudApiBaseUrl, getPlatformCapabilities, isWebCloudApp } from "./env";

const maxFiles = 48;
const maxTextBytes = 96 * 1024;
const maxWebBytes = 1024 * 1024;
const maxExcerpt = 8_000;

export type AssistantSource = { name: string; text: string };
export type DroppedAssistantFolder = { name: string; entry: FileSystemDirectoryEntry };

export function assistantTextFile(name: string): boolean {
  return /\.(?:txt|md|markdown|log|csv|tsv|json|srt|vtt|ass)$/i.test(name)
    && !/^(?:\.|.*(?:credential|secret|password|token|api[_-]?key))/i.test(name);
}

function excerpt(text: string, limit = maxExcerpt): string {
  const clean = text.replace(/\0/g, "").replace(/\r\n?/g, "\n").trim();
  const sensitive = /\bBearer\s+[A-Za-z0-9._~+/-]{12,}|\bsk-[A-Za-z0-9_-]{16,}|\b(?:api[_-]?key|access[_-]?token|password|secret)["']?\s*[:=]\s*["']?[A-Za-z0-9._~+\/-]{12,}/i;
  if (sensitive.test(clean)) throw Error("资料包含疑似凭据，已停止添加");
  if (!clean) throw Error("没有可读取的正文");
  return clean.length > limit ? clean.slice(0, limit) + "\n[内容已截取]" : clean;
}

export async function readAssistantTextFile(file: File): Promise<AssistantSource> {
  if (!assistantTextFile(file.name)) throw Error("目前可读取 TXT、Markdown、表格文本、JSON 和字幕文件");
  const partial = file.slice(0, maxTextBytes);
  return { name: file.name, text: excerpt(await partial.text()) };
}

export function listDroppedAssistantFolders(data: DataTransfer): DroppedAssistantFolder[] {
  return Array.from(data.items ?? []).flatMap(item => {
    const entry = item.webkitGetAsEntry?.();
    return entry?.isDirectory ? [{ name: entry.name, entry: entry as FileSystemDirectoryEntry }] : [];
  });
}

export async function readDroppedAssistantFolder(folder: DroppedAssistantFolder, signal: AbortSignal): Promise<AssistantSource> {
  const files: string[] = [], excerpts: string[] = [];
  let foldersVisited = 0;
  const visit = async (directory: FileSystemDirectoryEntry, prefix: string, depth: number) => {
    if (depth > 4 || ++foldersVisited > 24) return;
    const reader = directory.createReader();
    while (files.length < maxFiles) {
      signal.throwIfAborted();
      const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!entries.length) break;
      for (const entry of entries) {
        signal.throwIfAborted();
        if (files.length >= maxFiles) break;
        if (entry.name.startsWith(".")) continue;
        const path = prefix + entry.name;
        if (entry.isDirectory) await visit(entry as FileSystemDirectoryEntry, path + "/", depth + 1);
        else {
          files.push(path);
          if (excerpts.length >= 4 || !assistantTextFile(entry.name)) continue;
          try {
            const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
            excerpts.push(`${path}\n${excerpt(await file.slice(0, maxTextBytes).text(), 1_200)}`);
          } catch { /* Keep the file visible in the list when its content cannot be included. */ }
        }
      }
    }
  };
  await visit(folder.entry, "", 0);
  signal.throwIfAborted();
  return { name: folder.name, text: ["目录清单", ...files, ...(excerpts.length ? ["文字资料摘录", ...excerpts] : [])].join("\n") };
}

export function classifyAssistantSource(text: string): { kind: "web" | "path"; value: string } | undefined {
  const value = text.trim().replace(/^"(.+)"$/, "$1");
  if (/^https:\/\/[^\s]+$/i.test(value)) return { kind: "web", value };
  if (/^[a-z]:[\\/][^\r\n]+$/i.test(value)) return { kind: "path", value };
}

function webAddress(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !/[a-z]/i.test(url.hostname)
    || !url.hostname.includes(".") || url.hostname.endsWith(".local") || url.hostname.endsWith(".localhost")
    || [...url.searchParams.keys()].some(key => /key|token|secret|signature|password|auth/i.test(key))) throw Error("请输入可公开访问的 HTTPS 链接");
  url.hash = "";
  return url;
}

function webExcerpt(html: string, contentType: string): string {
  if (!contentType.toLowerCase().includes("html")) return excerpt(html);
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("script,style,iframe,object,embed,noscript,nav,footer,aside,form,svg,template").forEach(node => node.remove());
  const content = template.content.querySelector("article,main") ?? template.content;
  content.querySelectorAll("p,li,h1,h2,h3,pre,br").forEach(node => node.append("\n"));
  return excerpt((content.textContent ?? "").replace(/[^\S\n]+/g, " ").replace(/\n\s*\n\s*\n/g, "\n\n"));
}

async function previewWeb(url: URL, signal: AbortSignal): Promise<{ contentType: string; text: string }> {
  const response = await fetch(url, { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !/^text\//i.test(contentType) || !response.body) throw Error("网页暂时无法直接读取");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "", size = 0;
  try {
    while (size < maxWebBytes) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const bytes = chunk.value.slice(0, maxWebBytes - size);
      size += bytes.length;
      text += decoder.decode(bytes, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
  return { contentType, text: text + decoder.decode() };
}

export async function readAssistantSource(input: { kind: "web" | "path"; value: string }, signal: AbortSignal): Promise<AssistantSource> {
  signal.throwIfAborted();
  if (input.kind === "path") {
    if (!getPlatformCapabilities().nativeDesktopIntegrations) throw Error("请将本机文件或文件夹直接拖入助手，或在桌面版读取本机路径");
    const { invoke } = await import("@tauri-apps/api/core");
    const requestId = crypto.randomUUID();
    const cancel = () => { void invoke("comfy_local_read_cancel", { requestId }).catch(() => {}); };
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const result = await invoke<AssistantSource>("assistant_read_path", { path: input.value, requestId });
      signal.throwIfAborted();
      return { name: result.name, text: excerpt(result.text) };
    } finally { signal.removeEventListener("abort", cancel); }
  }
  const url = webAddress(input.value);
  let result: { contentType: string; text: string };
  if (isWebCloudApp) {
    const response = await fetch(cloudApiBaseUrl() + "/api/sources/read", { method: "POST", credentials: "include", redirect: "error",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: url.href }), signal });
    const data = await response.json();
    if (!response.ok) throw Error(data.message || "网页读取失败");
    result = data;
  } else if (getPlatformCapabilities().nativeDesktopIntegrations) {
    const { invoke } = await import("@tauri-apps/api/core");
    result = await invoke<typeof result>("assistant_read_web", { url: url.href });
  } else {
    result = await previewWeb(url, signal);
  }
  signal.throwIfAborted();
  return { name: url.hostname + url.pathname, text: webExcerpt(result.text, result.contentType) };
}
