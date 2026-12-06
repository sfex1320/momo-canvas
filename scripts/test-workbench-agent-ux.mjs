import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const req = createRequire(path.join(root, "package.json"));
const esbuild = createRequire(req.resolve("vite"))("esbuild");
const ReactStatics = req("react");

/**
 * 使用受控虚拟 React/Store 端口在内存中编译真实 TSX 模块，
 * 同时覆盖纯函数单元测试与完整组件树交互断言，零网络、零磁盘落盘副作用。
 */
async function buildTestBundle() {
  const hostCode = `const h = () => globalThis.__workbenchUxTestHost;`;
  const mockModules = {
    react: `${hostCode}
      export const { createContext, forwardRef, memo } = globalThis.__workbenchUxReactStatics;
      export const Fragment = "fragment";
      export const useContext = (ctx) => ctx._currentValue;
      export const useCallback = (fn) => fn;
      export const useMemo = (fn) => fn();
      export const useLayoutEffect = () => {};
      export const useState = (...a) => h().useState(...a);
      export const useRef = (...a) => h().useRef(...a);
      export const useEffect = (...a) => h().useEffect(...a);
      export default { useSyncExternalStore: (_sub, get) => get(), useDebugValue: () => {} };
    `,
    jsx: `
      export const jsx = (type, props, key) => ({ type, props: props || {}, key });
      export const jsxs = jsx;
      export const Fragment = "fragment";
    `,
    flow: `${hostCode}
      export const useReactFlow = () => ({ fitView: (x) => h().calls.push(["fitView", x]) });
      export const Handle = "handle";
      export const Position = { Left: "left", Right: "right", Top: "top", Bottom: "bottom" };
    `,
    nodeShell: `
      export const mediaNodeWidth = (_dims, base = 330) => base;
      export const NodeShell = ({ title, headExtra, children }) => ({
        type: "node-shell",
        props: { title, children: [headExtra, children] },
      });
      export const PortIn = () => ({ type: "port-in", props: {} });
      export const PortOut = ({ kind }) => ({ type: "port-out", props: { kind } });
    `,
    board: `${hostCode}
      export const useBoard = Object.assign((sel) => sel(h().board), {
        getState: () => h().board,
      });
    `,
    agent: `${hostCode}
      export const useAgent = Object.assign((sel) => sel(h().agent), {
        getState: () => h().agent,
        setState: (patch) => {
          const next = typeof patch === "function" ? patch(h().agent) : patch;
          Object.assign(h().agent, next);
          h().calls.push(["agent.setState", next]);
        },
      });
      export const openAgentCanvasConversation = async () => {};
      export const selectAgentConversation = async () => {};
      export const startNewAgentConversation = async () => {};
    `,
    skills: `${hostCode}
      export const useSkills = Object.assign((sel) => sel(h().skills), {
        getState: () => h().skills,
      });
    `,
    settings: `${hostCode}
      export const useSettings = Object.assign((sel) => sel(h().settings), {
        getState: () => h().settings,
      });
      export const resolveModelCard = () => ({ id: "p1", name: "Provider", model: "m1", protocol: "openai" });
      export const splitModelKey = (k = "") => {
        const idx = k.indexOf("::");
        return idx < 0 ? { pid: k } : { pid: k.slice(0, idx), model: k.slice(idx + 2) };
      };
    `,
    ui: `${hostCode}
      export const useUi = Object.assign((sel) => sel(h().ui), {
        getState: () => h().ui,
      });
      export const toast = (...a) => h().calls.push(["toast", ...a]);
      export const pushError = (...a) => h().calls.push(["pushError", ...a]);
    `,
    assets: `
      export const useAssets = Object.assign((sel) => sel({ items: [], open: false }), {
        getState: () => ({ items: [], setOpen: () => {}, toggleFav: () => {} }),
      });
    `,
    comfySync: `
      export const useComfySync = Object.assign((sel) => sel({ nodes: [] }), {
        getState: () => ({ nodes: [] }),
      });
      export const syncHealthOf = () => ({ tone: "ok", text: "正常" });
    `,
    logStore: `
      export const useRunLog = Object.assign((sel) => sel({ entries: [] }), {
        getState: () => ({ entries: [] }),
      });
    `,
    boardLedger: `${hostCode}
      export const useAgentRunArchives = Object.assign((sel) => sel(h().archives), {
        getState: () => h().archives,
      });
    `,
    runs: `${hostCode}
      export const useAgentRuns = Object.assign((sel) => sel({ runs: [], loaded: true }), {
        getState: () => ({ runs: [], loaded: true }),
      });
      export const loadAgentRuns = async () => h().calls.push(["load"]);
    `,
    runControl: `
      export const abortNode = () => {};
      export const abortNodeTasks = () => {};
      export const useRunTasks = Object.assign((sel) => sel({ tasks: {}, recent: [] }), {
        getState: () => ({ tasks: {}, recent: [] }),
      });
      export const runTaskLabel = (k) => k;
      export const trackRunCommand = async (_k, fn) => fn();
      export const mergeRunTasks = () => [];
    `,
    voice: `${hostCode}
      export const voiceState = { phase: "idle", mode: "call", level: 0 };
      export const subscribeVoice = () => () => {};
      export const stopVoiceCall = () => {};
      export const startVoiceCall = async () => {};
      export const voiceInputOnce = async () => {};
    `,
    engine: `${hostCode}
      export const stopAssistant = () => h().calls.push(["stopAssistant"]);
      export const answerAgentQuestion = (...a) => h().calls.push(["answerQuestion", ...a]);
      export const canvasCenterPos = () => ({ x: 0, y: 0 });
      export const genImageOnCanvas = (...a) => h().calls.push(["genImageOnCanvas", ...a]);
      export const sendAgentMessage = async () => h().calls.push(["sendAgentMessage"]);
      export const sendResultToCanvas = (...a) => h().calls.push(["sendResultToCanvas", ...a]);
    `,
    misc: `${hostCode}
      export const saveImageAs = async (src, _saveCfg, meta) => {
        h().calls.push(["saveImageAs", src, meta]);
        return "G:/out/saved.png";
      };
      export const useImageDims = () => ({ w: 1024, h: 1024 });
      export const Thumb = ({ src, alt }) => ({ type: "thumb", props: { src, alt } });
      export const VideoThumb = ({ src, title }) => ({ type: "video-thumb", props: { src, title } });
      export const fmtDur = (s) => (s ? s + "s" : "");
      export const NodeParamsPop = ({ title, trigger, children }) => ({
        type: "node-params-pop",
        props: { title, children: [trigger({ toggle: () => {} }), children] },
      });
      export const PopLayer = ({ children, className }) => ({ type: "pop-layer", props: { className, children } });
      export const PopSelect = () => ({ type: "pop-select", props: {} });
      export const ComfyLaunchButton = () => null;
      export const CodexConsole = () => ({ type: "codex", props: {} });
      export const CanvasPlanCards = () => ({ type: "canvasplans", props: {} });
      export const AgentRunFeed = () => ({ type: "agentrunfeed", props: {} });
      export const VoiceDraftReview = () => ({ type: "voicedraft", props: {} });
      export const AgentSkillPicker = () => ({ type: "skillpicker", props: {} });
      export const AppliedSkills = ({ skills }) =>
        skills?.length ? { type: "applied-skills", props: { count: skills.length } } : null;
      export const AgentReasoning = () => null;
      export const AgentSteps = () => null;
      export const ContextMenu = () => ({ type: "contextmenu", props: {} });
      export const chatStream = async () => "";
      export const freeComfyMemory = async () => ({});
      export const freeResultText = () => "";
      export const ERR_ANALYZE_SYSTEM = "";
      export const buildErrContext = () => "";
      export const errMsg = (e) => String(e?.message || e);
      export const isTauri = false;
      export const fileToDataUrl = async () => "data:image/png;base64,AA==";
      export const assetToDataUrl = async () => "data:image/png;base64,AA==";
      export const assetUrl = (x) => x;
      export const getNativeDragAsset = () => "";
      export const importVideoFile = async () => ({ src: "asset://v.mp4", dur: 3 });
      export const agentMessageText = (t) => t;
      export const canvasReferenceImages = (_nodes, targets) =>
        (targets || []).map((t) => t?.data?.src).filter(Boolean);
    `,
  };

  const srcFilesForIcons = [
    "src/modules/agent/AgentMentionChips.tsx",
    "src/modules/agent/ContextCompactBar.tsx",
    "src/modules/canvas/nodes/EnhanceLocalNode.tsx",
    "src/modules/shell/Titlebar.tsx",
    "src/modules/agent/AgentPanel.tsx",
  ];
  const iconSet = new Set([
    "IcActivity", "IcBell", "IcBlack", "IcBrain", "IcBroom", "IcChat", "IcCheck",
    "IcChevronD", "IcClose", "IcCopy", "IcDownload", "IcExpand", "IcFlow", "IcFolder", "IcGallery",
    "IcGear", "IcGlobe", "IcHistory", "IcImage", "IcLibrary", "IcLoading", "IcLogo",
    "IcMax", "IcMic", "IcMin", "IcMoon", "IcNote", "IcPlus", "IcRestore", "IcSend",
    "IcSparkles", "IcSun", "IcText", "IcTrash", "IcUpscale", "IcVideo", "IcWand",
  ]);
  for (const rel of srcFilesForIcons) {
    const code = await fs.readFile(path.join(root, rel), "utf8");
    for (const m of code.matchAll(/\bIc\w+\b/g)) iconSet.add(m[0]);
  }
  const iconsSource = [...iconSet].map((n) => `export const ${n} = () => null;`).join("\n");

  const aliases = [
    [/^react$/, "react"],
    [/^react\/jsx-runtime$/, "jsx"],
    [/^@xyflow\/react$/, "flow"],
    [/NodeShell$/, "nodeShell"],
    [/stores\/boardStore$/, "board"],
    [/stores\/agentStore$/, "agent"],
    [/stores\/skillStore$/, "skills"],
    [/stores\/settingsStore$/, "settings"],
    [/stores\/uiStore$/, "ui"],
    [/stores\/assetStore$/, "assets"],
    [/stores\/comfySyncStore$/, "comfySync"],
    [/comfySync\/health$/, "comfySync"],
    [/stores\/logStore$/, "logStore"],
    [/agentRuntime\/boardLedger$/, "boardLedger"],
    [/agentRuntime\/store$/, "runs"],
    [/core\/runControl$/, "runControl"],
    [/core\/voiceChat$/, "voice"],
    [/core\/agentEngine$/, "engine"],
    [/ui\/icons$/, "icons"],
    [/(imageSaver|imageInfo|Thumb|VideoThumb|NodeParamsPop|PopSelect|ComfyLaunchButton|CodexConsole|CanvasPlanCards|AgentRunFeed|VoiceDraftReview|AgentSkillPicker|AgentMessageProcess|ContextMenu|services\/llm|services\/comfy|errorHelp|core\/utils|assetFiles|dragState|VideoNode|agentRuntime\/agentUserStatus|core\/nodeImages)$/, "misc"],
  ];

  const entry = `
    export * from "./src/modules/agent/AgentMentionChips.tsx";
    export * from "./src/modules/agent/ContextCompactBar.tsx";
    export * from "./src/modules/canvas/nodes/EnhanceLocalNode.tsx";
    export * from "./src/modules/shell/Titlebar.tsx";
    export { AgentPanel } from "./src/modules/agent/AgentPanel.tsx";
  `;

  const built = await esbuild.build({
    stdin: { contents: entry, loader: "tsx", resolveDir: root },
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    jsx: "automatic",
    plugins: [
      {
        name: "workbench-ux-mocks",
        setup(b) {
          b.onResolve({ filter: /\.css$/ }, () => ({ path: "css", namespace: "mock" }));
          b.onResolve({ filter: /.*/ }, (args) => {
            const hit = aliases.find(([re]) => re.test(args.path));
            if (hit) return { path: hit[1], namespace: "mock" };
          });
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => {
            if (args.path === "css") return { contents: "", loader: "js" };
            if (args.path === "icons") return { contents: iconsSource, loader: "js" };
            return { contents: mockModules[args.path] || "", loader: "js" };
          });
        },
      },
    ],
  });

  globalThis.__workbenchUxReactStatics = ReactStatics;
  const code = built.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

