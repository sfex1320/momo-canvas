/**
 * 三大设计宿主（Photoshop / CorelDRAW / Illustrator）MCP 双通道探测与防栅格化安全路由适配器。
 *
 * 核心安全铁律：
 * - 外部 `ps-mcp` 的 `place_image` 工具会在置入后强制执行 `rasterizeLayer`，破坏矢量与高分智能对象的二次无损缩放能力；
 * - 当目标包含 `svg-vector` / `smart-bitmap` 智能对象或印刷出血/安全参考线时，本适配器强制规避 `ps-mcp` 的 `place_image`，
 *   自动优先选用 `native-com` 无损桥，或先由 `psdSmartCodec` 生成带完整 `placedLayer` + `linkedFiles` + 参考线的 `.psd` 后再交由 MCP 打开续编。
 */
import type { CallerCtx, CapabilityDef } from '../capability/types.ts';
import type {
  HostAppsStatus,
  HostElementSpec,
  HostLayoutJob,
  HostLayoutResult,
  HostTargetAppId,
} from '../../platform/hostLayout.ts';
import type { ReplicaElement } from '../layoutReplica/types.ts';

/** 1:1 还原排版交付通道模式 */
export type ReplicaChannelMode = 'auto' | 'native-com' | 'mcp' | 'offline-file';

/** 已挂载的三大设计宿主外部 MCP 能力清单（保存注册表完整工具 ID 或工具名） */
export type McpHostCapabilities = {
  photoshop: string[];
  coreldraw: string[];
  illustrator: string[];
};

/** 最小能力描述子集（供扫描 `listCapabilities()` 或离线测试注入） */
export type McpCapabilityLike = Pick<
  CapabilityDef<unknown, unknown>,
  'id' | 'source' | 'title' | 'description' | 'localHost' | 'inputSchema'
>;

/** 能力总线桥接接口（解耦静态无后缀依赖，兼容 Vite 打包与 Node 原生 strip-types） */
export interface McpCapabilityRegistryBridge {
  listCapabilities: () => ReadonlyArray<McpCapabilityLike>;
  executeCapability?: (
    id: string,
    rawArgs: unknown,
    ctx: CallerCtx,
  ) => Promise<{ kind: string; text?: string; data?: unknown; error?: string }>;
}

/** 安全交付路由请求输入 */
export interface SafeDeliveryRouteRequest {
  target: HostTargetAppId | 'offline-psd';
  channel?: ReplicaChannelMode;
  hostApps?: HostAppsStatus;
  mcpCapabilities?: McpHostCapabilities;
  elements?: ReadonlyArray<Pick<ReplicaElement, 'kind' | 'role'>>;
  bleedMm?: number;
  safeMm?: number;
}

/** 安全交付路由决策输出 */
export interface SafeDeliveryRouteDecision {
  resolvedChannel: 'native-com' | 'mcp' | 'offline-file';
  target: HostTargetAppId | 'offline-psd';
  prepareSmartPsdBeforeMcp: boolean;
  avoidedRasterizingPlaceImage: boolean;
  mcpToolsToUse: string[];
  reason: string;
}

/** 单步标准化 MCP 宿主工具调用描述 */
export interface McpToolCallStep {
  capabilityId: string;
  serverHint: HostTargetAppId;
  toolName: string;
  args: Record<string, unknown>;
}

/** MCP 执行端口（支持离线单测注入自定义 `callTool` 桩） */
export interface McpExecutionPorts {
  callTool?: (
    step: McpToolCallStep,
    signal?: AbortSignal,
  ) => Promise<{ text: string; data?: unknown }>;
  signal?: AbortSignal;
}

/** Photoshop MCP 严禁调用的破坏性栅格化工具黑名单 */
const PS_FORBIDDEN_RASTERIZING_TOOLS = new Set(['place_image', 'rasterize_layer', 'flatten_image']);

let boundRegistry: McpCapabilityRegistryBridge | null = null;
let productionRegistry = false;

/**
 * 显式绑定能力注册表桥（供运行期或离线单测直接挂载真实 `listCapabilities` / `executeCapability`）
 */
