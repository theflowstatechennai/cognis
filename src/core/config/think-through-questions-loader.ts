/**
 * Think-through Question Bank Loader
 *
 * What & why: loads the versioned question bank from `think_through_questions.json`
 * and exposes it through a typed API. The Think-through engine (content script)
 * selects questions by id; the side panel resolves an id back to its text. The text
 * therefore never has to travel on an event (ADR-025, ADR-019).
 *
 * Mirrors the gap-rules-loader / activation-profile-loader pattern. Local, static,
 * no network.
 */

import questionsJson from "./think_through_questions.json";
import { GapType } from "../types/gap.types";

export interface ThinkThroughSettings {
  readonly pauseThresholdMs: number;
  readonly gapRecencyMs: number;
  readonly maxPendingQuestions: number;
  readonly reSuggestCooldownMs: number;
  readonly expireAfterMs: number;
  readonly maxQuestionLength: number;
  readonly minViewDwellMs: number;
}

export interface ThinkThroughQuestion {
  readonly id: string;
  readonly text: string;
}

export interface ThinkThroughDimension {
  readonly label: string;
  readonly questions: readonly ThinkThroughQuestion[];
}

export interface ThinkThroughQuestionsConfig {
  readonly version: string;
  readonly note?: string;
  readonly settings: ThinkThroughSettings;
  readonly dimensions: Readonly<Record<GapType, ThinkThroughDimension>>;
}

const config: ThinkThroughQuestionsConfig = questionsJson as ThinkThroughQuestionsConfig;

export function getThinkThroughConfig(): ThinkThroughQuestionsConfig {
  return config;
}

export function getThinkThroughSettings(): ThinkThroughSettings {
  return config.settings;
}

/** Questions for a gap type, in bank order. */
export function getQuestionsForGap(gapType: GapType): readonly ThinkThroughQuestion[] {
  return config.dimensions[gapType]?.questions ?? [];
}

/** Human label for a gap type's dimension (for example "Audience"). */
export function getDimensionLabel(gapType: GapType): string {
  return config.dimensions[gapType]?.label ?? gapType;
}

/** Resolves a question id recorded in an event back to its text, or null if unknown. */
export function resolveQuestion(questionId: string): { gapType: GapType; text: string } | null {
  for (const gapType of Object.keys(config.dimensions) as GapType[]) {
    const q = config.dimensions[gapType].questions.find((x) => x.id === questionId);
    if (q) return { gapType, text: q.text };
  }
  return null;
}