function createHost(overrides = {}) {
  const host = {
    calls: [],
    instances: new Map(),
    effects: [],
    board: {
      activeId: "b1",
      order: ["b1", "b2", "b3"],
      projects: {},
      boards: {
        b1: { meta: { id: "b1", name: "主视觉画布", updatedAt: 100 }, nodes: [], edges: [] },
        b2: { meta: { id: "b2", name: "分镜草稿", updatedAt: 200 }, nodes: [], edges: [] },
        b3: { meta: { id: "b3", name: "海报延展", updatedAt: 300 }, nodes: [], edges: [] },
      },
      archived: {},
      nodes: [
        { id: "n-prompt-1", type: "prompt", position: { x: 0, y: 0 }, data: { status: "idle", text: "赛博朋克霓虹夜景海报" } },
        { id: "n-img-1", type: "image", position: { x: 100, y: 0 }, data: { status: "idle", name: "产品原图", src: "data:image/png;base64,iVBORw0KGgo=" } },
      ],
      edges: [],
      updateData: (id, patch) => {
        host.calls.push(["updateData", id, patch]);
        const node = host.board.nodes.find((n) => n.id === id);
        if (node) node.data = { ...node.data, ...patch };
      },
      switchBoard: (id) => {
        host.calls.push(["switchBoard", id]);
        host.board.activeId = id;
      },
      newBoard: () => host.calls.push(["newBoard"]),
      renameBoard: (id, name) => host.calls.push(["renameBoard", id, name]),
      archiveBoard: async (id) => {
        host.calls.push(["archiveBoard", id]);
        return true;
      },
      restoreBoard: async (id) => host.calls.push(["restoreBoard", id]),
      purgeBoard: async (id) => host.calls.push(["purgeBoard", id]),
      onNodesChange: (changes) => host.calls.push(["onNodesChange", changes]),
      ...overrides.board,
    },
    agent: {
      conversationId: "conv-1",
      epoch: 1,
      messages: [],
      draft: "",
      attachments: [],
      mediaAttachments: [],
      panelWidth: 400,
      running: false,
      resolver: null,
      setPanelWidth: (w) => { host.agent.panelWidth = w; },
      setDraft: (v) => { host.agent.draft = v; },
      setModelId: (v) => { host.agent.modelId = v; host.calls.push(["setModelId", v]); },
      setImageModelId: (v) => { host.agent.imageModelId = v; host.calls.push(["setImageModelId", v]); },
      setVideoModelId: (v) => { host.agent.videoModelId = v; host.calls.push(["setVideoModelId", v]); },
      addAttachments: (imgs) => {
        host.agent.attachments = [...new Set([...host.agent.attachments, ...imgs])].slice(0, 6);
        host.calls.push(["addAttachments", imgs]);
      },
      removeAttachment: (i) => {
        host.agent.attachments = host.agent.attachments.filter((_, idx) => idx !== i);
      },
      addMediaAttachments: (m) => {
        host.agent.mediaAttachments = [...host.agent.mediaAttachments, ...m].slice(0, 3);
      },
      removeMediaAttachment: (i) => {
        host.agent.mediaAttachments = host.agent.mediaAttachments.filter((_, idx) => idx !== i);
      },
      clear: () => host.calls.push(["clear"]),
      ...overrides.agent,
    },
    skills: {
      loaded: true,
      skills: [
        {
          id: "sk-ecom",
          name: "电商主图精修",
          version: "1.0.0",
          description: "突出商品质感与干净光影",
          enabled: true,
          output: "text",
          contexts: ["agent.image"],
          variables: [],
          instructions: "保持商品边缘锐利，光影克制干净。",
        },
      ],
      getById: (id) => host.skills.skills.find((s) => s.id === id),
      byContext: () => host.skills.skills.filter((s) => s.enabled),
      ...overrides.skills,
    },
    settings: {
      loaded: true,
      settings: {
        save: {},
        theme: "dark",
        hotkeys: {},
        models: {
          defaults: { chat: "openai::gpt-4.1", image: "google::imagen-3" },
          providers: [
            {
              id: "openai",
              name: "OpenAI",
              baseUrl: "",
              apiKey: "",
              models: { chat: { protocol: "openai", models: ["gpt-4.1"] } },
            },
            {
              id: "google",
              name: "Google",
              baseUrl: "",
              apiKey: "",
              models: { image: { protocol: "openai", models: ["imagen-3"] } },
            },
          ],
        },
      },
      update: () => {},
      ...overrides.settings,
    },
    archives: { counts: {}, runBoards: {} },
    ui: {
      openSettings: (tab) => host.calls.push(["openSettings", tab]),
      setLightbox: () => {},
      toast: (...a) => host.calls.push(["ui.toast", ...a]),
      ...overrides.ui,
    },
  };

  host.useState = (init) => {
    const slots = host.currentSlots;
    const idx = host.slotIndex++;
    if (!(idx in slots)) slots[idx] = { value: typeof init === "function" ? init() : init };
    return [
      slots[idx].value,
      (next) => {
        slots[idx].value = typeof next === "function" ? next(slots[idx].value) : next;
      },
    ];
  };
  host.useRef = (init) => {
    const slots = host.currentSlots;
    const idx = host.slotIndex++;
    if (!(idx in slots)) slots[idx] = { current: init };
    return slots[idx];
  };
  host.useEffect = (fn, deps) => {
    const slots = host.currentSlots;
    const idx = host.slotIndex++;
    const prev = slots[idx];
    if (!prev || !deps || deps.some((d, i) => !Object.is(d, prev.deps?.[i]))) {
      slots[idx] = { deps, cleanup: prev?.cleanup };
      host.effects.push(() => {
        prev?.cleanup?.();
        const c = fn();
        if (typeof c === "function") slots[idx].cleanup = c;
      });
    }
  };

  const expand = (node, pathKey = "root") => {
    if (Array.isArray(node)) return node.map((child, i) => expand(child, `${pathKey}:${child?.key ?? i}`));
    if (!node || typeof node !== "object") return node;
    const targetType = node.type?.type ?? node.type;
    if (typeof targetType === "function") {
      const slots = host.instances.get(pathKey) || [];
      host.instances.set(pathKey, slots);
      host.currentSlots = slots;
      host.slotIndex = 0;
      return expand(targetType(node.props || {}), `${pathKey}.fn`);
    }
    return {
      ...node,
      props: {
        ...(node.props || {}),
        children: expand(node.props?.children, `${pathKey}.c`),
      },
    };
  };

  host.render = (Comp, props = {}) => {
    globalThis.__workbenchUxTestHost = host;
    host.effects = [];
    host.tree = expand({ type: Comp, props });
    for (const eff of host.effects) eff();
    return host.tree;
  };

  return host;
}

