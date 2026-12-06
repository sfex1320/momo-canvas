/** 原Agent稳定语义指纹；保持既有字面算法，不读store或凭据。 */
export function agentFingerprint(value: unknown): string {
  const normalize = (v: unknown): unknown => Array.isArray(v) ? v.map(normalize) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, normalize(x)])) : v;
  const text = JSON.stringify(normalize(value)) ?? "null";
  const cacheable = text.length >= AGENT_FINGERPRINT_CACHE_MIN_CHARS && text.length <= AGENT_FINGERPRINT_CACHE_MAX_CHARS;
  if (cacheable) {
    const cached = agentFingerprintTextCache.get(text);
    if (cached !== undefined) {
      agentFingerprintTextCache.delete(text);
      agentFingerprintTextCache.set(text, cached);
      return cached;
    }
  }
  let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ text.charCodeAt(i); }
  const fingerprint = `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}:${text.length}`;
  if (cacheable) {
    while (agentFingerprintTextCache.size >= AGENT_FINGERPRINT_CACHE_MAX_ENTRIES || agentFingerprintCacheChars + text.length > AGENT_FINGERPRINT_CACHE_MAX_CHARS) {
      const oldest = agentFingerprintTextCache.keys().next().value;
      if (oldest === undefined) break;
      agentFingerprintTextCache.delete(oldest);
      agentFingerprintCacheChars -= oldest.length;
    }
    agentFingerprintTextCache.set(text, fingerprint);
    agentFingerprintCacheChars += text.length;
  }
  return fingerprint;
}

// 缓存完整规范化文本，不能把子串指纹拼接成旧 FNV 的结果；原地改值仍会重新规范化。
const AGENT_FINGERPRINT_CACHE_MIN_CHARS = 64 * 1024;
const AGENT_FINGERPRINT_CACHE_MAX_CHARS = 32 * 1024 * 1024;
const AGENT_FINGERPRINT_CACHE_MAX_ENTRIES = 32;
const agentFingerprintTextCache = new Map<string, string>();
let agentFingerprintCacheChars = 0;
