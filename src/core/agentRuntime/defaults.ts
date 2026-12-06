/** 助手偏好与规划共用的静态默认值；保持启动路径不依赖规划实现。 */
export const DEFAULT_AGENT_LIMITS = { maxCalls: 12, maxCost: 10, maxRetries: 1, maxParallel: 2, perModelParallel: 1, timeoutMs: 600_000, allowUnknownCost: false };