export function bindMcpCapabilityRegistry(bridge: McpCapabilityRegistryBridge | null): void {
  boundRegistry = bridge;
  productionRegistry = false;
}

/**
 * 按需异步连接内置能力总线（Vite / esbuild 环境自动命中真实 `capability/index`，纯 Node 无打包环境优雅兜底）
 */
export async function ensureMcpCapabilityRegistry(): Promise<McpCapabilityRegistryBridge | null> {
  if (boundRegistry) {
    return boundRegistry;
  }
  const [registry, { useSettings }] = await Promise.all([
    import('../capability/index'),
    import('../stores/settingsStore'),
  ]);
  productionRegistry = true;
  boundRegistry = {
    executeCapability: registry.executeCapability,
    listCapabilities: () => {
      const allowed = useSettings.getState().settings.mcp.servers.filter(server => {
        if (!server.enabled || server.localHost) return false;
        try {
          const url = new URL(server.url);
          return (url.protocol === 'http:' || url.protocol === 'https:') &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password;
        } catch { return false; }
      });
      return registry.listCapabilities().filter(cap => cap.source === 'mcp' && !cap.localHost &&
        allowed.some(server => parseMcpCapabilityId(cap.id)?.serverId === server.id.replace(/[^a-zA-Z0-9_-]/g, '_')));
    },
  };
  return boundRegistry;
}

/** 从 MCP 能力 ID（`mcp__<server>__<tool>`）提取 `<server>` 与 `<tool>` */
export function parseMcpCapabilityId(
  id: string,
): { serverId: string; toolName: string } | null {
  if (!id.startsWith('mcp__')) {
    return null;
  }
  const rest = id.slice(5);
  const sepIdx = rest.indexOf('__');
  if (sepIdx <= 0 || sepIdx + 2 >= rest.length) {
    return null;
  }
  return {
    serverId: rest.slice(0, sepIdx),
    toolName: rest.slice(sepIdx + 2),
  };
}

function classifyMcpHostServer(
  serverId: string,
  title = '',
  description = '',
): HostTargetAppId | null {
  const s = serverId.toLowerCase();
  const meta = `${title} ${description}`.toLowerCase();

  if (
    /(?:^|[_-])(?:ps|photoshop)(?:[_-]|$)/.test(s) ||
    s.includes('photoshop') ||
    meta.includes('photoshop') ||
    meta.includes('ps-mcp') ||
    meta.includes('ps_mcp')
  ) {
    return 'photoshop';
  }
  if (
    /(?:^|[_-])(?:cdr|coreldraw|corel)(?:[_-]|$)/.test(s) ||
    s.includes('coreldraw') ||
    meta.includes('coreldraw')
  ) {
    return 'coreldraw';
  }
  if (
    /(?:^|[_-])(?:ai|illustrator)(?:[_-]|$)/.test(s) ||
    s.includes('illustrator') ||
    meta.includes('illustrator')
  ) {
    return 'illustrator';
  }
  return null;
}

/**
 * 扫描 `listCapabilities()` 中 `source === 'mcp'` 的已注册外部工具，自动识别三大宿主工具集
 */
export function detectMountedHostMcpCapabilities(
  capabilities?: ReadonlyArray<McpCapabilityLike>,
): McpHostCapabilities {
  const sourceList = capabilities ?? boundRegistry?.listCapabilities() ?? [];
  const result: McpHostCapabilities = {
    photoshop: [],
    coreldraw: [],
    illustrator: [],
  };

  for (const cap of sourceList) {
    if (cap.source !== 'mcp') {
      continue;
    }
    const parsed = parseMcpCapabilityId(cap.id);
    const serverId = parsed?.serverId ?? cap.id;
    const host = classifyMcpHostServer(serverId) ?? classifyMcpHostServer('', cap.title, cap.description);
    if (host) {
      result[host].push(cap.id);
    }
  }

  return result;
}

/** 在宿主 MCP 工具列表中查找指定裸工具名（同时兼容传入完整 `mcp__srv__tool` 或裸 `tool`） */
export function findMcpToolCapabilityId(
  toolEntries: readonly string[],
  wantedToolName: string,
): string | undefined {
  const target = wantedToolName.trim().toLowerCase();
  for (const entry of toolEntries) {
    const lower = entry.trim().toLowerCase();
    if (lower === target || lower.endsWith(`__${target}`)) {
      return entry;
    }
  }
  return undefined;
}

