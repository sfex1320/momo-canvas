import type { CustomProtocol, ProtocolBackup, ProviderCard } from "./types";
import { isGrsaiHost } from "./grsaiHosts";
import { submitTemplateUses } from "./protocolTemplate";

const REASON = "grsai-image-spec-v1" as const;
const ASPECT = "{{?aspect}}{{aspect}}{{/aspect}}{{^aspect}}1:1{{/aspect}}";
const RESOLUTION = "{{?resolution}}{{resolution}}{{/resolution}}{{^resolution}}1K{{/resolution}}";
type Field = { key: string; start: number; end: number; value: string; depth: number };
const CREDENTIAL_FIELD = /(?:api[_-]?key|authorization|token|secret|password|credential|cookie)/i;

/** 凭据可能是数字、数组或对象；整段替换，避免只脱敏最常见的字符串写法。 */
function endOfTemplateValue(body: string, start: number): number {
  let depth = 0, quoted = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (quoted) { if (c === "\\") i++; else if (c === '"') quoted = false; continue; }
    if (c === '"') { quoted = true; continue; }
    if (body.startsWith("{{", i)) { const end = body.indexOf("}}", i + 2); if (end < 0) return i; i = end + 1; continue; }
    if ((c === "," || c === "}" || c === "]") && !depth) return i;
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return body.length;
}

/** 按 JSON 字符串边界、括号层级及模板标记定位字段；不搜索嵌套字段或字符串中的伪键。 */
function stringFields(body: string): Field[] | null {
  const fields: Field[] = [], stack: string[] = [], conditions: string[] = [], rootKeys = new Set<string>();
  let root = false;
  for (let i = 0; i < body.length;) {
    const c = body[i];
    if (/\s/.test(c)) { i++; continue; }
    if (body.startsWith("{{", i)) {
      const end = body.indexOf("}}", i + 2);
      if (end < 0) return null;
      const tag = body.slice(i + 2, end);
      if (!/^[?^/]?\w+$/.test(tag)) return null;
      if (tag[0] === "?" || tag[0] === "^") conditions.push(tag.slice(1));
      else if (tag[0] === "/" && conditions.pop() !== tag.slice(1)) return null;
      i = end + 2; continue;
    }
    if (c === '"') {
      const start = i++;
      while (i < body.length && body[i] !== '"') {
        if (body[i] === "\\") i++;
        i++;
      }
      if (i >= body.length) return null;
      const end = ++i;
      let value: string;
      try { value = JSON.parse(body.slice(start, end)); } catch { return null; }
      let colon = i;
      while (/\s/.test(body[colon] ?? "") && colon < body.length) colon++;
      if (body[colon] !== ":") continue;
      if (stack.length === 1 && (value === "aspectRatio" || value === "imageSize")) {
        if (rootKeys.has(value) || conditions.length) return null;
        rootKeys.add(value);
      }
      let val = colon + 1;
      while (/\s/.test(body[val] ?? "") && val < body.length) val++;
      if (body[val] !== '"') {
        if (CREDENTIAL_FIELD.test(value)) {
          const end = endOfTemplateValue(body, val);
          fields.push({ key: value, start: val, end, value: body.slice(val, end).trim(), depth: stack.length });
        }
        continue;
      }
      let valueEnd = val + 1;
      while (valueEnd < body.length && body[valueEnd] !== '"') {
        if (body[valueEnd] === "\\") valueEnd++;
        valueEnd++;
      }
      if (valueEnd >= body.length) return null;
      try { fields.push({ key: value, start: val, end: valueEnd + 1, value: JSON.parse(body.slice(val, valueEnd + 1)), depth: stack.length }); }
      catch { return null; }
      continue;
    }
    if (c === "{" || c === "[") {
      if (!stack.length) { if (root || c !== "{") return null; root = true; }
      stack.push(c);
    } else if (c === "}" || c === "]") {
      if (stack.pop() !== (c === "}" ? "{" : "[")) return null;
    }
    i++;
  }
  return root && !stack.length && !conditions.length ? fields : null;
}

function specFields(body: string): [Field, Field] | null {
  // 共用模板语法判断；偏移扫描只负责定位，不能把损坏的 JSON 当成可安全迁移的协议。
  if (submitTemplateUses({ id: "", name: "", role: "image", submit: { url: "", body }, resultPath: "" }, []) === undefined) return null;
  const fields = stringFields(body);
  if (!fields) return null;
  const aspect = fields.filter(f => f.depth === 1 && f.key === "aspectRatio");
  const resolution = fields.filter(f => f.depth === 1 && f.key === "imageSize");
  if (aspect.length !== 1 || resolution.length !== 1) return null;
  return [aspect[0], resolution[0]];
}

