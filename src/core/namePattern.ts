/** 命名模板仅持久化原字符串；自定义文字、未知变量和重复变量均无损保留。 */
export type PatternBlock = { kind: "variable" | "text"; value: string };
export type NamePattern = { blocks: PatternBlock[]; separators: string[] };

export function parsePattern(pattern: string): NamePattern {
  const result: NamePattern = { blocks: [], separators: [] };
  const add = (block: PatternBlock, separator = "") => {
    if (result.blocks.length) result.separators.push(separator);
    result.blocks.push(block);
  };
  const addLiteral = (literal: string, hasNext: boolean): string => {
    if (!literal) return "";
    if (result.blocks.length && hasNext && /^[_.\- ]+$/.test(literal)) return literal;
    if (/[^_.\- ]/.test(literal)) {
      const before = result.blocks.length ? literal.match(/^[_.\- ]*/)![0] : "";
      const after = hasNext ? literal.match(/[_.\- ]*$/)![0] : "";
      add({ kind: "text", value: literal.slice(before.length, literal.length - after.length) }, before);
      return after;
    }
    // 位于模板开头或结尾的纯连接符仍是文字，不能凭空裁掉。
    add({ kind: "text", value: literal });
    return "";
  };
  let end = 0;
  for (const match of pattern.matchAll(/\{(?:date|time|model|prompt|size|ratio|n|seed)\}/g)) {
    const separator = addLiteral(pattern.slice(end, match.index), true);
    add({ kind: "variable", value: match[0] }, separator);
    end = match.index! + match[0].length;
  }
  if (end < pattern.length) addLiteral(pattern.slice(end), false);
  return result;
}

export function serializePattern(pattern: NamePattern): string {
  return pattern.blocks.map((block, i) => (i ? pattern.separators[i - 1] ?? "" : "") + block.value).join("");
}

/** 排序保留各位置上的连接符。 */
export function movePatternBlock(pattern: NamePattern, from: number, to: number): NamePattern {
  const blocks = [...pattern.blocks];
  if (from < 0 || from >= blocks.length) return pattern;
  const [block] = blocks.splice(from, 1);
  blocks.splice(Math.max(0, Math.min(to, blocks.length)), 0, block);
  return { blocks, separators: [...pattern.separators] };
}

export function removePatternBlock(pattern: NamePattern, index: number): NamePattern {
  if (index < 0 || index >= pattern.blocks.length) return pattern;
  const blocks = [...pattern.blocks];
  const separators = [...pattern.separators];
  blocks.splice(index, 1);
  separators.splice(Math.min(index, separators.length - 1), 1);
  return { blocks, separators };
}

export function appendPatternBlock(pattern: NamePattern, block: PatternBlock): NamePattern {
  return {
    blocks: [...pattern.blocks, block],
    separators: pattern.blocks.length ? [...pattern.separators, "_"] : [],
  };
}
