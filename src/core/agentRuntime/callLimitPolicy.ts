/** 产品上限与提交闸错误；保持无依赖，避免请求计数模块的初始化循环。 */
export const AGENT_MAX_CALLS = 100;
export const AGENT_MAX_COST = 10000;
export const AGENT_COST_LIMIT_ERROR = "已达到本任务费用上限";
export const AGENT_MAX_RETRIES = 3;
export const AGENT_CALL_LIMIT_ERROR = '已达到本任务请求次数上限';
