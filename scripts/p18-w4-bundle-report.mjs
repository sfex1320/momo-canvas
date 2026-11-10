import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const root = process.cwd();
const slash = value => value.replaceAll('\\', '/');
const relative = value => slash(path.relative(root, value));
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// 按压缩后的 sourcemap 映射区间计 UTF-8 字节；没有来源的包装代码单独列出。
export function sourceBytes(code, map) {
  const totals = new Map();
  const lines = code.split('\n');
  let source = 0;
  for (const [lineIndex, mapping] of map.mappings.split(';').entries()) {
    const line = lines[lineIndex] ?? '';
    let column = 0;
    const spans = [];
    for (const segment of mapping.split(',')) {
      if (!segment) continue;
      const values = [];
      let value = 0, shift = 0;
      for (const char of segment) {
        const digit = alphabet.indexOf(char);
        value += (digit & 31) * 2 ** shift;
        if (digit & 32) shift += 5;
        else { values.push(value & 1 ? -(value >> 1) : value >> 1); value = 0; shift = 0; }
      }
      column += values[0];
      if (values.length > 1) source += values[1];
      spans.push({ column, source: values.length > 1 ? map.sources[source] : '(unmapped)' });
    }
    if (!spans.length || spans[0].column) spans.unshift({ column: 0, source: '(unmapped)' });
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i];
      const bytes = Buffer.byteLength(line.slice(span.column, spans[i + 1]?.column ?? line.length));
      totals.set(span.source, (totals.get(span.source) ?? 0) + bytes);
    }
    if (lineIndex < lines.length - 1) totals.set('(unmapped)', (totals.get('(unmapped)') ?? 0) + 1);
  }
  return totals;
}

export function bundleReport(reportFile) {
  return {
    name: 'p18-w4-bundle-report',
    writeBundle(options, bundle) {
      const chunks = Object.values(bundle).filter(item => item.type === 'chunk');
      const entry = chunks.find(chunk => chunk.isEntry && chunk.facadeModuleId?.endsWith('index.html'));
      if (!entry?.map) throw new Error('入口 chunk 或 sourcemap 缺失');
      const graph = new Map([...this.getModuleIds()].map(id => [id, this.getModuleInfo(id)]));
      const mainDir = path.resolve(options.dir, path.dirname(entry.fileName));
      const mappedBytes = sourceBytes(entry.code, JSON.parse(entry.map.toString()));
      const modules = [...mappedBytes].map(([source, bytes]) => {
        const id = source === '(unmapped)' ? source : path.resolve(mainDir, source);
        const info = graph.get(id) ?? [...graph.entries()].find(([key]) => slash(key) === slash(id))?.[1];
        return { source: source === '(unmapped)' ? source : relative(id), bytes,
          staticImporters: [...new Set(info?.importers.map(relative))].sort(), dynamicImporters: [...new Set(info?.dynamicImporters.map(relative))].sort() };
      }).sort((a, b) => b.bytes - a.bytes);
      const startup = new Set();
      const visit = name => { if (startup.has(name) || !bundle[name]) return; startup.add(name); for (const dep of bundle[name].imports ?? []) visit(dep); };
      visit(entry.fileName);
      const summary = { entry: entry.fileName, mainBytes: Buffer.byteLength(entry.code),
        attributionBytes: modules.reduce((sum, item) => sum + item.bytes, 0),
        startupBytes: [...startup].reduce((sum, name) => sum + Buffer.byteLength(bundle[name].code), 0),
        totalJsBytes: chunks.reduce((sum, chunk) => sum + Buffer.byteLength(chunk.code), 0), jsFiles: chunks.length,
        startupChunks: [...startup], modules,
        chunks: chunks.map(chunk => ({ file: chunk.fileName, bytes: Buffer.byteLength(chunk.code), gzipBytes: gzipSync(chunk.code).length,
          imports: chunk.imports, dynamicImports: chunk.dynamicImports, modules: Object.keys(chunk.modules).map(relative) })) };
      // Vite 将 Worker 的 JS 作为 asset 交给主构建；总量不能只数 Rollup chunk。
      summary.jsAssets = Object.values(bundle).filter(item => item.type === 'asset' && item.fileName.endsWith('.js')).map(item => {
        const bytes = Buffer.from(item.source);
        return { file: item.fileName, bytes: bytes.length, gzipBytes: gzipSync(bytes).length, sha256: createHash('sha256').update(bytes).digest('hex') };
      });
      summary.totalJsBytes += summary.jsAssets.reduce((sum, item) => sum + item.bytes, 0);
      summary.jsFiles += summary.jsAssets.length;
      fs.mkdirSync(path.dirname(reportFile), { recursive: true });
      fs.writeFileSync(reportFile, JSON.stringify(summary, null, 2) + '\n');
      console.log(JSON.stringify({ mainBytes: summary.mainBytes, startupBytes: summary.startupBytes, totalJsBytes: summary.totalJsBytes, top10: modules.slice(0, 10).map(({ source, bytes }) => ({ source, bytes })) }, null, 2));
    },
  };
}
