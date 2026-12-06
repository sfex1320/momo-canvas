/** Grsai 图片协议迁移与 GPT 图片路由共用主机边界；不做后缀或子串匹配。 */
export const GRSAI_HOSTS = ["grsai.dakka.com.cn", "grsaiapi.com", "api.grsai.com", "api.grsai.ai"] as const;

export function isGrsaiHost(baseUrl: string): boolean {
  try { return (GRSAI_HOSTS as readonly string[]).includes(new URL(baseUrl).hostname); }
  catch { return false; }
}