function findAll(node, pred) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) {
      x.forEach(walk);
      return;
    }
    if (x && typeof x === "object" && x.props) {
      if (pred(x)) out.push(x);
      walk(x.props.children);
    }
  };
  walk(node);
  return out;
}

function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object") return textOf(node.props?.children);
  if (node == null || typeof node === "boolean") return "";
  return String(node);
}

// ============================================================================
// 执行全部四大模块 TDD 测试
// ============================================================================
const api = await buildTestBundle();

// 1. EnhanceLocalNode 双档位与 0-100% 细节滑杆状态映射及组件交互
{
  const caps = { hasLocalSr: true, hasVosr: true, hasModelRedraw: true };
  const initialState = api.readEnhanceNodeUpscaleState(
    { status: "idle", target: "4k", preset: "balanced", detailStrength: 0 },
    caps,
  );
  assert.equal(initialState.mode, "fidelity-hd", "默认节点应处于原图超清档位");
  assert.equal(initialState.scale, 4, "4k 目标默认对应 4x 倍率");
  assert.equal(initialState.plan.engine, "local", "原图超清优先走本地免额 PULSE");
  assert.equal(initialState.plan.summaryLabel, "原图超清 · 4x");

  const detailPatch = api.buildEnhanceNodeUpscalePatch(
    { status: "idle", target: "4k", preset: "balanced", detailStrength: 0 },
    { mode: "more-detail", detailWeight: 65, scale: 4 },
    caps,
  );
  assert.equal(detailPatch.upscaleSemanticMode, "more-detail");
  assert.equal(detailPatch.detailWeight, 0.65);
  assert.equal(detailPatch.detailStrength, 65);
  assert.equal(detailPatch.engine, "vosr");
  assert.equal(detailPatch.skinTexture, "medium");

  const scale2Patch = api.buildEnhanceNodeUpscalePatch(
    { status: "idle", target: "4k", ...detailPatch },
    { scale: 2 },
    caps,
  );
  assert.equal(scale2Patch.upscaleScale, 2);
  assert.deepEqual(scale2Patch.target, { longEdge: 2048 });
  const scale2State = api.readEnhanceNodeUpscaleState({ status: "idle", ...detailPatch, ...scale2Patch }, caps);
  assert.equal(scale2State.plan.summaryLabel, "更多细节 · 2x · 65%");

  const enhNode = {
    id: "enh-1",
    type: "enhanceLocal",
    position: { x: 0, y: 0 },
    data: { status: "idle", target: "4k", preset: "balanced", detailStrength: 0, outputFormat: "png", tileSize: 0, contentMode: "auto" },
  };
  const host = createHost({ board: { nodes: [enhNode] } });
  host.render(api.EnhanceLocalNode, { id: "enh-1", data: enhNode.data, selected: true });

  assert.equal(findAll(host.tree, (n) => n.type === "input" && n.props.type === "range").length, 0);
  assert.match(textOf(host.tree), /原图超清 · 4x/);

  const moreBtn = findAll(host.tree, (n) => n.type === "button" && textOf(n).includes("更多细节"))[0];
  assert.ok(moreBtn, "必须渲染「更多细节」切换按钮");
  moreBtn.props.onClick();
  host.render(api.EnhanceLocalNode, { id: "enh-1", data: host.board.nodes[0].data, selected: true });

  const sliders = findAll(host.tree, (n) => n.type === "input" && n.props.type === "range");
  assert.equal(sliders.length, 1, "更多细节档位应展开 0-100% 细节权重滑杆");
  assert.equal(sliders[0].props.min, 0);
  assert.equal(sliders[0].props.max, 100);

  sliders[0].props.onChange({ target: { value: "72" } });
  host.render(api.EnhanceLocalNode, { id: "enh-1", data: host.board.nodes[0].data, selected: true });
  assert.match(textOf(host.tree), /更多细节 · 4x · 72%/);

  const btn2x = findAll(host.tree, (n) => n.type === "button" && textOf(n).trim() === "2x")[0];
  assert.ok(btn2x, "必须渲染 2x 倍率快捷按钮");
  btn2x.props.onClick();
  host.render(api.EnhanceLocalNode, { id: "enh-1", data: host.board.nodes[0].data, selected: true });
  assert.match(textOf(host.tree), /更多细节 · 2x · 72%/);

  host.render(api.EnhanceLocalNode, {
    id: "enh-1",
    data: { ...host.board.nodes[0].data, status: "running", progress: "放大中…", progressPct: 45 },
    selected: true,
  });
  assert.equal(
    findAll(host.tree, (n) => n.props?.className?.includes?.("enh-upscale-toolbar")).length,
    0,
    "运行态应隐藏顶部双档位模式栏",
  );
  assert.match(textOf(host.tree), /45%/);
}