function findFirstAvailableMcpTool(
  toolEntries: readonly string[],
  candidates: readonly string[],
): { capabilityId: string; toolName: string } | undefined {
  for (const name of candidates) {
    const id = findMcpToolCapabilityId(toolEntries, name);
    if (id) {
      return { capabilityId: id, toolName: name };
    }
  }
  return undefined;
}

/**
 * 决策最安全的无损交付通道路由：
 * - 当目标为 `photoshop` 且检测到外部 `ps-mcp` 含有会栅格化图层的 `place_image`，或版式含智能对象/出血参考线时：
 *   1. `'auto'` 模式下若本机 Photoshop COM 可用，优先选用 `'native-com'` 无损桥并标记 `avoidedRasterizingPlaceImage: true`；
 *   2. 若走 `'mcp'` 通道，则强制启用 `prepareSmartPsdBeforeMcp: true` 先由 `psdSmartCodec` 生成含原生智能对象与参考线的 `.psd`，
 *      再交由 `ps-mcp` 的非破坏打开工具续编，全程 0 次调用 `place_image`！
 */
export function resolveSafeDeliveryRoute(
  req: SafeDeliveryRouteRequest,
): SafeDeliveryRouteDecision {
  const channel: ReplicaChannelMode = req.channel ?? 'auto';
  const hostApps: HostAppsStatus = req.hostApps ?? {
    photoshop: false,
    coreldraw: false,
    illustrator: false,
  };
  const mcp: McpHostCapabilities = req.mcpCapabilities ?? {
    photoshop: [],
    coreldraw: [],
    illustrator: [],
  };

  if (req.target === 'offline-psd' || channel === 'offline-file') {
    return {
      resolvedChannel: 'offline-file',
      target: req.target,
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: false,
      mcpToolsToUse: [],
      reason: '使用离线增强智能对象 PSD 编码器直出文件',
    };
  }

  const targetApp: HostTargetAppId = req.target;
  const nativeAvailable = hostApps[targetApp] === true;
  const hostMcpList = mcp[targetApp] ?? [];
  const hasMcpTools = hostMcpList.length > 0;

  const hasSmartObject = (req.elements ?? []).some(
    (e) => e.kind === 'svg-vector' || e.kind === 'smart-bitmap',
  );
  const hasGuides = (req.bleedMm ?? 0) > 0 || (req.safeMm ?? 0) > 0;
  const psMcpHasPlaceImage =
    targetApp === 'photoshop' &&
    Boolean(findMcpToolCapabilityId(mcp.photoshop, 'place_image'));

  // 显式要求 native-com
  if (channel === 'native-com') {
    if (nativeAvailable) {
      return {
        resolvedChannel: 'native-com',
        target: targetApp,
        prepareSmartPsdBeforeMcp: false,
        avoidedRasterizingPlaceImage: psMcpHasPlaceImage && hasSmartObject,
        mcpToolsToUse: [],
        reason: `使用本机 ${targetApp} 原生 COM 无损排版桥`,
      };
    }
    return {
      resolvedChannel: 'offline-file',
      target: targetApp,
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: psMcpHasPlaceImage,
      mcpToolsToUse: [],
      reason: `未检测到本机 ${targetApp}，已回退离线增强 PSD 输出`,
    };
  }

  // 针对 Photoshop 的防栅格化专项路由
  if (targetApp === 'photoshop') {
    const safePsMcpTools = hostMcpList.filter((entry) => {
      const parsed = parseMcpCapabilityId(entry);
      const name = (parsed?.toolName ?? entry).toLowerCase();
      return !PS_FORBIDDEN_RASTERIZING_TOOLS.has(name);
    });
    const openTool = findFirstAvailableMcpTool(safePsMcpTools, [
      'open_document',
      'open_file',
      'open_psd',
    ]);
    const needsLosslessProtection =
      psMcpHasPlaceImage || hasSmartObject || hasGuides;

    if (channel === 'mcp') {
      if (openTool) {
        return {
          resolvedChannel: 'mcp',
          target: 'photoshop',
          prepareSmartPsdBeforeMcp: true,
          avoidedRasterizingPlaceImage: needsLosslessProtection,
          mcpToolsToUse: [openTool.capabilityId],
          reason:
            '已启用 ps-mcp 防栅格化保护：先由 psdSmartCodec 生成原生智能对象与参考线 PSD，规避 place_image 栅格化缺陷后再交 MCP 打开续编',
        };
      }
      return {
        resolvedChannel: 'offline-file',
        target: 'photoshop',
        prepareSmartPsdBeforeMcp: false,
        avoidedRasterizingPlaceImage: false,
        mcpToolsToUse: [],
        reason: '未挂载 Photoshop MCP 工具，自动回退离线增强智能对象 PSD',
      };
    }

    // channel === 'auto'
    if (nativeAvailable) {
      return {
        resolvedChannel: 'native-com',
        target: 'photoshop',
        prepareSmartPsdBeforeMcp: false,
        avoidedRasterizingPlaceImage: hasMcpTools && needsLosslessProtection,
        mcpToolsToUse: [],
        reason: hasMcpTools && needsLosslessProtection
          ? '检测到智能对象/出血参考线或 ps-mcp place_image 栅格化风险，自动优选本机 Photoshop 原生无损桥'
          : '使用本机 Photoshop 原生无损排版桥',
      };
    }

    if (hasMcpTools && openTool) {
      return {
        resolvedChannel: 'mcp',
        target: 'photoshop',
        prepareSmartPsdBeforeMcp: true,
        avoidedRasterizingPlaceImage: true,
        mcpToolsToUse: [openTool.capabilityId],
        reason:
          '先由 psdSmartCodec 写出智能对象与参考线 PSD（规避 place_image 栅格化），再经 Photoshop MCP 打开',
      };
    }

    return {
      resolvedChannel: 'offline-file',
      target: 'photoshop',
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: psMcpHasPlaceImage,
      mcpToolsToUse: [],
      reason: '本机未安装 Photoshop，已自动产出无损智能对象与出血参考线 PSD',
    };
  }

  // CorelDRAW 与 Illustrator 双通道决策
  if (channel === 'mcp') {
    if (hasMcpTools) {
      return {
        resolvedChannel: 'mcp',
        target: targetApp,
        prepareSmartPsdBeforeMcp: false,
        avoidedRasterizingPlaceImage: false,
        mcpToolsToUse: [...hostMcpList],
        reason: `通过已挂载的 ${targetApp} MCP 工具集执行分层矢量排版`,
      };
    }
    if (nativeAvailable) {
      return {
        resolvedChannel: 'native-com',
        target: targetApp,
        prepareSmartPsdBeforeMcp: false,
        avoidedRasterizingPlaceImage: false,
        mcpToolsToUse: [],
        reason: `未挂载 ${targetApp} MCP，已回退本机原生排版桥`,
      };
    }
    return {
      resolvedChannel: 'offline-file',
      target: targetApp,
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: false,
      mcpToolsToUse: [],
      reason: `未检测到 ${targetApp} MCP 或本机软件，已回退离线增强 PSD 输出`,
    };
  }

  // channel === 'auto' (CorelDRAW / Illustrator)
  if (nativeAvailable) {
    return {
      resolvedChannel: 'native-com',
      target: targetApp,
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: false,
      mcpToolsToUse: [],
      reason: `使用本机 ${targetApp} 原生 COM 无损分层排版桥`,
    };
  }
  if (hasMcpTools) {
    return {
      resolvedChannel: 'mcp',
      target: targetApp,
      prepareSmartPsdBeforeMcp: false,
      avoidedRasterizingPlaceImage: false,
      mcpToolsToUse: [...hostMcpList],
      reason: `使用已挂载的 ${targetApp} MCP 通道执行分层排版`,
    };
  }
  return {
    resolvedChannel: 'offline-file',
    target: targetApp,
    prepareSmartPsdBeforeMcp: false,
    avoidedRasterizingPlaceImage: false,
    mcpToolsToUse: [],
    reason: `本机未安装 ${targetApp}，已自动回退生成含智能对象与出血参考线的增强 PSD`,
  };
}

