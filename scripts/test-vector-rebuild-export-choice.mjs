#!/usr/bin/env node
/**
 * 从当前SmartCanvas AST提取实际「导出当前画布…」onClick，不维护导出流程镜像。
 * esbuild只替换dialog SDK模块为deferred边界；board/template/toast为回调自由变量夹具。
 * 不启动应用/浏览器，不显示系统对话框，不写工程包；不是原生GUI验收。
 * 可传只读旧SmartCanvas路径作负控：node 本脚本.mjs <checkpoint/SmartCanvas.tsx>。
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.resolve(process.argv[2] || path.join(root, "src/modules/canvas/SmartCanvas.tsx"));
const evidenceDir = process.env.VECTOR_REBUILD_EVIDENCE_DIR || path.join(root, "work/agent-runs/20261021-vector-rebuild");
const req = createRequire(path.join(root, "package.json"));
const ts = req("typescript");
const { build } = createRequire(req.resolve("vite/package.json"))("esbuild");
const source = await fs.readFile(sourcePath, "utf8");
const ast = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = [];
const propertyName = (property) => property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : "";
function visit(node) {
  if (ts.isObjectLiteralExpression(node)) {
    const label = node.properties.find((property) => ts.isPropertyAssignment(property) && propertyName(property) === "label");
    if (label && ts.isStringLiteral(label.initializer) && label.initializer.text === "导出当前画布…") {
      const action = node.properties.find((property) => ts.isPropertyAssignment(property) && propertyName(property) === "onClick");
      assert.ok(action && (ts.isArrowFunction(action.initializer) || ts.isFunctionExpression(action.initializer)), "目标菜单必须有真实函数回调");
      callbacks.push(action.initializer);
    }
  }
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(callbacks.length, 1, "必须且只能提取一个目标导出菜单，防止测试到其它代码");
const callback = callbacks[0].getText(ast);
const line = ast.getLineAndCharacterOfPosition(callbacks[0].getStart(ast)).line + 1;
const bundled = await build({
  stdin: {
    contents: `export function createHandler(env) {
      const {useBoard,useTemplates,toast,errMsg,isTauri,window}=env;
      return (${callback});
    }`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [{
    name: "仅dialog模块边界",
    setup(builder) {
      builder.onResolve({ filter: /^@tauri-apps\/plugin-dialog$/ }, () => ({ path: "dialog", namespace: "export-choice-sdk" }));
      builder.onLoad({ filter: /.*/, namespace: "export-choice-sdk" }, () => ({
        contents: "export const confirm=(message,options)=>globalThis.__exportChoice.confirm(message,options);", loader: "js",
      }));
    },
  }],
});
const { createHandler } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
// 让dynamic import、IIFE及其catch都完成微任务调度，不用长sleep掩盖竞争。
const flush = async () => { await new Promise((resolve) => setImmediate(resolve)); await new Promise((resolve) => setImmediate(resolve)); };
const unhandled = [];
const onUnhandled = (reason) => unhandled.push(String(reason));
process.on("unhandledRejection", onUnhandled);

