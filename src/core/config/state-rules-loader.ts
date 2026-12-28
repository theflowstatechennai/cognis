import rules from './state_engine_rules.json';

export interface StateThresholds {
  coasting: number;
  stretch: number;
  overload: number;
}

export interface StateEngineHysteresis {
  cooldownMs: number;
  requiredSustainedMeasurements: number;
}

export interface WpmDeviationConfig {
  coastingAbovePercent: number;
  overloadBelowPercent: number;
  stretchTolerancePercent: number;
}

export interface StateBaselineConfig {
  emaAlpha: number;
  minSamplesBeforeBaseline: number;
  wpmDeviation: WpmDeviationConfig;
}

export interface StateSamplingConfig {
  /** Typing speed is averaged over this much recent time, so one quick word is not a change of pace. */
  speedWindowMs: number;
  /** Deletions and pauses older than this no longer count. */
  revisionWindowMs: number;
  /** At most one baseline sample per interval. */
  baselineIntervalMs: number;
  /** At most one state evaluation per interval while typing (pauses are always evaluated). */
  measurementIntervalMs: number;
}

export const DEFAULT_SAMPLING: StateSamplingConfig = {
  speedWindowMs: 15_000,
  revisionWindowMs: 60_000,
  baselineIntervalMs: 5_000,
  measurementIntervalMs: 2_000,
};

export interface StateEngineRules {
  version: string;
  note?: string;
  thresholds: {
    velocity: StateThresholds;
    revisionRate: StateThresholds;
    pauseDurationMs: StateThresholds;
  };
  baseline?: StateBaselineConfig;
  sampling?: StateSamplingConfig;
  /** Below this confidence a state is an early guess and is not shown to the user. */
  display?: { minShownConfidence: number };
  hysteresis: StateEngineHysteresis;
}

export class StateRulesLoader {
  public static load(): StateEngineRules {
    // In a full implementation, we could validate against the JSON schema here
    return rules as StateEngineRules;
  }
}
