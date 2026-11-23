/**
 * Host half of the Model Cascade bundle.
 *
 * The structural `PluginContext` keeps this declaration dependency-free; the
 * real context is provided by the DSH/Cordis loader at runtime.
 */
export interface ModelTarget {
  provider: string;
  model: string;
}

export interface ModelCascadeSettings {
  enabled: boolean;
  mode: 'route' | 'plan';
  planReview: boolean;
  routeEscalate: boolean;
  decision: ModelTarget;
  complex: ModelTarget;
  simple: ModelTarget;
  strategy: ModelTarget;
  executor: ModelTarget;
}

export interface ModelCascadeRun {
  id: string;
  createdAt: number;
  prompt: string;
  enabled: boolean;
  mode: 'route' | 'plan';
  route: 'simple' | 'complex' | 'plan' | 'error';
  reason: string;
  decisionText: string;
  decisionProvider: string;
  decisionModel: string;
  decisionCached: boolean;
  strategyText: string;
  strategyProvider: string;
  strategyModel: string;
  reviewText: string;
  reviewVerdict: '' | 'pass' | 'revise';
  reviewFeedback: string;
  gateText: string;
  gateVerdict: '' | 'pass' | 'escalate';
  gateFeedback: string;
  executorProvider: string;
  executorModel: string;
  answer: string;
  revised: boolean;
  escalated: boolean;
  escalatedProvider: string;
  escalatedModel: string;
  usage: Record<string, number> | null;
  decisionUsage: Record<string, number> | null;
  strategyUsage: Record<string, number> | null;
  reviewUsage: Record<string, number> | null;
  revisionUsage: Record<string, number> | null;
  gateUsage: Record<string, number> | null;
  escalatedUsage: Record<string, number> | null;
  durationMs: number;
  decisionDurationMs: number;
  strategyDurationMs: number;
  reviewDurationMs: number;
  revisionDurationMs: number;
  gateDurationMs: number;
  escalatedDurationMs: number;
  executionDurationMs: number;
  error: string;
}

export interface ModelCascadeStats {
  runs: number;
  simple: number;
  complex: number;
  plan: number;
  escalated: number;
  tokens: number;
  decisionTokens: number;
  avgDurationMs: number;
  simpleShare: number;
}

export interface PluginContext {
  on(event: string, listener: (...args: any[]) => any, options?: any): () => void;
  effect(effect: () => any, label?: string): unknown;
  get(name: string): any;
  webServer: any;
  [key: string]: any;
}

export declare const inject: string[];

export declare function apply(ctx: PluginContext): void;