function fixture({ desktop = true, browserChoice = false, exportError } = {}) {
  const choice = deferred();
  const state = { choice, sdkCalls: [], legacyCalls: [], exports: [], toasts: [], unhandledStart: unhandled.length };
  const board = { activeId: "board-1", boards: { "board-1": { meta: { name: "待导出的画布" } } }, nodes: [{ id: "n1", data: { text: "保留节点" } }], edges: [{ id: "e1" }] };
  globalThis.__exportChoice = {
    confirm(message, options) { state.sdkCalls.push({ message, options }); return choice.promise; },
  };
  const handler = createHandler({
    useBoard: { getState: () => board },
    useTemplates: { getState: () => ({
      async exportBoard(...args) {
        state.exports.push(args);
        if (exportError) throw exportError;
        return "test-output.momoflow";
      },
    }) },
    toast: (message, kind) => state.toasts.push({ message, kind }),
    errMsg: (error) => error instanceof Error ? error.message : String(error),
    isTauri: desktop,
    // Tauri旧注入确实返回Promise；浏览器保持同步boolean，不能把两条路线都写成同步mock。
    window: { confirm(message) { state.legacyCalls.push(message); return desktop ? choice.promise : browserChoice; } },
  });
  return { ...state, board, handler };
}
const rows = [];
async function test(name, options, body) {
  const state = fixture(options);
  try {
    await body(state);
    await flush();
    assert.deepEqual(unhandled.slice(state.unhandledStart), [], "不得产生未处理Promise拒绝");
    rows.push({ name, passed: true }); console.log(`PASS ${name}`);
  } catch (error) {
    rows.push({ name, passed: false, error: error.message }); console.log(`FAIL ${name}：${error.message}`);
  } finally {
    state.choice.resolve(false);
    await flush();
  }
}
const assertExport = (state, withMedia) => {
  assert.equal(state.exports.length, 1);
  const [name, nodes, edges, flag] = state.exports[0];
  assert.equal(name, "待导出的画布"); assert.equal(nodes, state.board.nodes); assert.equal(edges, state.board.edges);
  assert.equal(typeof flag, "boolean", "不能把Promise当作含素材开关"); assert.equal(flag, withMedia);
};

console.log(`提取实际回调：${sourcePath}:${line}`);
try {
  await test("等待桌面选择完成前不调用导出", {}, async (state) => {
    state.handler(); await flush();
    assert.equal(state.exports.length, 0, "选择尚未完成就发起了导出");
    assert.equal(state.sdkCalls.length, 1); assert.equal(state.legacyCalls.length, 0);
    assert.deepEqual(state.sdkCalls[0].options, { title: "导出当前画布" });
    assert.match(state.sdkCalls[0].message, /取消 = 仅结构/);
    state.choice.resolve(false); await flush(); assertExport(state, false);
  });
  await test("桌面false严格只导出结构", {}, async (state) => {
    state.handler(); await flush(); state.choice.resolve(false); await flush();
    assertExport(state, false); assert.equal(state.toasts.filter((item) => item.kind === "ok").length, 1);
  });
  await test("桌面true严格包含素材", {}, async (state) => {
    state.handler(); await flush(); state.choice.resolve(true); await flush(); assertExport(state, true);
  });
  await test("桌面对话框拒绝明确报错且不导出", {}, async (state) => {
    state.handler(); await flush(); state.choice.reject(new Error("选择失败")); await flush();
    assert.equal(state.exports.length, 0);
    assert.equal(state.toasts.length, 1); assert.equal(state.toasts[0].kind, "err"); assert.match(state.toasts[0].message, /导出失败.*选择失败/);
  });
  await test("浏览器false保留同步仅结构路线", { desktop: false, browserChoice: false }, async (state) => {
    state.handler(); await flush(); assertExport(state, false);
    assert.equal(state.sdkCalls.length, 0); assert.equal(state.legacyCalls.length, 1);
  });
  await test("实际导出拒绝同样收口报错", { exportError: new Error("文件写入失败") }, async (state) => {
    state.handler(); await flush(); state.choice.resolve(true); await flush();
    assertExport(state, true);
    assert.equal(state.toasts.length, 1); assert.equal(state.toasts[0].kind, "err"); assert.match(state.toasts[0].message, /导出失败.*文件写入失败/);
  });
} finally {
  delete globalThis.__exportChoice;
  process.off("unhandledRejection", onUnhandled);
}
await fs.mkdir(evidenceDir, { recursive: true });
const report = sourcePath.includes("checkpoints") ? "export-choice-checkpoint-results.json" : "export-choice-current-results.json";
await fs.writeFile(path.join(evidenceDir, report), JSON.stringify({
  scope: "实际SmartCanvas onClick AST提取；仅SDK模块边界deferred mock及宿主自由变量夹具；非原生GUI", sourcePath, line,
  sourceSha256: createHash("sha256").update(source).digest("hex"), callback, rows, unhandled,
}, null, 2));
console.log(`${rows.filter((row) => row.passed).length}/${rows.length}项通过`);
process.exitCode = rows.every((row) => row.passed) ? 0 : 1;
