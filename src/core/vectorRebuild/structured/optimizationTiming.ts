import type { ParallelFitDiagnostics } from './parallelFit';
/** 只随本次运行的进度发送；不进入 plan、候选快照或阶段缓存键。 */
export interface OptimizationTiming {
  snapshot:number; renderOriginal:number; candidatePaths:number; refit:number; simplify:number; pathGuard:number;
  absorb:number; adjacent:number; nearby:number; continuous:number; renderCandidate:number; guard:number; metrics:number; core:number; total:number;
  parallel:ParallelFitDiagnostics;
}
export function optimizationTiming():OptimizationTiming {
  return {snapshot:0,renderOriginal:0,candidatePaths:0,refit:0,simplify:0,pathGuard:0,absorb:0,adjacent:0,nearby:0,continuous:0,renderCandidate:0,guard:0,metrics:0,core:0,total:0,parallel:{mode:'serial',threads:1}};
}
export type OptimizationPhase=Exclude<keyof OptimizationTiming,'parallel'>;
