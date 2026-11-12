import type { AgentQualityCheck } from '../../types';
import type { DerivedCapability } from './types';
import { legacyDerivedFieldSchema, agentDerivedTargetLong, fields, num } from './legacy';
/** 跳过 XML 声明后的注释和 DOCTYPE；引号、内部子集中的 > 不结束声明。 */
function startsWithSvgRoot(svg: string): boolean {
  let index = /^\s*(?:<\?xml[^>]*>\s*)?/i.exec(svg)![0].length;
  for (;;) {
    if (svg.startsWith('<!--', index)) {
      const end = svg.indexOf('-->', index + 4);
      if (end < 0) return false;
      index = end + 3;
    } else {
      const declaration = /^<!DOCTYPE\s+[A-Za-z_:][\w:.-]*/i.exec(svg.slice(index));
      if (!declaration) break;
      index += declaration[0].length;
      let depth = 0, quote = '', closed = false;
      for (; index < svg.length; index++) {
        const char = svg[index];
        if (quote) { if (char === quote) quote = ''; continue; }
        if (svg.startsWith('<!--', index)) {
          const end = svg.indexOf('-->', index + 4);
          if (end < 0) return false;
          index = end + 2; continue;
        }
        if (char === '"' || char === "'") quote = char;
        else if (char === '[') depth++;
        else if (char === ']') { if (!depth) return false; depth--; }
        else if (char === '>' && !depth) { index++; closed = true; break; }
      }
      if (!closed) return false;
    }
    while (/\s/.test(svg[index] ?? '')) index++;
  }
  return /^<svg(?=[\s/>])/i.test(svg.slice(index));
}

export const vectorizeCapability: DerivedCapability = {
  evidenceEngine: () => 'vectorize', evidenceFields: data => ({ objects: Number(data.pathCount), qualityScore: Number(data.qualityScore) }),
  kind: 'vectorize', fields: ['preset', 'flatColors', 'colorMode', 'hierarchical', 'colorPrecision', 'filterSpeckle', 'pathPrecision', 'geometry', 'quality'], defaults: { quality: 'balanced' },
  fieldSchema: field => legacyDerivedFieldSchema('vectorize', field),
  validate(data) {
    fields(data, this.fields);
    for (const [field, value] of Object.entries(data)) {
      if (field === 'target') { agentDerivedTargetLong(value); continue; }
      const schema = this.fieldSchema(field)!;
      if ('enum' in schema ? !(schema.enum as unknown[]).includes(value) : schema.type === 'boolean' ? typeof value !== 'boolean' : !num(value, Number(schema.minimum), Number(schema.maximum), schema.type === 'integer')) throw Error(`${field} 派生参数无效；只开放节点现有免费方式和参数范围`);
    }
  },
  source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit'] },
  costClass: 'free-local', assertAvailable() {}, execute: context => context.original(context.id),
  outputChecks(data, actual) {
    const checks: AgentQualityCheck[] = [];
    const add = (rule: string, passed: boolean, evidence: string, severity?: 'warning') => checks.push({ rule, passed, evidence, ...(severity ? { severity } : {}) });
    add('derived-output', data.status === 'done' && typeof data.result === 'string' && !!data.result, '读取本轮原节点输出与实际文件');

    const svg = actual.svg ?? '';
    add('derived-svg', startsWithSvgRoot(svg) && /<\/(?:svg)\s*>\s*$/i.test(svg) && data.svg === svg, '实际SVG文件与节点SVG正文一致');
    const count = (svg.match(/<(?:path|rect|circle|ellipse|polygon|polyline|line|use)\b/gi) ?? []).length;
    add('derived-objects', Number.isSafeInteger(data.pathCount) && Number(data.pathCount) > 0 && count > 0, `原节点 ${data.pathCount ?? '?'} 路径 / SVG ${count} 个几何对象`);
    add('derived-vector-review', data.productionReady === true && typeof data.qualityScore === 'number' && Number.isFinite(data.qualityScore), `原回评 ${data.productionReady === true ? '通过' : data.productionReady === false ? '未通过' : '未回评'}；评分 ${data.qualityScore ?? '未知'}`);
    add('derived-dimensions', typeof actual.width === 'number' && actual.width > 0 && typeof actual.height === 'number' && actual.height > 0 && actual.width === data.resultW && actual.height === data.resultH, `SVG实际尺寸 ${actual.width ?? '?'}×${actual.height ?? '?'}`);
    return checks;
  },
  requiredChecks: ['derived-output', 'derived-dimensions', 'derived-svg', 'derived-objects', 'derived-vector-review'],
  engines: ['vectorize'], maxOutputs: 1, maxEvidenceAssets: 2, outputKind: 'vector', assetName: 'Agent 智能矢量', sectionPattern: /矢量|svg/u,
  purpose: '本地智能矢量，产出SVG；preset/flatColors/精度/碎片过滤/分层/geometry/quality沿节点；fast未回评不能自动交付。',
};
