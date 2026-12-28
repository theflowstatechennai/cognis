/**
 * ThinkThroughEngine — Surface A question selection for the side panel
 *
 * What & why: when the user pauses to think and a gap was recently detected, this
 * engine picks one fixed question from the bundled bank and publishes
 * `thinkthrough.suggested` (ADR-025). The side panel renders it. The engine owns no
 * DOM and no storage; it consumes `gap.detected` and `pause.detected`, and it
 * replaces the retired in-page ghost-text engine.
 *
 * Deterministic and local: selection is an O(1) config lookup with a rotation
 * cursor. No model, no network, no text derived from what the user typed. The
 * event carries only `{ interventionId, gapType, questionId }`; the panel resolves
 * the id to text from the same bank (ADR-019).
 *
 * Evaluation conditions (docs/evaluation/think-through-evaluation-plan.md §4): the
 * engine runs identically in every session so opportunities are comparable. When
 * the session is assigned `off` (and the user has not enabled it), or the user has
 * disabled it, an eligible question is published as `thinkthrough.withheld`
 * instead of `suggested`. The engine never decides the assignment; it only
 * consumes `thinkthrough.condition_assigned` and `thinkthrough.condition_overridden`.
 *
 * Gating (all from config, none hard-coded): pause >= pauseThresholdMs, a gap seen
 * within gapRecencyMs in the same session, no unresolved question already pending
 * for that gap, a per-gap cooldown after any offer, a cap on pending questions
 * (the oldest is dismissed as `superseded`), and expiry of stale questions.
 *
 * Cross-tab: `suggested` / `withheld` events from other tabs (which arrive over the
 * bridge) update this instance's pending set and cooldowns, so two chat tabs do not
 * offer the same dimension twice.
 */

import {
  EventBusContract,
  Clock,
  EventIdFactory,
  createDomainEvent,
} from "../../core/event-bus";
import { GapType } from "../../core/types/gap.types";
import { SessionId, Timestamp } from "../../core/types/session.types";
import {
  ThinkThroughQuestionsConfig,
  getThinkThroughConfig,
} from "../../core/config/think-through-questions-loader";
import { ThinkThroughDismissReason } from "../../core/event-bus/contracts";

export interface ThinkThroughEngineOptions {
  /** Question bank. Defaults to the bundled config; tests inject fixtures. */
  readonly config?: ThinkThroughQuestionsConfig;
  readonly source?: string;
  readonly clock?: Clock;
  readonly idFactory?: EventIdFactory;
}

interface RecentGap {
  readonly gapType: GapType;
  readonly confidence: number;
  readonly atTimestamp: Timestamp;
  readonly sessionId: SessionId;
}

interface PendingQuestion {
  readonly interventionId: string;
  readonly gapType: GapType;
  readonly suggestedAt: number;
}

type AssignedCondition = "on" | "off" | "none";
type Override = "enabled" | "disabled" | null;

const DEFAULT_SOURCE = "think-through-engine";

export class ThinkThroughEngine {
  private readonly eventBus: EventBusContract;
  private readonly config: ThinkThroughQuestionsConfig;
  private readonly source: string;
  private readonly clock: Clock | undefined;
  private readonly idFactory: EventIdFactory | undefined;

  private recentGap: RecentGap | null = null;
  private currentSessionId: SessionId | null = null;
  private assigned: AssignedCondition = "none";
  private override: Override = null;

  private readonly pending = new Map<string, PendingQuestion>();
  private readonly lastOfferedAt = new Map<GapType, number>();
  private readonly rotation = new Map<GapType, number>();

  private readonly unsubscribes: Array<() => void> = [];
  private started = false;

  constructor(eventBus: EventBusContract, options: ThinkThroughEngineOptions = {}) {
    this.eventBus = eventBus;
    this.config = options.config ?? getThinkThroughConfig();
    this.source = options.source ?? DEFAULT_SOURCE;
    this.clock = options.clock;
    this.idFactory = options.idFactory;
  }