function buildElementArgs(el: HostElementSpec): Record<string, unknown> {
  return {
    id: el.id,
    name: el.name,
    role: el.role,
    xMm: el.xMm,
    yMm: el.yMm,
    widthMm: el.widthMm,
    heightMm: el.heightMm,
    opacity: el.opacity ?? 1,
    ...(el.shape ? { shape: el.shape } : {}),
    ...(el.cornerRadiusMm !== undefined ? { cornerRadiusMm: el.cornerRadiusMm } : {}),
    ...(el.fillHex ? { fillHex: el.fillHex } : {}),
    ...(el.gradientStops ? { gradientStops: el.gradientStops } : {}),
    ...(el.strokeHex ? { strokeHex: el.strokeHex } : {}),
    ...(el.strokeWidthMm !== undefined ? { strokeWidthMm: el.strokeWidthMm } : {}),
    ...(el.assetPath ? { path: el.assetPath, assetPath: el.assetPath } : {}),
    ...(el.text !== undefined ? { text: el.text } : {}),
    ...(el.fontPostScriptName ? { fontPostScriptName: el.fontPostScriptName } : {}),
    ...(el.fontFamily ? { fontFamily: el.fontFamily } : {}),
    ...(el.fontSizePt !== undefined ? { fontSizePt: el.fontSizePt } : {}),
    ...(el.lineHeightRatio !== undefined ? { lineHeightRatio: el.lineHeightRatio } : {}),
    ...(el.letterSpacingEm !== undefined ? { letterSpacingEm: el.letterSpacingEm } : {}),
    ...(el.colorHex ? { colorHex: el.colorHex } : {}),
    ...(el.align ? { align: el.align } : {}),
    ...(el.rotationDeg !== undefined ? { rotationDeg: el.rotationDeg } : {}),
  };
}