function replaceValues(body: string, changes: { field: Field; value: string }[]): string {
  for (const { field, value } of changes.sort((a, b) => b.field.start - a.field.start))
    body = body.slice(0, field.start) + JSON.stringify(value) + body.slice(field.end);
  return body;
}

/** 只备份请求体，不复制鉴权头；请求体里的凭据常量也脱敏，模板占位可保留。 */
function backupBody(body: string, providers: ProviderCard[]): string {
  const fields = stringFields(body) ?? [];
  const sensitive = fields.filter(f => CREDENTIAL_FIELD.test(f.key) && !/^\{\{\w+\}\}$/.test(f.value));
  const outermost = sensitive.filter(f => !sensitive.some(parent => parent !== f && parent.start <= f.start && parent.end >= f.end));
  body = replaceValues(body, outermost.map(field => ({ field, value: "【凭据已脱敏】" })));
  for (const provider of providers) if (provider.apiKey) body = body.split(provider.apiKey).join("【凭据已脱敏】");
  return body;
}

/** 备份白名单化；导入的旧值也不允许夹带 headers、apiKey 等额外字段。 */
export function normalizeProtocolBackups(value: unknown, providers: ProviderCard[] = []): ProtocolBackup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(raw => {
    if (!raw || typeof raw !== "object" || raw.reason !== REASON || typeof raw.protocolId !== "string" || typeof raw.body !== "string" || !Number.isFinite(raw.createdAt)) return [];
    const fields = specFields(raw.body);
    if (!fields || fields.some(f => f.value.includes("{{"))) return [];
    return [{ protocolId: raw.protocolId, createdAt: raw.createdAt, reason: REASON, body: backupBody(raw.body, providers), ...(Number.isFinite(raw.restoredAt) ? { restoredAt: raw.restoredAt } : {}) }];
  });
}

/** 纯对账：仅替换已绑定 Grsai 图片旧协议的两个字面量；时间由调用方传入。 */
export function migrateGrsaiImageProtocols(providers: ProviderCard[], protocols: CustomProtocol[], backups: ProtocolBackup[] = [], now = Date.now()): { protocols: CustomProtocol[]; backups: ProtocolBackup[] } {
  const bound = new Set(providers.filter(p => isGrsaiHost(p.baseUrl)).flatMap(p => {
    const slot = p.models.image;
    return slot?.models.length && slot.protocol.startsWith("custom:") ? [slot.protocol.slice(7)] : [];
  }));
  let nextBackups = backups;
  const next = protocols.map(proto => {
    if (!bound.has(proto.id) || proto.id.startsWith("preset-") || proto.role !== "image" || proto.submit.url.trim() !== "{{baseUrl}}/v1/api/generate" || (proto.submit.method ?? "POST") !== "POST" || typeof proto.submit.body !== "string") return proto;
    if (backups.some(b => b.protocolId === proto.id && b.reason === REASON && b.restoredAt != null)) return proto;
    const fields = specFields(proto.submit.body);
    if (!fields || fields.some(f => /\{\{|\}\}/.test(f.value))) return proto;
    if (!backups.some(b => b.protocolId === proto.id && b.reason === REASON)) nextBackups = [...nextBackups, { protocolId: proto.id, createdAt: now, reason: REASON, body: backupBody(proto.submit.body, providers) }];
    return { ...proto, submit: { ...proto.submit, body: replaceValues(proto.submit.body, [{ field: fields[0], value: ASPECT }, { field: fields[1], value: RESOLUTION }]) } };
  });
  return { protocols: next.every((p, i) => p === protocols[i]) ? protocols : next, backups: nextBackups };
}

/** 恢复本次改动的两个值，保留之后改过的其他字段与凭据；标记阻止下次启动再次迁移。 */
export function restoreGrsaiProtocolBackup(protocols: CustomProtocol[], backups: ProtocolBackup[], protocolId: string, now = Date.now()): { protocols: CustomProtocol[]; backups: ProtocolBackup[] } {
  const backup = backups.find(b => b.protocolId === protocolId && b.reason === REASON);
  const original = backup && specFields(backup.body);
  const proto = protocols.find(p => p.id === protocolId);
  const current = proto?.submit.body && specFields(proto.submit.body);
  if (!backup || !original || !proto || !current) return { protocols, backups };
  return { protocols: protocols.map(p => p !== proto ? p : { ...p, submit: { ...p.submit, body: replaceValues(p.submit.body!, [{ field: current[0], value: original[0].value }, { field: current[1], value: original[1].value }]) } }), backups: backups.map(b => b !== backup ? b : { ...b, restoredAt: now }) };
}