  public start(): () => void {
    if (this.started) {
      return () => this.dispose();
    }
    this.started = true;

    this.unsubscribes.push(
      this.eventBus.subscribe("session.started", (event) => {
        if (this.currentSessionId !== null && this.currentSessionId !== event.sessionId) {
          this.dismissAll(this.currentSessionId, "session_ended");
        }
        this.resetSession(event.sessionId);
      }),
      this.eventBus.subscribe("session.ended", (event) => {
        // The end of a session this page has already moved on from.
        if (this.currentSessionId !== null && this.currentSessionId !== event.sessionId) return;
        this.dismissAll(event.sessionId, "session_ended");
        this.currentSessionId = null;
        this.recentGap = null;
        this.assigned = "none";
        this.override = null;
        this.lastOfferedAt.clear();
      }),
      this.eventBus.subscribe("thinkthrough.condition_assigned", (event) => {
        if (this.currentSessionId === null || event.sessionId === this.currentSessionId) {
          this.assigned = event.payload.assigned;
        }
      }),
      this.eventBus.subscribe("thinkthrough.condition_overridden", (event) => {
        if (this.currentSessionId === null || event.sessionId === this.currentSessionId) {
          this.override = event.payload.to;
        }
      }),
      this.eventBus.subscribe("thinkthrough.suggested", (event) => {
        // Own or another tab's suggestion: register it so it is not duplicated.
        const { interventionId, gapType } = event.payload;
        if (!this.pending.has(interventionId)) {
          this.pending.set(interventionId, { interventionId, gapType, suggestedAt: event.timestamp });
        }
        this.lastOfferedAt.set(gapType, event.timestamp);
      }),
      this.eventBus.subscribe("thinkthrough.withheld", (event) => {
        this.lastOfferedAt.set(event.payload.gapType, event.timestamp);
      }),
      this.eventBus.subscribe("thinkthrough.answered", (event) => this.onResolved(event.payload.interventionId, event.payload.gapType, event.timestamp)),
      this.eventBus.subscribe("thinkthrough.skipped", (event) => this.onResolved(event.payload.interventionId, event.payload.gapType, event.timestamp)),
      this.eventBus.subscribe("thinkthrough.dismissed", (event) => this.onResolved(event.payload.interventionId, event.payload.gapType, event.timestamp)),
      this.eventBus.subscribe("gap.detected", (event) => {
        const incoming: RecentGap = {
          gapType: event.payload.gapType,
          confidence: event.payload.confidence,
          atTimestamp: event.timestamp,
          sessionId: event.sessionId,
        };
        const prev = this.recentGap;
        const prevStillRelevant =
          prev !== null &&
          prev.sessionId === incoming.sessionId &&
          incoming.atTimestamp - prev.atTimestamp <= this.config.settings.gapRecencyMs;
        // One analysis pass emits several gaps (strongest first). Keep the strongest
        // within the recency window so the question targets the most important gap.
        if (!prevStillRelevant || incoming.confidence >= prev.confidence) {
          this.recentGap = incoming;
        }
      }),
      this.eventBus.subscribe("pause.detected", (event) => {
        this.onPause(event.payload.durationMs, event.timestamp, event.sessionId);
      }),
    );

    return () => this.dispose();
  }

  private resetSession(sessionId: SessionId): void {
    this.currentSessionId = sessionId;
    this.recentGap = null;
    this.assigned = "none";
    this.override = null;
    this.pending.clear();
    this.lastOfferedAt.clear();
  }

  private onResolved(interventionId: string, gapType: GapType, at: number): void {
    this.pending.delete(interventionId);
    this.lastOfferedAt.set(gapType, at);
  }

  /** Whether questions are visible to the user right now. An explicit override wins over the assignment. */
  private isShown(): boolean {
    if (this.override !== null) {
      return this.override === "enabled";
    }
    return this.assigned !== "off";
  }

