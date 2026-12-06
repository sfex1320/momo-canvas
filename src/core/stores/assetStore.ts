import { create } from "zustand";
import type { AssetFolder, AssetGenMeta, AssetItem, AssetKind, EagleRemoteItem } from "../types";
import { loadJSON, saveJSON } from "../persist";
import { errMsg, hashDataUrl, isTauri, sanitizeFilename, uid, dataUrlToBytes } from "../utils";
import { assetToBlobUrl, assetsDir, controlledImageAssetId, deleteAssetFile, extFromMime, fetchBytes, kindFromExt, makeImageThumb, makeVideoThumb, mimeFromExt, sniffExt, storeAssetFile } from "../services/assetFiles";
import { toast } from "./uiStore";
import { useBoard } from "./boardStore";
import { isMockModelKey } from "../mockProviderPolicy";
import { isWebCloudApp } from "../../platform/env";
import { bindCloudSnapshot, requireCloudSpace } from "../../platform/cloudSession";

export type CollectInput = {
  testModel?: true;
  /** 在途任务保留原画布归属，即使节点已删除。 */
  boardId?: string;
  src: string; // dataURL / blob / http(s)
  kind?: AssetKind;
  name?: string;
  prompt?: string;
  promptZh?: string;
  promptEn?: string;
  catalogId?: string;
  catalogSource?: string;
  catalogRole?: AssetItem["catalogRole"];
  catalogSegments?: AssetItem["catalogSegments"];
  spatialLockZh?: string;
  spatialLockEn?: string;
  model?: string;
  /** 生成参数快照（Remix 还原用） */
  gen?: AssetGenMeta;
  /** 来自哪个画布生成节点（资产卡「定位到画布节点」用） */
  nodeId?: string;
  /** 多结果生成的分组信息；groupSlot 相同会原位替换旧资产 */
  group?: Pick<AssetItem, "groupId" | "groupLabel" | "groupKind" | "groupSlot" | "groupCover">;
  /** 导演台来源（资产库可按导演项目/片段分组定位，方案 §8.3） */
  director?: AssetItem["director"];
  /** 生成初次落库即保留真实Agent来源，不能靠事后补丁跨崩溃窗口。 */
  agentRun?: AssetItem["agentRun"];
  codexOriginal?: AssetItem['codexOriginal'];
  /** 内容指纹（导演台参考图去重用；传入后写入资产项） */
  contentHash?: string;
  /** 本地编辑按实际文件字节去重；普通生成仍保留每次生成的版本。 */
  deduplicate?: boolean;
  /** 生成耗时（毫秒，画布生成物传入；资产卡角标显示用） */
  durationMs?: number;
};

/** 原Canvas登记在每个异步边界复核来源；普通生成收录沿用既有行为。 */
export type AssetCollectGuard = { assertCurrent: () => void; assetId?: string };
/** 原本地导入的可选严格分支；observer只声明本次同步插入的完整后像。 */
export type AssetImageImportGuard = { boardId:string;sha256:string;assertCurrent:()=>void;onImporting?:(item:AssetItem)=>void };

/** 回收站保留天数：超过自动彻底清理（删除磁盘文件） */
const TRASH_DAYS = 30;

/**
 * 项目资产过滤谓词（3.5 §9.5，纯函数——AssetLibrary 与集成测试共用同一份逻辑）：
 * 开启「本项目」时保留导演项目归属或项目镜像账本匹配的资产；无项目上下文时不过滤。
 */
export function assetVisibleInProject(item: Pick<AssetItem, "director" | "projectMirrors">, projectId: string | undefined | null, projectOnly: boolean): boolean {
  if (!projectOnly) return true;
  if (!projectId) return true;
  return item.director?.projectId === projectId || Boolean(item.projectMirrors?.[projectId]);
}

