/** 已下架图片背景修复的历史成品结构；仅供旧节点回读，不含运行入口。 */
import type { BackgroundEvaluation, BackgroundModel } from './backgroundFit';

type BackgroundSmoothParameters = {
  radius: number;
  colorThreshold: number;
  secondRadius?: number;
  secondColorThreshold?: number;
  passes: number;
  workingBytes: number;
};

type BackgroundRepairStatistics = {
  replacedFraction: number;
  protectedFraction: number;
  uncertainFraction: number;
  elapsedMs: number;
  repairedRegions?: number;
  retainedRegions?: number;
  unmatchedChoices?: number;
  unlistedRegions?: number;
  method?: 'smooth';
  smoothParameters?: BackgroundSmoothParameters;
};

export type BackgroundRepairInfo = {
  schemaVersion: 1;
  sourceNodeId: string;
  model: BackgroundModel;
  evaluation: BackgroundEvaluation;
  statistics: BackgroundRepairStatistics;
};