  private onPause(durationMs: number, pauseAt: Timestamp, sessionId: SessionId): void {
    const { settings } = this.config;
    if (durationMs < settings.pauseThresholdMs - 50) {
      return;
    }

    this.expireStale(pauseAt, sessionId);

    const gap = this.recentGap;
    if (gap === null || gap.sessionId !== sessionId) {
      return;
    }
    if (pauseAt - gap.atTimestamp > settings.gapRecencyMs) {
      return;
    }
    if (this.hasPendingFor(gap.gapType)) {
      return;
    }
    const last = this.lastOfferedAt.get(gap.gapType);
    if (last !== undefined && pauseAt - last < settings.reSuggestCooldownMs) {
      return;
    }

    const question = this.selectQuestion(gap.gapType);
    if (question === null) {
      return;
    }

    if (!this.isShown()) {
      const reason = this.override === "disabled" && this.assigned !== "off" ? "user_disabled" : "assigned_off";
      this.lastOfferedAt.set(gap.gapType, pauseAt);
      this.eventBus.publish(
        "thinkthrough.withheld",
        createDomainEvent(
          "thinkthrough.withheld",
          sessionId,
          this.source,
          { gapType: gap.gapType, questionId: question, reason },
          { clock: this.clock, idFactory: this.idFactory },
        ),
      );
      return;
    }

    while (this.pending.size >= settings.maxPendingQuestions) {
      const oldest = this.oldestPending();
      if (oldest === null) break;
      this.dismiss(oldest, sessionId, "superseded");
    }

    const interventionId = this.idFactory ? String(this.idFactory()) : crypto.randomUUID();
    this.pending.set(interventionId, { interventionId, gapType: gap.gapType, suggestedAt: pauseAt });
    this.lastOfferedAt.set(gap.gapType, pauseAt);
    this.eventBus.publish(
      "thinkthrough.suggested",
      createDomainEvent(
        "thinkthrough.suggested",
        sessionId,
        this.source,
        { interventionId, gapType: gap.gapType, questionId: question },
        { clock: this.clock, idFactory: this.idFactory },
      ),
    );
  }

  /** Picks the next question id for a gap, rotating so repeats vary. Respects maxQuestionLength. */
  private selectQuestion(gapType: GapType): string | null {
    const questions = this.config.dimensions[gapType]?.questions ?? [];
    if (questions.length === 0) {
      return null;
    }
    const cursor = this.rotation.get(gapType) ?? 0;
    this.rotation.set(gapType, cursor + 1);
    const q = questions[cursor % questions.length];
    if (q === undefined || q.text.length > this.config.settings.maxQuestionLength) {
      return null;
    }
    return q.id;
  }

  private hasPendingFor(gapType: GapType): boolean {
    for (const p of this.pending.values()) {
      if (p.gapType === gapType) return true;
    }
    return false;
  }

  private oldestPending(): PendingQuestion | null {
    let oldest: PendingQuestion | null = null;
    for (const p of this.pending.values()) {
      if (oldest === null || p.suggestedAt < oldest.suggestedAt) oldest = p;
    }
    return oldest;
  }

  private expireStale(now: number, sessionId: SessionId): void {
    for (const p of [...this.pending.values()]) {
      if (now - p.suggestedAt > this.config.settings.expireAfterMs) {
        this.dismiss(p, sessionId, "expired");
      }
    }
  }

  private dismissAll(sessionId: SessionId, reason: ThinkThroughDismissReason): void {
    for (const p of [...this.pending.values()]) {
      this.dismiss(p, sessionId, reason);
    }
    this.pending.clear();
  }

  private dismiss(p: PendingQuestion, sessionId: SessionId, reason: ThinkThroughDismissReason): void {
    this.pending.delete(p.interventionId);
    this.eventBus.publish(
      "thinkthrough.dismissed",
      createDomainEvent(
        "thinkthrough.dismissed",
        sessionId,
        this.source,
        { interventionId: p.interventionId, gapType: p.gapType, reason },
        { clock: this.clock, idFactory: this.idFactory },
      ),
    );
  }

  public dispose(): void {
    while (this.unsubscribes.length > 0) {
      this.unsubscribes.pop()?.();
    }
    this.started = false;
  }
}