type AssetState = {
  items: AssetItem[];
  /** 回收站（删除的资产先进这里，可恢复；超期或手动彻底删除才动磁盘文件） */
  trash: AssetItem[];
  folders: AssetFolder[];
  loaded: boolean;
  open: boolean;

  init: () => Promise<void>;
  setOpen: (v: boolean) => void;
  /** 画布生成内容自动收录；返回落盘后的资产项（失败返回 null），视频结果靠它换成持久地址 */
  collect: (input: CollectInput, guard?: AssetCollectGuard) => Promise<AssetItem | null>;
  /** 导入外部文件（File 对象，来自文件选择或拖放） */
  importFiles: (files: File[]) => Promise<void>;
  /** 导入单个文件并返回资产项（视频节点等需要拿到落盘路径时用） */
  importFileGetItem: (f: File,guard?:AssetImageImportGuard,versionOf?:string,directoryPath?:string,directoryBindingId?:string) => Promise<AssetItem | null>;
  /** 删除 → 移入回收站（不删磁盘文件） */
  removeMany: (ids: string[]) => Promise<void>;
  /** 从回收站恢复 */
  restoreMany: (ids: string[]) => void;
  /** 彻底删除（回收站页用；删除磁盘文件） */
  purgeMany: (ids: string[]) => void;
  /** 收藏/取消收藏 */
  toggleFav: (id: string) => void;
  moveTo: (ids: string[], folderId: string | null) => void;
  rename: (id: string, name: string) => void;
  /** 覆盖式设置某资产的标签（去重、去空） */
  setTags: (id: string, tags: string[]) => void;
  /** 给一批资产追加同一个标签（批量栏用） */
  addTagMany: (ids: string[], tag: string) => void;
  createFolder: (name: string) => string;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  /** 通用字段修补（Eagle 同步引擎写绑定状态/标签合并等；带序守卫照常落盘） */
  patchItem: (id: string, patch: Partial<AssetItem>) => void;
  /** Eagle 拉回登记：文件已由 Rust 流式落盘进 assets，这里补缩略图并建立资产条目 */
  registerEagleImport: (input: {
    absPath: string;
    size: number;
    ext: string;
    fingerprint: string;
    remote: EagleRemoteItem;
    link: AssetItem["eagle"];
    lineage?: AssetItem["lineage"];
  }) => Promise<AssetItem | null>;
};

let initOnce: Promise<void> | null = null;

type PersistShape = { items: AssetItem[]; folders: AssetFolder[]; trash?: AssetItem[] };

// 与后台persist共用串行写入；慢的旧保存不能落在严格屏障之后。
let assetSaveChain: Promise<void> = Promise.resolve();
async function saveAssetSnapshot(snapshot: PersistShape, assertCurrent?: () => void): Promise<void> {
  const data = structuredClone(snapshot);
  if (isWebCloudApp) bindCloudSnapshot(data, requireCloudSpace());
  const pending = assetSaveChain.catch(() => {}).then(() => { assertCurrent?.(); return saveJSON("assets.json", "v1", data, { throwOnError: true }); });
  assetSaveChain = pending;
  await pending;
}

/** 重复静态登记仅确认已保存事实，不用Store缓存或额外flush补造成功。 */
export async function confirmCollectedAssetPersisted(item:AssetItem,guard:AssetCollectGuard):Promise<void>{
  const frozen=structuredClone(item),assertCurrent=guard.assertCurrent,assetId=guard.assetId,canonical=(v:unknown)=>JSON.stringify(v,(_key,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x),check=()=>{assertCurrent();const state=useAssets.getState(),live=state.items.filter(a=>a.id===frozen.id);if(!state.loaded||assetId!==frozen.id||live.length!==1||live[0].deletedAt||state.trash.some(a=>a.id===frozen.id)||canonical(live[0])!==canonical(frozen))throw Error('原登记资产完整身份已变化');};check();await assetSaveChain;check();
  let saved:PersistShape|undefined;if(isTauri){const{readFile}=await import('@tauri-apps/plugin-fs');check();const{appDataDir,join}=await import('@tauri-apps/api/path');check();const root=await appDataDir();check();const file=await join(root,'assets.json');check();const bytes=await readFile(file);check();saved=JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/,''))?.v1;}else{check();const raw=localStorage.getItem('momo:assets.json:v1');saved=raw?JSON.parse(raw):undefined;}check();
  if(!saved||!Array.isArray(saved.items)||saved.trash!==undefined&&!Array.isArray(saved.trash))throw Error('原图库磁盘索引尚未完整保存');const matches=saved.items.filter(a=>a.id===frozen.id);if(matches.length!==1||matches[0].deletedAt||saved.trash?.some(a=>a.id===frozen.id)||canonical(matches[0])!==canonical(frozen))throw Error('原登记资产尚未真实落盘或磁盘完整项不同');check();
}