// 2. AgentMentionChips 的 @ 触发检测、四类芯片插入/解析/删除与上下文绑定
{
  assert.deepEqual(api.detectMentionTrigger("@", 1), { active: true, query: "", triggerStart: 0 });
  assert.deepEqual(api.detectMentionTrigger("请参考 @产品原图 优化构图", 9), {
    active: true,
    query: "产品原图",
    triggerStart: 4,
  });
  assert.equal(api.detectMentionTrigger("请参考 @产品原图 优化构图", 10), null, "空格后结束 @ 触发");
  assert.equal(api.detectMentionTrigger("mail@domain.com", 15), null, "邮箱地址不得误触 @ 选择器");
  assert.equal(
    api.detectMentionTrigger("已选 @[图片:产品原图#n-img-1]", 21),
    null,
    "已闭合结构化芯片不得误触",
  );

  const tNode = api.formatMentionToken({ category: "node", id: "n-prompt-1", name: "主视觉提示词" });
  const tImg = api.formatMentionToken({ category: "image", id: "n-img-1", name: "产品原图" });
  const tModel = api.formatMentionToken({ category: "model", id: "google::imagen-3", name: "Imagen 3" });
  const tSkill = api.formatMentionToken({ category: "skill", id: "sk-ecom", name: "电商主图精修" });
  assert.equal(tNode, "@[节点:主视觉提示词#n-prompt-1]");
  assert.equal(tImg, "@[图片:产品原图#n-img-1]");
  assert.equal(tModel, "@[模型:Imagen 3#google::imagen-3]");
  assert.equal(tSkill, "@[技能:电商主图精修#sk-ecom]");

  const mixedDraft = `结合 ${tNode} 和 ${tImg}，用 ${tModel} 执行 ${tSkill} 出图`;
  const chips = api.extractStructuredMentions(mixedDraft);
  assert.equal(chips.length, 4);
  assert.deepEqual(
    chips.map((c) => [c.category, c.categoryLabel, c.name, c.id]),
    [
      ["node", "节点", "主视觉提示词", "n-prompt-1"],
      ["image", "图片", "产品原图", "n-img-1"],
      ["model", "模型", "Imagen 3", "google::imagen-3"],
      ["skill", "技能", "电商主图精修", "sk-ecom"],
    ],
  );

  const afterRemove = api.removeMentionFromDraft(mixedDraft, chips[1]);
  assert.ok(!afterRemove.includes(tImg), "移除图片芯片后草稿不再包含该 token");
  assert.equal(api.extractStructuredMentions(afterRemove).length, 3);

  const host = createHost();
  host.render(api.AgentPanel);
  assert.equal(findAll(host.tree, (n) => n.type === "textarea").length, 1);
  assert.equal(findAll(host.tree, (n) => n.type === "input" && n.props.type !== "file").length, 0);

  const mentionBtn = findAll(host.tree, (n) => n.type === "button" && n.props["aria-label"] === "插入 @ 引用")[0];
  assert.ok(mentionBtn, "工具栏应提供 @引用 触发按钮");
  mentionBtn.props.onClick();
  host.render(api.AgentPanel);
  assert.equal(findAll(host.tree, (n) => n.type === "input" && n.props.type !== "file").length, 0);

  const imgOption = findAll(host.tree, (n) => n.type === "button" && n.props["data-mention-id"] === "n-img-1")[0];
  assert.ok(imgOption, "浮动面板应列出画布图片节点候选");
  imgOption.props.onClick();
  host.render(api.AgentPanel);
  assert.ok(host.agent.draft.includes("@[图片:产品原图#n-img-1]"), "点击图片候选应插入结构化芯片");
  assert.deepEqual(host.agent.attachments, ["data:image/png;base64,iVBORw0KGgo="], "选中图片芯片应自动绑定参考图附件");

  const mainTextarea = findAll(host.tree, (n) => n.type === "textarea")[0];
  const nextVal = `${host.agent.draft}@电商`;
  mainTextarea.props.onChange({ target: { value: nextVal, selectionStart: nextVal.length } });
  host.render(api.AgentPanel);
  const updatedTextarea = findAll(host.tree, (n) => n.type === "textarea")[0];
  updatedTextarea.props.onKeyDown({
    key: "Enter",
    shiftKey: false,
    nativeEvent: { isComposing: false },
    preventDefault() {},
  });
  host.render(api.AgentPanel);
  assert.ok(host.agent.draft.includes("@[技能:电商主图精修#sk-ecom]"), "回车应选中过滤出的技能芯片");
  assert.ok(host.agent.draft.includes("【任务 Skill · 电商主图精修 · 1.0.0】"), "选中无参技能应绑定指令上下文");

  const removeImgChipBtn = findAll(
    host.tree,
    (n) => n.type === "button" && n.props["aria-label"] === "移除引用 图片 产品原图",
  )[0];
  assert.ok(removeImgChipBtn, "输入栏上方应渲染可一键移除的芯片条");
  removeImgChipBtn.props.onClick();
  host.render(api.AgentPanel);
  assert.ok(!host.agent.draft.includes("@[图片:产品原图#n-img-1]"), "点击 × 应移除对应引用芯片");
}

