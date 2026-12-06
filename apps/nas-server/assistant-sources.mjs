import { isIP } from 'node:net';
import { reject } from './auth.mjs';
import { collect, forward } from './ai/transport.mjs';
import { GatewayError } from './ai/errors.mjs';

const limit = 1024 * 1024;
let activeReads = 0;

function webUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) reject(400, '网页地址无效。');
  let url;
  try { url = new URL(value); } catch { reject(400, '网页地址无效。'); }
  const host = url.hostname.replace(/\.$/, '').toLowerCase();
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !host.includes('.') || isIP(host)
      || host.startsWith('[') || host.endsWith('.local') || host.endsWith('.localhost')
      || [...url.searchParams.keys()].some(key => /key|token|secret|signature|password|auth/i.test(key))) reject(400, '请输入可公开访问的 HTTPS 链接。');
  url.hash = '';
  return url;
}

export async function handleAssistantSources(ctx, request = forward) {
  if (ctx.parts.length !== 3 || ctx.parts[1] !== 'sources' || ctx.parts[2] !== 'read') return false;
  if (ctx.req.method !== 'POST') reject(405, '请求方式不支持。');
  let url = webUrl((await ctx.body()).url);
  if (activeReads >= 6) reject(429, '网页读取较忙，请稍后重试。');
  activeReads++;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timeout = setTimeout(stop, 12_000);
  ctx.res.once('close', stop);
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      const upstream = await request(url, { method: 'GET', publicOnly: true, signal: controller.signal,
        headers: { accept: 'text/html,text/plain,text/markdown,application/json', 'accept-encoding': 'identity' } });
      const status = upstream.statusCode;
      if (status >= 300 && status < 400) {
        upstream.destroy();
        if (!upstream.headers.location) reject(502, '网页跳转未返回有效地址。');
        url = webUrl(new URL(upstream.headers.location, url).href);
        continue;
      }
      const contentType = String(upstream.headers['content-type'] ?? '');
      if (status < 200 || status >= 300 || !/^(text\/|application\/json)/i.test(contentType)) {
        upstream.destroy();
        reject(422, '网页需要登录或未返回可读取的文本，请改为拖入资料文件。');
      }
      const text = (await collect(upstream, limit, true)).toString('utf8');
      ctx.assertSession();
      ctx.json(200, { contentType, text });
      return true;
    }
    reject(422, '网页跳转次数过多。');
  } catch (error) {
    if (error.publicMessage) throw error;
    if (error instanceof GatewayError && error.code === 'INVALID_PROMPT_OR_PARAMS') {
      reject(422, '网页未解析到可直连的公网地址。可复制正文，或从浏览器保存资料后拖入。');
    }
    reject(controller.signal.aborted ? 504 : 502, controller.signal.aborted ? '读取网页超时。' : '网页读取失败，请检查网络和访问权限。');
  } finally {
    ctx.res.off('close', stop);
    clearTimeout(timeout);
    activeReads--;
  }
}
