import { defaultData, flushBoards, useBoard } from "../../core/stores/boardStore";
import { flushAssets, useAssets } from "../../core/stores/assetStore";
import { pushError, useUi } from "../../core/stores/uiStore";
import { isTauri, toDataUrl, uid } from "../../core/utils";
import { isWebCloudApp } from "../../platform";
import { nativeWorkbenchQaProfile } from "../../platform/env";
import type { AppNode } from "../../core/types";

export const SAMPLE_NAME = "北屿 · 品牌展览海报";
export const canOpenSample = import.meta.env.DEV && !isWebCloudApp && (!isTauri || !!nativeWorkbenchQaProfile);

function poster(background: string, accent: string, variation: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="720" viewBox="0 0 600 720">
    <rect width="600" height="720" fill="${background}"/>
    <path d="M32 48H568M32 627H568" fill="none" stroke="#20242b" stroke-width="2"/>
    <circle cx="427" cy="261" r="111" fill="${accent}"/>
    <path d="M71 527Q285 295 548 452M71 554Q306 337 548 480M71 581Q335 380 548 507" fill="none" stroke="#20242b" stroke-width="3"/>
    <g fill="#20242b" font-family="sans-serif">
      <text x="36" y="105" font-size="21" letter-spacing="5">DESIGN EXHIBITION</text>
      <text x="32" y="257" font-size="99" font-weight="700" letter-spacing="-4">NORTH</text>
      <text x="32" y="349" font-size="99" font-weight="700" letter-spacing="-4">ISLAND</text>
      <text x="36" y="665" font-size="21" letter-spacing="3">VISUAL STUDIES</text>
      <text x="533" y="665" font-size="21">${variation}</text>
    </g></svg>`;
  return "data:image/svg+xml;base64," + btoa(svg);
}

export const SAMPLE_POSTERS = [poster("#f1e5ca", "#b74836", "01"), poster("#d8eae5", "#267073", "02")];
const sampleMedia = (file: string) => `${import.meta.env.BASE_URL}workbench-samples/${file}`;

export const STARTER_PROJECTS = [
  { id: "poster", name: SAMPLE_NAME, label: "品牌海报", description: "打开两款可导出的海报，修改创作简报并对比配色。", action: "打开海报样例", covers: SAMPLE_POSTERS, coverAlt: ["北屿海报暖色稿", "北屿海报青色稿"] },
  { id: "product", name: "商品主图 · 电商设计", label: "图片生成", description: "打开旅行水杯的成品主图，编辑提示词里的构图、光线与卖点留白。", action: "使用商品主图样板", covers: [sampleMedia("product.webp")], coverAlt: ["米白影棚里立在石台上的青绿色旅行水杯"], resultName: "旅行水杯 · 成品主图", aspect: "4:3", prompt: "米白背景下，青绿色旅行水杯立在浅色洞石台面上。左上方柔光显出瓶身细纹，商品放在右侧，左侧留出卖点位置。4:3 横版。" },
  { id: "character", name: "角色设定 · 人物参考", label: "人物设计", description: "打开图书管理员的三视角成品，修改角色特征并复用设定。", action: "使用人物设定样板", covers: [sampleMedia("character.webp")], coverAlt: ["图书管理员的正面、四分之三与侧面参考图"], resultName: "图书管理员 · 三视角参考", aspect: "4:3", prompt: "为一位年轻的图书管理员创作角色设定。齐耳深棕短发，深绿色针织马甲，米白衬衫。正面、四分之三和侧面保持相同五官与服装，浅灰背景，柔光。" },
  { id: "video", name: "展览开场 · 视频分镜", label: "视频生成", description: "播放 5 秒展厅推镜样片，首帧和镜头提示词都可以替换。", action: "使用视频分镜样板", covers: [sampleMedia("gallery.webp")], coverAlt: ["北屿展厅、左侧窗光与墙上的两幅海报"], resultName: "北屿展厅 · 5 秒推镜", aspect: "16:9", video: sampleMedia("gallery.mp4"), prompt: "空旷的北屿设计展厅，展墙上有几张几何海报。镜头缓慢向前移动，由入口进入展厅，侧窗日光从左侧扫过展墙，画面安静稳定。" },
] as const;

export async function openStarterProject(id: typeof STARTER_PROJECTS[number]["id"]) {
  if (id === "poster") return openPosterSample();
  const template = STARTER_PROJECTS.find(entry => entry.id === id);
  if (!template || template.id === "poster") return;
  const isVideo = template.id === "video";
  const kind = isVideo ? "videoGen" : "imageGen";
  const clip = isVideo ? template.video : undefined;
  const [cover, clipBytes] = await Promise.all([
    toDataUrl(template.covers[0], undefined, "image"),
    clip ? toDataUrl(clip, undefined, "video") : undefined,
  ]);
  const state = useBoard.getState();
  const boardId = state.createProject(template.name);
  if (!boardId) throw Error("当前工作区不能创建样板项目");
  state.renameBoard(boardId, template.name);
  const prompt = uid(), output = uid(), firstFrame = uid();
  const nodes: AppNode[] = [
    { id: prompt, type: "prompt", position: { x: 28, y: 72 }, data: { ...defaultData("prompt"), text: template.prompt, name: isVideo ? "镜头提示词" : "创作简报" } },
    { id: output, type: kind, position: { x: 430, y: 72 }, data: {
      ...defaultData(kind), name: template.resultName, status: "done", prompt: "", aspect: template.aspect,
      ...(clip ? { resultUrl: clip, resultUrls: [clip], picked: 0, duration: "5" } : { results: [cover], picked: 0, count: 1 }),
    } },
  ];
  if (clip) nodes.push({ id: firstFrame, type: "image", position: { x: 28, y: 308 }, data: { status: "done", name: "展厅首帧", src: cover } });
  const extraInputs: ReadonlyArray<readonly [string, string]> = isVideo ? [] : template.id === "character" ? [
    ["角色一致性", "三视角保持同一张脸、耳下棕发和细框圆眼镜。针织马甲同一版型，纽扣与衬衫领口位置一致。"],
    ["设定图分镜", "同一眼平机位、焦段和人物高度。三栏等距对齐，干净浅灰背景，年轻成人自然站姿，画面无注释和水印。"],
  ] : [
    ["商品特征", "保留旅行水杯瓶盖与杯口形状，青绿色细砂哑面，洞石台面有轻微孔隙，柔光下边缘干净。"],
    ["电商构图", "水杯放画面右侧，左侧保留约三分之一空间给后期文案。瓶身无新造标识，控制台面反光和背景杂色。"],
  ];
  const extraIds = extraInputs.map(([name, text], index) => {
    const id = uid();
    nodes.push({ id, type: "prompt", position: { x: 28, y: 292 + index * 220 }, data: { ...defaultData("prompt"), name, text } });
    return id;
  });
  const edges = (clip ? [prompt, firstFrame] : [prompt, ...extraIds]).map(source =>
    ({ id: uid(), source, target: output, sourceHandle: "out", targetHandle: "in" }));
  state.insertFragment(nodes, edges, { expectedBoardId: boardId, preserveSelection: true });
  state.onNodesChange([{ id: output, type: "select", selected: true }]);
  useUi.getState().setGenPanelSuppressed(false);
  await flushBoards();
  const assets = useAssets.getState();
  const entries = await Promise.all([
    assets.collect({ boardId, nodeId: clip ? firstFrame : output, src: cover, kind: "image", name: clip ? "展厅首帧" : template.resultName }),
    clipBytes ? assets.collect({ boardId, nodeId: output, src: clipBytes, kind: "video", name: template.resultName, durationMs: 5000 }) : undefined,
  ]);
  await flushAssets();
  if (!entries[0] || (clip && !entries[1])) pushError("样板素材", "样板成品已写入画布，部分素材未能加入项目素材");
}

export async function openPosterSample() {
  const board = useBoard.getState();
  const existing = board.order.find(id =>
    (id === board.activeId ? board.nodes : board.boards[id]?.nodes)?.some(node => node.data.workbenchSample === SAMPLE_NAME));
  if (import.meta.env.DEV && canOpenSample) {
    const { updateMockPreferences } = await import("../../core/dev/mockPreferences");
    updateMockPreferences({ enabled: true });
  }
  if (existing) {
    board.switchBoard(existing);
    return;
  }

  const boardId = board.createProject(SAMPLE_NAME);
  if (!boardId) throw Error("当前工作区不能创建样板项目");
  board.renameBoard(boardId, SAMPLE_NAME);
  const brief = uid(), image = uid(), layerGroup = uid();
  const nodes: AppNode[] = [
    { id: brief, type: "prompt", position: { x: 20, y: 115 }, data: { status: "idle", name: "创作简报", text: "北屿设计展。以海岛地貌为视觉线索，几何色块与细线相叠，留出标题与展览信息的空间。", workbenchSample: SAMPLE_NAME } },
    { id: image, type: "imageGen", position: { x: 405, y: 75 }, data: { status: "done", name: "海报 · 版式探索", prompt: "", size: "default", aspect: "1:1", count: 2, results: SAMPLE_POSTERS, picked: 0, modelId: canOpenSample ? "momo-test::测试生图" : undefined } },
    { id: layerGroup, type: "group", position: { x: 810, y: 75 }, style: { width: 700, height: 540 }, data: { name: "交付样张", status: "idle", layerGroup: true } },
    ...SAMPLE_POSTERS.map((src, i): AppNode => ({
      id: uid(), type: "image", parentId: layerGroup, position: { x: 24 + 330 * i, y: 75 + 22 * i },
      data: { name: i === 0 ? "北屿 · 暖色" : "北屿 · 青色", src, status: "done" },
    })),
  ];
  board.insertFragment(nodes, [{ id: uid(), source: brief, target: image, sourceHandle: "out", targetHandle: "in" }], { expectedBoardId: boardId, preserveSelection: true });
  board.onNodesChange([{ id: image, type: "select", selected: true }]);
  useUi.getState().setGenPanelSuppressed(false);
  await flushBoards();
  await Promise.all(SAMPLE_POSTERS.map((src, i) => useAssets.getState().collect({
    boardId, src, kind: "vector", name: i === 0 ? "北屿 · 暖色" : "北屿 · 青色",
  })));
}
