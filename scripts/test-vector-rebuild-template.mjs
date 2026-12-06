#!/usr/bin/env node
/** 真实templateStore saveFrom/instantiate及momoflow含素材导入回归；仅隔离宿主存储/画布/文件边界。 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const project = path.resolve(process.argv[2] || root);
const evidenceDir = process.env.VECTOR_REBUILD_EVIDENCE_DIR || path.join(root, "work/agent-runs/20261021-vector-rebuild");
const req = createRequire(path.join(root, "package.json"));
const { build } = createRequire(req.resolve("vite/package.json"))("esbuild");
const normalize = (value) => value.replaceAll("\\", "/");
const mocks = {
  "stores/boardStore": `
    export const defaultData=()=>({status:"idle"});
    export const NODE_LABEL={image:"图片",imageGen:"生图",prompt:"提示词"};
    export const useBoard={getState:()=>({insertFragment:(nodes,edges)=>globalThis.__templateTest.fragments.push({nodes,edges})})};`,
  "persist": `
    export async function loadJSON(){return undefined;}
    export async function saveJSON(...args){globalThis.__templateTest.saved.push(args);}`,
  "stores/settingsStore": `
    export const useSettings={getState:()=>({settings:{models:{providers:[]},customProtocols:[]}})};
    export const splitModelKey=key=>({model:key});`,
  "services/assetFiles": `
    export const localAssetPath=()=>null;
    export async function fetchBytes(){throw Error("本组内嵌媒体测试不应访问外部文件");}`,
};
const paths = new Map(Object.keys(mocks).map((key) => [normalize(path.join(project, "src/core", key)), key]));
const built = await build({
  stdin: {
    contents: `export {useTemplates} from "./src/core/stores/templateStore";
      export {buildPayload,wrapTemplatePayload,cleanData as cleanFlowData} from "./src/core/momoflow";`,
    resolveDir: project,
  },
  bundle: true, platform: "node", format: "esm", write: false,
  plugins: [{ name: "模板宿主边界", setup(builder) {
    builder.onResolve({ filter: /.*/ }, (args) => {
      if (!args.path.startsWith(".")) return;
      const key = paths.get(normalize(path.resolve(path.dirname(args.importer), args.path)));
      return key ? { path: key, namespace: "template-host" } : undefined;
    });
    builder.onLoad({ filter: /.*/, namespace: "template-host" }, (args) => ({ contents: mocks[args.path], loader: "js" }));
  } }],
});
globalThis.__templateTest = { fragments: [], saved: [] };
const { useTemplates, buildPayload, wrapTemplatePayload, cleanFlowData } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
await useTemplates.getState().init();
const sourceBytes = Buffer.from([1, 2, 3]);
const src = `data:image/png;base64,${sourceBytes.toString("base64")}`;
const hash = createHash("sha256").update(sourceBytes).digest("hex");
const draft = {
  schemaVersion: 1, id: "draft-1", boardId: "board-1", nodeId: "image-1",
  source: { src, hash, width: 1, height: 1, revision: 1 },
  host: { src, hash, width: 1, height: 1, revision: 1 },
  config: { engine: "inkvec-constrained", tolerance: 0.5, protectDetails: true, lockedPalette: [] },
  execution: "done", attachment: "applied", operationRevision: 2,
  candidates: [{ id: "candidate-1", engine: "inkvec-constrained", svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><path d="M0 0H1V1H0Z" fill="#fff"/></svg>', preview: src, previewHash: hash,
    document: { sourceHash: hash, faces: [{ fill: "#fff" }], edges: [] },
    quality: { status: "NEEDS_REVIEW", profile: "test-contract", issues: [] } }],
  selectedCandidateId: "candidate-1", protectedRegions: [], selectedObjectIds: [],
};
const data = {
  resizeOrigins: { src: { assetId: "private-master", parentHash: "private-fingerprint" } },
  status: "done", src, name: "原图", results: [src, src], picked: 1,
  prompt: "必须保留的模板参数", vectorRebuild: draft,
  vectorRebuildHistory: [{ ...structuredClone(draft), id: "older-draft" }],
};
const freeze = (value) => {
  if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
};
const nodes = freeze([
  { id: "image-1", type: "image", position: { x: 20, y: 40 }, data: structuredClone(data) },
  { id: "generation-1", type: "imageGen", position: { x: 220, y: 40 }, data: structuredClone(data) },
]);
const edges = freeze([{ id: "edge-1", source: "image-1", target: "generation-1" }]);
const before = JSON.stringify({ nodes, edges });
const rows = [];
const test = async (name, body) => {
  try { await body(); rows.push({ name, passed: true }); console.log(`PASS ${name}`); }
  catch (error) { rows.push({ name, passed: false, error: error.message }); console.log(`FAIL ${name}：${error.message}`); }
};
const savedTemplate = () => {
  const id = useTemplates.getState().saveFrom("结构模板", nodes, edges);
  return useTemplates.getState().templates.find((template) => template.id === id);
};
const assertStripped = (value) => {
  assert.equal(Object.hasOwn(value, "resizeOrigins"), false);
  assert.equal(Object.hasOwn(value, "vectorRebuild"), false, "结构模板不能带源图片绑定的当前矢量草稿");
  assert.equal(Object.hasOwn(value, "vectorRebuildHistory"), false, "结构模板不能带源图片绑定的矢量历史");
};
await test("真实saveFrom清理图片节点矢量草稿及历史", () => {
  const node = savedTemplate().nodes.find((item) => item.kind === "image");
  assertStripped(node.data); assert.equal(node.data.src, undefined); assert.equal(node.data.prompt, data.prompt);
});
await test("真实saveFrom清理生图节点矢量草稿及历史", () => {
  const node = savedTemplate().nodes.find((item) => item.kind === "imageGen");
  assertStripped(node.data); assert.deepEqual(node.data.results, []); assert.equal(node.data.picked, 0);
});
await test("真实instantiate不从结构模板复活旧矢量记录", () => {
  const template = savedTemplate(); useTemplates.getState().instantiate(template, { x: 100, y: 200 });
  const fragment = globalThis.__templateTest.fragments.at(-1);
  assert.equal(fragment.nodes.length, 2); assert.equal(fragment.edges.length, 1);
  for (const node of fragment.nodes) { assertStripped(node.data); assert.equal(node.data.prompt, data.prompt); }
});
await test("已有momoflow仅结构清理仍移除矢量记录", () => {
  assertStripped(cleanFlowData("image", data, false));
});
await test("含素材真实打包导入及instantiate保留候选文档历史", async () => {
  const payload = await buildPayload("含素材工程", nodes, edges, true);
  await useTemplates.getState().importText(JSON.stringify(payload));
  const template = useTemplates.getState().templates.find((item) => item.name === "含素材工程");
  assert.ok(template); useTemplates.getState().instantiate(template, { x: 400, y: 500 });
  const fragment = globalThis.__templateTest.fragments.at(-1);
  assert.equal(fragment.nodes.length, 2);
  for (const node of fragment.nodes) {
    assert.deepEqual(node.data.vectorRebuild, data.vectorRebuild);
    assert.deepEqual(node.data.vectorRebuildHistory, data.vectorRebuildHistory);
    assert.equal(node.data.vectorRebuild.candidates[0].previewHash, hash);
  }
  assert.equal(fragment.nodes.find((node) => node.type === "imageGen").data.picked, 1);
});
await test("结构保存与含素材导入均不修改原始数据", () => {
  assert.equal(JSON.stringify({ nodes, edges }), before);
  assert.deepEqual(nodes[0].data.vectorRebuild, draft);
});
await test("本机缩图来源不会随分享包、库存模板或外部工作流迁移", async () => {
  const store = useTemplates.getState();
  const tpl = { ...savedTemplate(), nodes: [{ tid: "source", kind: "image", x: 0, y: 0, data }] };
  const hasReceipt = value => JSON.stringify(value).includes("private-fingerprint");
  for (const withMedia of [false, true]) {
    assert.equal(hasReceipt(await buildPayload("画布", nodes, edges, withMedia)), false);
    assert.equal(hasReceipt(await wrapTemplatePayload(tpl, withMedia)), false);
  }
  for (const payload of [tpl, { template: tpl }, { template: tpl, assets: {} }]) {
    await store.importText(JSON.stringify(payload));
    assert.equal(hasReceipt(useTemplates.getState().templates[0]), false);
  }
  store.instantiate(tpl, { x: 0, y: 0 });
  assert.equal(hasReceipt(globalThis.__templateTest.fragments.at(-1)), false);
  assert.equal(hasReceipt(tpl), true);
});
await fs.mkdir(evidenceDir, { recursive: true });
await fs.writeFile(path.join(evidenceDir, project === root ? "template-root-results.json" : "template-core-results.json"), JSON.stringify({
  scope: "真实saveFrom/instantiate/momoflow打包导入；仅隔离宿主边界，非GUI验收", project, rows,
}, null, 2));
console.log(`${rows.filter((row) => row.passed).length}/${rows.length}项通过`);
delete globalThis.__templateTest;
process.exitCode = rows.every((row) => row.passed) ? 0 : 1;
