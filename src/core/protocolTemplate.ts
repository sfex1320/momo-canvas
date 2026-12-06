import type { CustomProtocol } from './types';

/** 仅识别执行器支持的精确占位符；无法解析时返回未知，避免误藏参数。 */
export function templateVariables(text: string): Set<string> | undefined {
  const variables = new Set<string>(), stack: string[] = [];
  let rest = text;
  while (rest.includes('{{')) {
    const start = rest.indexOf('{{'), end = rest.indexOf('}}', start + 2);
    if (end < 0) return;
    const token = rest.slice(start + 2, end), match = /^([?^/]?)(\w+)$/.exec(token);
    if (!match) return;
    const [, kind, name] = match;
    if (kind === '?' || kind === '^') {
      // 当前执行器不支持嵌套条件，保守视为未知。
      if (stack.length) return;
      stack.push(name);
    } else if (kind === '/') {
      if (stack.pop() !== name) return;
    } else variables.add(name);
    rest = rest.slice(end + 2);
  }
  return stack.length ? undefined : variables;
}

/** 用无敏感数据的占位骨架核对 JSON 语法，不用渲染后的正文判断能力。 */
function validJsonTemplate(body: string): boolean {
  return [true, false].some(present => {
    const skeleton = body
      .replace(/\{\{\?(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, _name, part) => present ? part : '')
      .replace(/\{\{\^(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, _name, part) => present ? '' : part);
    let quoted = false, escaped = false, json = '';
    for (let i = 0; i < skeleton.length; i++) {
      if (skeleton.startsWith('{{', i)) {
        const end = skeleton.indexOf('}}', i + 2);
        if (end < 0) return false;
        json += quoted ? '' : 'null';i = end + 1;continue;
      }
      const c = skeleton[i];json += c;
      if (escaped) escaped = false;
      else if (quoted && c === '\\') escaped = true;
      else if (c === '"') quoted = !quoted;
    }
    try { return !!JSON.parse(json) && !quoted; } catch { return false; }
  });
}

export function submitTemplateUses(proto: CustomProtocol, names: string[]): boolean | undefined {
  if (typeof proto.submit.url !== 'string' || typeof proto.submit.body !== 'string') return;
  const variables = templateVariables(`${proto.submit.url}\n${proto.submit.body}`);
  if (!variables || !validJsonTemplate(proto.submit.body)) return;
  return names.some(name => variables.has(name));
}