// 3. ContextCompactBar 的占用率估算与无损保留近期消息/agentRunId 压缩
{
  const shortUsage = api.estimateConversationContextUsage([
    { id: "m1", role: "user", text: "你好", time: 1 },
    { id: "m2", role: "assistant", text: "你好！想做什么设计？", time: 2 },
  ]);
  assert.equal(shortUsage.budgetTokens, 32000);
  assert.equal(shortUsage.canCompact, false, "少于 4 条消息不可触发压缩");

  const longMessages = [
    { id: "m1", role: "user", text: "我要做一套咖啡品牌冬季新品海报，主色调暖棕配奶白，尺寸 9:16 竖版。".repeat(8), time: 1 },
    { id: "m2", role: "assistant", text: "已为你创建品牌视觉多步任务", agentRunId: "run-keep-99", time: 2 },
    {
      id: "m3",
      role: "assistant",
      text: "确认构图方向",
      question: { text: "选择光影氛围", options: ["晨光暖调", "壁炉夜色"], answer: "壁炉夜色" },
      reasoning: "长篇内部推理过程……".repeat(40),
      time: 3,
    },
    { id: "m4", role: "user", text: "杯口热气要自然柔和，桌面加肉桂棒与松果点缀。".repeat(8), time: 4 },
    { id: "m5", role: "assistant", text: "已出初稿，提示词：暖棕壁炉夜色拿铁特写，肉桂松果前景。".repeat(8), time: 5 },
    { id: "m6", role: "user", text: "现在把顶部标题留白再加大 15%", time: 6 },
    { id: "m7", role: "assistant", text: "好的，已调整顶部留白比例。", time: 7 },
  ];

  const highUsage = api.estimateConversationContextUsage(longMessages, "", 2000);
  assert.ok(highUsage.percent >= 25, "小窗口预算或长消息应达到 >=25% 占用率");
  assert.equal(highUsage.canCompact, true, ">=4 条且高占用时允许一键压缩");

  const compacted = api.compactConversationMessages(longMessages, 2);
  assert.ok(compacted.summaryText.startsWith("【前情摘要】"), "压缩结果应生成【前情摘要】");
  assert.ok(compacted.summaryText.includes("壁炉夜色"), "摘要必须保留用户关键确认决策");
  assert.ok(compacted.savedChars > 0, "压缩后应有效节省上下文字符数");
  assert.ok(
    compacted.compactedMessages.some((m) => m.id === "m2" && m.agentRunId === "run-keep-99"),
    "关联持久任务 agentRunId 的消息必须无损保留",
  );
  assert.deepEqual(
    compacted.compactedMessages.slice(-2).map((m) => m.id),
    ["m6", "m7"],
    "最近 keepRecentCount 条消息必须原样保留在末尾",
  );

  const host = createHost({
    agent: {
      messages: longMessages,
      running: false,
    },
  });
  host.render(api.AgentPanel);
  assert.match(textOf(host.tree), /上下文\s*\d+%/);
  const compactBtn = findAll(host.tree, (n) => n.type === "button" && textOf(n).includes("压缩上下文"))[0];
  assert.ok(compactBtn, "空闲且长对话时应显示「压缩上下文」按钮");
  compactBtn.props.onClick();
  assert.ok(host.agent.messages.length < longMessages.length, "点击压缩应通过 useAgent.setState 原位精简消息");
  assert.ok(host.agent.messages[0].text.startsWith("【前情摘要】"));
  assert.ok(host.calls.some((c) => c[0] === "toast"), "压缩后应 toast 提示节省空间");
}