/**
 * 为三大宿主构建标准化的 MCP 工具调用步骤序列：
 * - `photoshop`：严格执行防栅格化策略，绝不生成 `place_image` 步骤；仅打开由 `psdSmartCodec` 预生成的无损 `.psd` 并在需要时导出预览；
 * - `coreldraw`：`create_document` -> `add_guideline` -> `create_layer` -> 四路元素创建/导入 -> `save_document` / `render_preview`；
 * - `illustrator`：`create_document` -> `manage_layers` -> 四路元素创建/`import_svg_as_editable`/`place_image`/`create_text_frame` -> `save_document` / `export`。
 */
export function buildMcpLayoutSteps(
  job: HostLayoutJob,
  mcpCaps: McpHostCapabilities,
  _route?: Partial<SafeDeliveryRouteDecision>,
): McpToolCallStep[] {
  const steps: McpToolCallStep[] = [];
  const sortedElements = [...job.elements].sort((a, b) => a.zIndex - b.zIndex);

  if (job.targetApp === 'photoshop') {
    const psList = mcpCaps.photoshop.filter((entry) => {
      const parsed = parseMcpCapabilityId(entry);
      const name = (parsed?.toolName ?? entry).toLowerCase();
      return !PS_FORBIDDEN_RASTERIZING_TOOLS.has(name);
    });

    const openHit = findFirstAvailableMcpTool(psList, [
      'open_document',
      'open_file',
      'open_psd',
    ]);
    if (openHit && job.outputDocumentPath) {
      steps.push({
        capabilityId: openHit.capabilityId,
        serverHint: 'photoshop',
        toolName: openHit.toolName,
        args: { path: job.outputDocumentPath, filePath: job.outputDocumentPath },
      });
    }

    if (openHit && job.outputDocumentPath && job.previewPngPath) {
      const exportHit = findFirstAvailableMcpTool(psList, [
        'export_preview',
        'export_png',
        'render_preview',
      ]);
      if (exportHit) {
        steps.push({
          capabilityId: exportHit.capabilityId,
          serverHint: 'photoshop',
          toolName: exportHit.toolName,
          args: { path: job.previewPngPath, format: 'png' },
        });
      }
    }

    return steps;
  }

  if (job.targetApp === 'coreldraw') {
    const cdrList = mcpCaps.coreldraw;
    const createDoc = findFirstAvailableMcpTool(cdrList, ['create_document']);
    if (createDoc) {
      steps.push({
        capabilityId: createDoc.capabilityId,
        serverHint: 'coreldraw',
        toolName: createDoc.toolName,
        args: {
          name: job.title ?? '1:1 还原排版',
          widthMm: job.page.trimWidthMm,
          heightMm: job.page.trimHeightMm,
          bleedMm: job.page.bleedMm,
          dpi: job.page.dpi,
          colorMode: job.page.colorMode ?? 'CMYK',
        },
      });
    }

    const addGuide = findFirstAvailableMcpTool(cdrList, ['add_guideline', 'create_guidelines', 'add_guides']);
    if (addGuide && (job.page.bleedMm > 0 || job.page.safeMm > 0)) {
      steps.push({
        capabilityId: addGuide.capabilityId,
        serverHint: 'coreldraw',
        toolName: addGuide.toolName,
        args: {
          trimWidthMm: job.page.trimWidthMm,
          trimHeightMm: job.page.trimHeightMm,
          bleedMm: job.page.bleedMm,
          safeMm: job.page.safeMm,
        },
      });
    }

    const createLayer = findFirstAvailableMcpTool(cdrList, ['create_layer', 'manage_layers']);
    if (createLayer) {
      steps.push({
        capabilityId: createLayer.capabilityId,
        serverHint: 'coreldraw',
        toolName: createLayer.toolName,
        args: { name: '1:1 分层排版' },
      });
    }

    for (const el of sortedElements) {
      if (el.kind === 'parametric-vector') {
        const shapeTool =
          el.shape === 'ellipse'
            ? findFirstAvailableMcpTool(cdrList, ['create_ellipse', 'create_rectangle'])
            : el.shape === 'line'
              ? findFirstAvailableMcpTool(cdrList, ['create_line', 'create_rectangle'])
              : findFirstAvailableMcpTool(cdrList, ['create_rectangle']);
        if (shapeTool) {
          steps.push({
            capabilityId: shapeTool.capabilityId,
            serverHint: 'coreldraw',
            toolName: shapeTool.toolName,
            args: buildElementArgs(el),
          });
        }
      } else if (el.kind === 'svg-vector') {
        const svgTool = findFirstAvailableMcpTool(cdrList, [
          'import_svg',
          'import_svg_as_editable',
        ]);
        if (svgTool) {
          steps.push({
            capabilityId: svgTool.capabilityId,
            serverHint: 'coreldraw',
            toolName: svgTool.toolName,
            args: buildElementArgs(el),
          });
        }
      } else if (el.kind === 'smart-bitmap') {
        const imgTool = findFirstAvailableMcpTool(cdrList, ['import_image', 'place_image']);
        if (imgTool) {
          steps.push({
            capabilityId: imgTool.capabilityId,
            serverHint: 'coreldraw',
            toolName: imgTool.toolName,
            args: buildElementArgs(el),
          });
        }
      } else if (el.kind === 'editable-text') {
        const txtTool = findFirstAvailableMcpTool(cdrList, ['create_text_frame', 'create_text']);
        if (txtTool) {
          steps.push({
            capabilityId: txtTool.capabilityId,
            serverHint: 'coreldraw',
            toolName: txtTool.toolName,
            args: buildElementArgs(el),
          });
        }
      }
    }

    const saveDoc = findFirstAvailableMcpTool(cdrList, ['save_document', 'export_document']);
    if (saveDoc && job.outputDocumentPath) {
      steps.push({
        capabilityId: saveDoc.capabilityId,
        serverHint: 'coreldraw',
        toolName: saveDoc.toolName,
        args: { path: job.outputDocumentPath },
      });
    }

    const previewTool = findFirstAvailableMcpTool(cdrList, ['render_preview', 'export']);
    if (previewTool && job.previewPngPath) {
      steps.push({
        capabilityId: previewTool.capabilityId,
        serverHint: 'coreldraw',
        toolName: previewTool.toolName,
        args: { path: job.previewPngPath, dpi: job.page.dpi },
      });
    }

    return steps;
  }

  // Illustrator MCP 序列适配
  const aiList = mcpCaps.illustrator;
  const aiCreateDoc = findFirstAvailableMcpTool(aiList, ['create_document']);
  if (aiCreateDoc) {
    steps.push({
      capabilityId: aiCreateDoc.capabilityId,
      serverHint: 'illustrator',
      toolName: aiCreateDoc.toolName,
      args: {
        name: job.title ?? '1:1 还原排版',
        widthMm: job.page.trimWidthMm,
        heightMm: job.page.trimHeightMm,
        bleedMm: job.page.bleedMm,
        colorMode: job.page.colorMode ?? 'CMYK',
      },
    });
  }

  const aiGuide = findFirstAvailableMcpTool(aiList, ['add_guideline', 'create_guidelines', 'add_guides']);
  if (aiGuide && (job.page.bleedMm > 0 || job.page.safeMm > 0)) {
    steps.push({
      capabilityId: aiGuide.capabilityId, serverHint: 'illustrator', toolName: aiGuide.toolName,
      args: { trimWidthMm: job.page.trimWidthMm, trimHeightMm: job.page.trimHeightMm,
        bleedMm: job.page.bleedMm, safeMm: job.page.safeMm },
    });
  }
  const aiLayer = findFirstAvailableMcpTool(aiList, ['manage_layers', 'create_layer']);
  if (aiLayer) {
    steps.push({
      capabilityId: aiLayer.capabilityId,
      serverHint: 'illustrator',
      toolName: aiLayer.toolName,
      args: { action: 'create', name: '1:1 分层排版' },
    });
  }

  for (const el of sortedElements) {
    if (el.kind === 'parametric-vector') {
      const shapeTool =
        el.shape === 'ellipse'
          ? findFirstAvailableMcpTool(aiList, ['create_ellipse', 'create_rectangle'])
          : el.shape === 'line'
            ? findFirstAvailableMcpTool(aiList, ['create_line', 'create_rectangle'])
            : findFirstAvailableMcpTool(aiList, ['create_rectangle']);
      if (shapeTool) {
        steps.push({
          capabilityId: shapeTool.capabilityId,
          serverHint: 'illustrator',
          toolName: shapeTool.toolName,
          args: buildElementArgs(el),
        });
      }
    } else if (el.kind === 'svg-vector') {
      const svgTool = findFirstAvailableMcpTool(aiList, [
        'import_svg_as_editable',
        'import_svg',
      ]);
      if (svgTool) {
        steps.push({
          capabilityId: svgTool.capabilityId,
          serverHint: 'illustrator',
          toolName: svgTool.toolName,
          args: buildElementArgs(el),
        });
      }
    } else if (el.kind === 'smart-bitmap') {
      const imgTool = findFirstAvailableMcpTool(aiList, ['place_image', 'import_image']);
      if (imgTool) {
        steps.push({
          capabilityId: imgTool.capabilityId,
          serverHint: 'illustrator',
          toolName: imgTool.toolName,
          args: buildElementArgs(el),
        });
      }
    } else if (el.kind === 'editable-text') {
      const txtTool = findFirstAvailableMcpTool(aiList, ['create_text_frame']);
      if (txtTool) {
        steps.push({
          capabilityId: txtTool.capabilityId,
          serverHint: 'illustrator',
          toolName: txtTool.toolName,
          args: buildElementArgs(el),
        });
      }
    }
  }

  const aiSave = findFirstAvailableMcpTool(aiList, ['save_document']);
  if (aiSave && job.outputDocumentPath) {
    steps.push({
      capabilityId: aiSave.capabilityId,
      serverHint: 'illustrator',
      toolName: aiSave.toolName,
      args: { path: job.outputDocumentPath },
    });
  }

  const aiExport = findFirstAvailableMcpTool(aiList, ['export', 'render_preview']);
  if (aiExport && job.previewPngPath) {
    steps.push({
      capabilityId: aiExport.capabilityId,
      serverHint: 'illustrator',
      toolName: aiExport.toolName,
      args: { path: job.previewPngPath, format: 'png', dpi: job.page.dpi },
    });
  }

  return steps;
}