/** 等待已加载图库的当前完整索引落盘；不触发初始化清理或等待尚未完成的collect。 */
export async function flushAssets(): Promise<void> {
  const { items, folders, trash, loaded } = useAssets.getState();
  if (!loaded) throw Error("资产库尚未加载，不能确认保存完成");
  await saveAssetSnapshot({ items: items.filter(i => !i.path.startsWith("blob:")), folders, trash });
}

export const useAssets = create<AssetState>((set, get) => {
  const imageImports=new Set<string>();
  // 本地编辑串行核对与落库，防止多个相同结果同时越过去重检查。
  let editCollectChain: Promise<void> = Promise.resolve();
  const persist = () => {
    const { items, folders, trash, loaded } = get();
    if (!loaded) return;
    // 浏览器预览模式的 blob 路径重启即失效，不值得持久化
    void saveAssetSnapshot({
      items: items.filter((i) => !i.path.startsWith("blob:")),
      folders,
      trash,
    } satisfies PersistShape).catch(e => console.warn("[assets] save failed", e));
  };

  return {
    items: [],
    trash: [],
    folders: [],
    loaded: false,
    open: false,

    init: () =>
      (initOnce ??= (async () => {
        const saved = await loadJSON<PersistShape>("assets.json", "v1");
        const now = Date.now();
        const trash = saved?.trash ?? [];
        // 超期回收站项：后台彻底清理（删磁盘文件），不留僵尸
        const expired = trash.filter((t) => now - (t.deletedAt ?? now) > TRASH_DAYS * 86400_000);
        const kept = trash.filter((t) => !expired.includes(t));
        if (expired.length) {
          for (const it of expired) if (!it.externalFile) void deleteAssetFile(it.path, it.thumb);
          void saveAssetSnapshot({ items: saved?.items ?? [], folders: saved?.folders ?? [], trash: kept } satisfies PersistShape).catch(e => console.warn("[assets] save failed", e));
        }
        set({ items: saved?.items ?? [], folders: saved?.folders ?? [], trash: kept, loaded: true });
      })()),

    setOpen: (v) => set({ open: v }),

    collect: async (input, guard) => {
      // 受控登记不能在await后读取调用者已改写的载荷。
      if (guard) { guard = { assetId: guard.assetId, assertCurrent: guard.assertCurrent }; guard.assertCurrent(); if (guard.assetId !== undefined && !/^canvasreg_[a-f0-9]{32}_[a-f0-9]{32}$/u.test(guard.assetId)) throw Error('图库登记稳定键无效'); input = structuredClone(input); }
      const originBoard = useBoard.getState();
      const boardId = input.boardId ?? (input.nodeId ? (originBoard.nodes.some(n=>n.id===input.nodeId)?originBoard.activeId:Object.values(originBoard.boards).find(b=>b.nodes.some(n=>n.id===input.nodeId))?.meta.id) : originBoard.activeId);
      const originNode = input.nodeId ? (originBoard.activeId === boardId ? originBoard.nodes : originBoard.boards[boardId ?? ""]?.nodes)?.find(node => node.id === input.nodeId) : undefined;
      const origin = originNode?.data as Record<string, unknown> | undefined;
      const sameOutput = origin && [origin.src, origin.result, origin.resultUrl, ...(Array.isArray(origin.results) ? origin.results : []), ...(Array.isArray(origin.resultUrls) ? origin.resultUrls : [])].includes(input.src);
      const testModel = input.testModel || isMockModelKey(input.gen?.modelId) || origin?.resultTestModel === true && sameOutput || get().items.some(asset => asset.testModel && asset.path === input.src);
      const deduplicate = input.deduplicate === true && !guard?.assetId;
      let releaseEditCollect: (() => void) | undefined;
      if (deduplicate) {
        // 排队前固定来源画布及元数据，切板或调用方复用参数都不改变归属。
        input = structuredClone({ ...input, boardId });
        const previous = editCollectChain;
        editCollectChain = new Promise<void>(resolve => { releaseEditCollect = resolve; });
        await previous;
      }
      try {
        guard?.assertCurrent();
        // 导演台参考素材按内容指纹去重：同一张图/一段声音无论复用多少次（拖进多个片段、重复导入文件夹），
        // 只落一份磁盘文件、返回同一个资产条目，杜绝「导演台参考」里堆重复副本。生成结果不去重（内容相同也是新版本）。
        if (input.director?.role === "reference") {
          const h = input.contentHash ?? (input.src.startsWith("data:") ? hashDataUrl(input.src) : undefined);
          const hit = h ? get().items.find((i) => i.contentHash === h && !i.deletedAt) : undefined;
          if (hit) {
            // 资产册重复导入复用同一份二进制，同时刷新双语提示词与空间锁元数据。
            const enriched: AssetItem = {
              ...hit,
              name: input.name ?? hit.name,
              prompt: input.prompt ?? hit.prompt,
              promptZh: input.promptZh ?? hit.promptZh,
              promptEn: input.promptEn ?? hit.promptEn,
              catalogId: input.catalogId ?? hit.catalogId,
              catalogSource: input.catalogSource ?? hit.catalogSource,
              catalogRole: input.catalogRole ?? hit.catalogRole,
              catalogSegments: input.catalogSegments ?? hit.catalogSegments,
              spatialLockZh: input.spatialLockZh ?? hit.spatialLockZh,
              spatialLockEn: input.spatialLockEn ?? hit.spatialLockEn,
            };
            if (JSON.stringify(enriched) !== JSON.stringify(hit)) {
              set((s) => ({ items: s.items.map((i) => (i.id === hit.id ? enriched : i)) }));
              persist();
            }
            return enriched;
          }
        }
        const { bytes, mime } = await fetchBytes(input.src);
        guard?.assertCurrent();
        // mime 不可靠（中转站常给 octet-stream）→ 落盘扩展名以文件头识别为准，避免存成 .bin
        let ext = extFromMime(mime);
        if (kindFromExt(ext) === "other") ext = sniffExt(bytes) ?? (input.kind === "image" ? "png" : ext);
        const kind = guard?.assetId && ext === "svg" ? "vector" : input.kind ?? kindFromExt(ext);
        const realMime = kindFromExt(ext) === "other" ? mime : mimeFromExt(ext);
        const contentHash = deduplicate
          ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer)), byte => byte.toString(16).padStart(2, "0")).join("")
          : input.contentHash ?? (input.src.startsWith("data:") ? hashDataUrl(input.src) : undefined);
        guard?.assertCurrent();
        if (deduplicate) {
          const group = input.group;
          // 不同宫格即使像素完全相同，也必须各占一个槽；重做只复用原槽。
          const hit = get().items.find(item => !item.deletedAt && item.kind === kind && item.boardId === boardId && item.contentHash === contentHash &&
            (!group?.groupId || item.groupId === group.groupId && item.groupSlot === group.groupSlot));
          if (hit) {
            if (!group?.groupId) return hit;
            // 重排分镜只刷新组信息，原成品的操作标签与来源文案保持不变。
            const enriched: AssetItem = { ...hit, ...group };
            if (JSON.stringify(enriched) !== JSON.stringify(hit) || group.groupCover === true && get().items.some(item =>
              item.id !== hit.id && item.boardId === boardId && item.groupId === group.groupId && item.groupCover)) {
              set(state => ({ items: state.items.map(item => item.id === hit.id ? enriched :
                group.groupCover === true && item.boardId === boardId && item.groupId === group.groupId && item.groupCover
                  ? { ...item, groupCover: false } : item) }));
              persist();
            }
            return enriched;
          }
        }
        const stored = await storeAssetFile(bytes, ext, kind, guard?.assetId ? {assetId:guard.assetId,assertCurrent:guard.assertCurrent} : undefined);
        guard?.assertCurrent();
        // 按当前画布名自动归入同名文件夹（不存在则创建）
        let folderId: string | null = null;
        const b = useBoard.getState();
        const boardName = b.boards[boardId??""]?.meta.name?.trim();
        if (boardName) {
          folderId = get().folders.find((f) => f.name === boardName)?.id ?? get().createFolder(boardName);
        }
        const item: AssetItem = {
          id: guard?.assetId ?? uid(),
          kind,
          name: input.name ?? (input.prompt ? sanitizeFilename(input.prompt, 32) : `生成_${new Date().toLocaleTimeString("zh-CN", { hour12: false })}`),
          path: stored.path,
          thumb: stored.thumb,
          mime: realMime,
          size: stored.size,
          width: stored.width,
          height: stored.height,
          prompt: input.prompt,
          promptZh: input.promptZh,
          promptEn: input.promptEn,
          catalogId: input.catalogId,
          catalogSource: input.catalogSource,
          catalogRole: input.catalogRole,
          catalogSegments: input.catalogSegments,
          spatialLockZh: input.spatialLockZh,
          spatialLockEn: input.spatialLockEn,
          model: input.model,
          ...(testModel ? { testModel: true as const, tags: ["测试模型"] } : {}),
          folderId,
          source: "canvas",
          gen: input.gen,
          nodeId: input.nodeId,
          boardId,
          director: input.director,
          agentRun: input.agentRun,
          codexOriginal: input.codexOriginal,
          // dataURL 来源自动写内容指纹：导演台参考图等按内容去重的场景才能跨入口生效
          contentHash,
          durationMs: input.durationMs,
          ...input.group,
          createdAt: Date.now(),
        };
        // 电商切片重生/重新拼接：同组同槽只保留最新版本，并清理被替换的磁盘文件。
        const replaced = input.group?.groupId && input.group.groupSlot
          ? get().items.find((i) => i.boardId === boardId && i.groupId === input.group!.groupId && i.groupSlot === input.group!.groupSlot)
          : undefined;
        guard?.assertCurrent();
        if (guard?.assetId && [...get().items, ...get().trash].some(a => a.id === guard.assetId)) throw Error('原图库登记请求已存在，请核对原资产');
        set((s) => ({ items: [item, ...s.items.filter((i) => i.id !== replaced?.id).map(i =>
          input.group?.groupId && input.group.groupCover === true && i.boardId === boardId && i.groupId === input.group.groupId && i.groupCover
            ? { ...i, groupCover: false } : i)] }));
        if (guard) {
          const { items, folders, trash } = get();
          await saveAssetSnapshot({ items: items.filter(i => !i.path.startsWith("blob:")), folders, trash }, () => guard.assertCurrent());
          guard.assertCurrent();
        } else persist();
        if (replaced && !replaced.externalFile) void deleteAssetFile(replaced.path, replaced.thumb);
        // Eagle 自动推送：只异步入队，绝不等待 Eagle（生成流程零感知；引擎自行离线重试）
        void import("../eagleSyncEngine").then((m) => m.queueEaglePush([item.id], { auto: true }));
        return item;
      } catch (e) {
        if (guard) throw e;
        console.warn("[assets] collect failed", e);
        return null;
      } finally {
        releaseEditCollect?.();
      }
    },

    importFileGetItem: async (f,guard,versionOf,directoryPath,directoryBindingId) => {
      if(guard){
        const{boardId,sha256}=guard,check=()=>{guard.assertCurrent();if(!get().loaded||useBoard.getState().activeId!==boardId)throw Error('本地图片导入期间画布或图库已变化');};check();
        if(!Number.isSafeInteger(f.size)||f.size<1||f.size>128*1024*1024)throw Error('本轮导入图片为空或超过128MiB');
        const bytes=new Uint8Array(await f.arrayBuffer());check();const ext=sniffExt(bytes);if(!bytes.length||bytes.length>128*1024*1024||ext!=='png'&&ext!=='jpg'&&ext!=='webp'||f.type&&f.type!==mimeFromExt(ext))throw Error('本轮导入图片实际格式、MIME或大小无效');
        const id=await controlledImageAssetId(boardId,sha256);check();if(imageImports.has(id))throw Error('此本轮图片正在保存，请先核对原结果');imageImports.add(id);
        try{
          const old=[...get().items,...get().trash].filter(a=>a.id===id);if(old.length>1||old[0]&&(old[0].deletedAt||get().trash.some(a=>a.id===id)))throw Error('原本轮图片收录身份冲突或已移入回收站，不重新导入');
          const stored=await storeAssetFile(bytes,ext,'image',{boardId,sha256,assertCurrent:check});check();
          let item=old[0];if(item){if(item.kind!=='image'||item.boardId!==boardId||item.path!==stored.path||item.mime!==mimeFromExt(ext)||item.size!==stored.size||item.width!==stored.width||item.height!==stored.height||get().items.find(a=>a.id===id)!==item)throw Error('原收录资产身份、文件或尺寸已变化，未覆盖原记录');}
          else{if([...get().items,...get().trash].some(a=>a.id===id))throw Error('原收录已由其他操作写入，请重新核对');item={id,kind:'image',name:f.name.replace(/\.[^.]+$/u,''),path:stored.path,mime:mimeFromExt(ext),size:stored.size,width:stored.width,height:stored.height,folderId:null,source:'import',boardId,createdAt:Date.now()};check();guard.onImporting?.(structuredClone(item));check();set(s=>({items:[item!,...s.items]}));}
          check();const{items,folders,trash}=get();await saveAssetSnapshot({items:items.filter(i=>!i.path.startsWith('blob:')),folders,trash},check);check();return item;
        }finally{imageImports.delete(id);}
      }
      const boardId=useBoard.getState().activeId;
      try {
        const previous = versionOf ? get().items.find(item => item.id === versionOf && item.boardId === boardId && !item.deletedAt) : undefined;
        if (versionOf && !previous) throw Error("原素材已移出当前画布，请重新选择");
        if (directoryPath && f.size > 128 * 1024 * 1024) throw Error("目录素材超过 128 MiB，请通过完整资产库导入");
        const bytes = new Uint8Array(await f.arrayBuffer());
        const directorySource = directoryPath
          ? await (await import("../../platform/directorySources")).fingerprintDirectorySource(directoryPath, bytes)
          : undefined;
        let ext = f.name.includes(".") ? f.name.split(".").pop()! : extFromMime(f.type);
        // 扩展名认不出来（无后缀 / .bin 等）→ 按文件头识别，别一律归入「其他」
        if (kindFromExt(ext) === "other") ext = sniffExt(bytes) ?? ext;
        const kind = kindFromExt(ext);
        if (previous && previous.kind !== kind) throw Error("新版必须与原素材属于同一种媒体类型");
        const stored = await storeAssetFile(bytes, ext, kind);
        const item: AssetItem = {
          id: uid(),
          kind,
          name: f.name.replace(/\.[^.]+$/, ""),
          path: stored.path,
          thumb: stored.thumb,
          mime: f.type || mimeFromExt(ext),
          size: stored.size,
          width: stored.width,
          height: stored.height,
          folderId: null,
          source: "import",
          ...(previous ? { previousVersionId: previous.id } : {}),
          ...(directorySource ? { directorySource: { ...directorySource, ...(directoryBindingId ? { bindingId: directoryBindingId } : {}) } } : {}),
          boardId,
          createdAt: Date.now(),
        };
        set((s) => ({ items: [item, ...s.items] }));
        persist();
        return item;
      } catch (e) {
        toast(`导入「${f.name}」失败：${errMsg(e)}`, "err");
        return null;
      }
    },

    importFiles: async (files) => {
      let ok = 0;
      for (const f of files) {
        if (await get().importFileGetItem(f)) ok++;
      }
      if (ok) toast(`已导入 ${ok} 个文件`, "ok");
    },

    removeMany: async (ids) => {
      // 删除 → 回收站（不删磁盘文件）：误删可恢复；30 天后或回收站里手动彻底删除才动文件
      const setIds = new Set(ids);
      const doomed = get().items.filter((i) => setIds.has(i.id));
      const now = Date.now();
      set((s) => ({
        items: s.items.filter((i) => !setIds.has(i.id)),
        trash: [...doomed.map((i) => ({ ...i, deletedAt: now })), ...s.trash],
      }));
      persist();
    },

    restoreMany: (ids) => {
      const setIds = new Set(ids);
      set((s) => ({
        items: [...s.trash.filter((i) => setIds.has(i.id)).map(({ deletedAt: _d, ...rest }) => rest), ...s.items],
        trash: s.trash.filter((i) => !setIds.has(i.id)),
      }));
      persist();
    },

    purgeMany: (ids) => {
      const setIds = new Set(ids);
      const doomed = get().trash.filter((i) => setIds.has(i.id));
      set((s) => ({ trash: s.trash.filter((i) => !setIds.has(i.id)) }));
      persist();
      for (const it of doomed) if (!it.externalFile) void deleteAssetFile(it.path, it.thumb);
    },

    toggleFav: (id) => {
      set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, fav: !i.fav } : i)) }));
      persist();
    },

    moveTo: (ids, folderId) => {
      const setIds = new Set(ids);
      set((s) => ({ items: s.items.map((i) => (setIds.has(i.id) ? { ...i, folderId } : i)) }));
      persist();
    },

    rename: (id, name) => {
      set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, name } : i)) }));
      persist();
    },

    setTags: (id, tags) => {
      const clean = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
      set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, tags: clean.length ? clean : undefined } : i)) }));
      persist();
    },

    addTagMany: (ids, tag) => {
      const t = tag.trim();
      if (!t) return;
      const setIds = new Set(ids);
      set((s) => ({
        items: s.items.map((i) =>
          setIds.has(i.id) && !(i.tags ?? []).includes(t) ? { ...i, tags: [...(i.tags ?? []), t] } : i,
        ),
      }));
      persist();
    },

    createFolder: (name) => {
      const f: AssetFolder = { id: uid(8), name };
      set((s) => ({ folders: [...s.folders, f] }));
      persist();
      return f.id;
    },

    renameFolder: (id, name) => {
      set((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, name } : f)) }));
      persist();
    },

    deleteFolder: (id) => {
      set((s) => ({
        folders: s.folders.filter((f) => f.id !== id),
        items: s.items.map((i) => (i.folderId === id ? { ...i, folderId: null } : i)),
      }));
      persist();
    },

    patchItem: (id, patch) => {
      let changed = false;
      set((s) => ({
        items: s.items.map((i) => {
          if (i.id !== id) return i;
          const next = { ...i, ...patch };
          if (JSON.stringify(next) !== JSON.stringify(i)) {
            changed = true;
            return next;
          }
          return i;
        }),
      }));
      if (changed) persist();
    },

    registerEagleImport: async ({ absPath, size, ext, fingerprint, remote, link, lineage }) => {
      try {
        const kind = kindFromExt(ext);
        // 缩略图：图片/矢量/视频现场生成（失败不阻塞导入，卡片回落类型图标）
        let thumbPath: string | undefined;
        let width: number | undefined;
        let height: number | undefined;
        const wantsThumb = kind === "image" || kind === "vector" || kind === "video";
        if (wantsThumb && isTauri) {
          try {
            const blobUrl = await assetToBlobUrl(absPath, mimeFromExt(ext));
            const meta =
              kind === "video"
                ? await makeVideoThumb(blobUrl)
                : await makeImageThumb(blobUrl);
            if (meta) {
              const { writeFile } = await import("@tauri-apps/plugin-fs");
              const { join } = await import("@tauri-apps/api/path");
              const dir = await assetsDir();
              width = meta.width;
              height = meta.height;
              thumbPath = await join(dir, "thumbs", `${Date.now()}_${uid(6)}_${remote.id}.webp`);
              await writeFile(thumbPath, dataUrlToBytes(meta.thumb));
            }
          } catch (e) {
            console.warn("[assets] eagle thumb failed", e);
          }
        }
        const item: AssetItem = {
          id: uid(),
          kind,
          name: remote.name?.replace(/\.[^.]+$/, "") || "Eagle 素材",
          path: absPath,
          thumb: thumbPath,
          mime: mimeFromExt(ext),
          size,
          width,
          height,
          prompt: remote.annotation,
          annotation: remote.annotation,
          rating: remote.star || 0,
          tags: remote.tags.length ? [...remote.tags] : undefined,
          model: undefined,
          folderId: null,
          source: "eagle",
          contentHash: fingerprint.slice(0, 32),
          createdAt: Date.now(),
          ...(link ? { eagle: link } : {}),
          ...(lineage ? { lineage } : {}),
        };
        set((s) => ({ items: [item, ...s.items] }));
        persist();
        return item;
      } catch (e) {
        console.warn("[assets] eagle import failed", e);
        toast(`登记 Eagle 素材失败：${errMsg(e)}`, "err");
        return null;
      }
    },
  };
});