// 4. Titlebar 固定标签左侧置顶排序、持久化与防误关保护
{
  assert.equal(api.PINNED_BOARDS_STORAGE_KEY, "momo.pinnedBoardIds");
  const memStore = new Map();
  const fakeStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
  };

  const r1 = api.togglePinnedBoardId("b3", [], fakeStorage);
  assert.equal(r1.pinned, true);
  assert.deepEqual(r1.pinnedIds, ["b3"]);
  const r2 = api.togglePinnedBoardId("b1", r1.pinnedIds, fakeStorage);
  assert.deepEqual(r2.pinnedIds, ["b3", "b1"]);
  assert.deepEqual(api.readPinnedBoardIds(fakeStorage), ["b3", "b1"]);

  const boards = { b1: {}, b2: {}, b3: {}, b4: {} };
  const archived = { bArch: {} };
  const sorted = api.sortBoardOrderWithPins(
    ["b1", "b2", "b3", "b4"],
    ["b3", "ghost-deleted", "bArch", "b1"],
    boards,
    archived,
  );
  assert.deepEqual(sorted, ["b3", "b1", "b2", "b4"], "固定画布必须按固定顺序置顶于最左侧，非固定保持原相对顺序");
  assert.equal(api.canCloseBoardTab("b3", sorted.slice(0, 2)), false, "已固定画布禁止误触直接关闭");
  assert.equal(api.canCloseBoardTab("b2", sorted.slice(0, 2)), true, "普通画布允许正常关闭");

  globalThis.window = globalThis.window || {
    innerWidth: 1280,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.localStorage = fakeStorage;
  api.writePinnedBoardIds(["b3"], fakeStorage);

  const host = createHost({ board: { activeId: "b2" } });
  host.render(api.BoardTabs);

  const tabNodes = findAll(host.tree, (n) => typeof n.props.className === "string" && n.props.className.split(" ").includes("btab"));
  assert.deepEqual(
    tabNodes.map((t) => textOf(findAll(t, (x) => x.props.className === "bt-name")[0])),
    ["海报延展", "主视觉画布", "分镜草稿"],
    "切换到普通画布 b2 时，固定画布 b3 仍常驻最左侧第一位",
  );

  assert.equal(findAll(tabNodes[0], (n) => n.props["aria-label"] === "取消固定画布").length, 1);
  assert.equal(findAll(tabNodes[0], (n) => n.props.className === "bt-close").length, 0, "已固定画布应隐藏关闭 × 按钮防误关");

  assert.equal(findAll(tabNodes[1], (n) => n.props["aria-label"] === "固定画布").length, 1);
  assert.equal(findAll(tabNodes[1], (n) => n.props.className === "bt-close").length, 1);
}

// 源码静态排雷红线
{
  const panelSrc = await fs.readFile(path.join(root, "src/modules/agent/AgentPanel.tsx"), "utf8");
  assert(!panelSrc.includes("<AutonomousPanel"));
  assert(!panelSrc.includes("<ModelPicker"));
}

console.log("PASS: test-workbench-agent-ux (all 4 UX suites verified)");