/**
 * 执行宿主 MCP 标准化工具序列（内置 Photoshop 防栅格化硬断言守卫）
 */
export async function executeMcpHostLayout(
  job: HostLayoutJob,
  mcpCaps: McpHostCapabilities,
  route?: Partial<SafeDeliveryRouteDecision>,
  ports?: McpExecutionPorts,
): Promise<HostLayoutResult> {
  const signal = ports?.signal;
  signal?.throwIfAborted();

  // Keep all stateful operations on the same server. A missing tool cannot be borrowed
  // from a different host connection midway through a document.
  const entries = mcpCaps[job.targetApp];
  const byServer = new Map<string, string[]>();
  for (const entry of entries) {
    const server = parseMcpCapabilityId(entry)?.serverId ?? '';
    const list = byServer.get(server) ?? [];
    list.push(entry);
    byServer.set(server, list);
  }
  const validate = (steps: McpToolCallStep[]) => {
    if (!steps.length) return false;
    if (job.targetApp === 'photoshop') return ['open_document', 'open_file', 'open_psd'].includes(steps[0].toolName);
    const elements = steps.filter(step => typeof step.args.id === 'string');
    return steps[0].toolName === 'create_document' && steps.some(step => step.toolName === 'save_document') &&
      (!(job.page.bleedMm || job.page.safeMm) || steps.some(step => ['add_guideline', 'create_guidelines', 'add_guides'].includes(step.toolName))) &&
      elements.length === job.elements.length && job.elements.every(el => (
        (el.kind !== 'svg-vector' && el.kind !== 'smart-bitmap') || Boolean(el.assetPath)
      ));
  };
  const steps = [...byServer.values()].map(list => buildMcpLayoutSteps(job, { ...mcpCaps, [job.targetApp]: list }, route)).find(validate);
  if (!steps) throw Error('宿主 MCP 缺少完整的分层排版或打开工程工具');
  const warnings: string[] = [];

  const callStep =
    ports?.callTool ??
    (async (step: McpToolCallStep, sig?: AbortSignal) => {
      const reg = await ensureMcpCapabilityRegistry();
      if (!reg?.executeCapability) {
        throw new Error(`当前未连接能力执行总线，无法调用外部 MCP 工具 ${step.capabilityId}`);
      }
      const definition = reg.listCapabilities().find(cap => cap.id === step.capabilityId);
      if (productionRegistry && !definition) throw Error('本机 MCP 连接已变更或已停用');
      const schema = definition?.inputSchema;
      const properties = schema?.properties;
      const args = properties && Object.keys(properties).length
        ? Object.fromEntries(Object.entries(step.args).filter(([key]) => Object.prototype.hasOwnProperty.call(properties, key)))
        : step.args;
      if (schema?.required?.some(key => !Object.prototype.hasOwnProperty.call(args, key))) throw Error('宿主 MCP 工具的必填参数与当前版本不兼容');
      const outcome = await reg.executeCapability(step.capabilityId, args, {
        channel: 'external',
        signal: sig,
      });
      if (outcome.kind === 'error') {
        throw new Error(outcome.error ?? `MCP 工具 ${step.toolName} 执行失败`);
      }
      if (outcome.kind === 'blocked') {
        throw new Error(`MCP 工具 ${step.toolName} 被预算策略拦截`);
      }
      if (outcome.kind !== 'done') throw Error('宿主 MCP 工具未执行');
      return { text: outcome.text ?? '', data: outcome.data };
    });

  for (const step of steps) {
    signal?.throwIfAborted();
    if (
      step.serverHint === 'photoshop' &&
      PS_FORBIDDEN_RASTERIZING_TOOLS.has(step.toolName.toLowerCase())
    ) {
      throw new Error(
        `安全拦截：禁止在 Photoshop MCP 通道调用会破坏智能对象的栅格化工具「${step.toolName}」`,
      );
    }
    await callStep(step, signal);
  }

  if (route?.avoidedRasterizingPlaceImage) {
    warnings.push('已自动规避外部 ps-mcp 的 place_image 栅格化操作，保留原生智能对象与出血参考线');
  }

  return {
    targetApp: job.targetApp,
    documentPath: job.outputDocumentPath,
    previewPngPath: job.previewPngPath,
    bytes: 0,
    warnings,
  };
}
