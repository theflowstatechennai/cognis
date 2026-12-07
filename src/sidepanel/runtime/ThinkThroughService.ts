import { EventBusContract } from '../../core/event-bus/types';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../core/types/session.types';
import { GapType } from '../../core/types/gap.types';
import { ThinkThroughAnswerLengthBucket } from '../../core/event-bus/contracts';

/**
 * ThinkThroughService — the UI-facing façade for Think-through user intent.
 *
 * Each method publishes ONE domain event on the panel's bus (the bridge forwards it
 * to the background, which stores and projects it). Events carry ids, enums and
 * buckets only. The answer text never reaches this layer: callers pass the answer's
 * LENGTH (`answered`) or nothing at all, never the string (ADR-025 §6, invariant 1).
 */
export interface ThinkThroughService {
  markViewed(sessionId: string, interventionId: string): void;
  answered(sessionId: string, interventionId: string, gapType: GapType, answerLength: number): void;
  skipped(sessionId: string, interventionId: string, gapType: GapType): void;
  notRelevant(sessionId: string, interventionId: string, gapType: GapType): void;
  addedToPrompt(
    sessionId: string,
    interventionId: string,
    gapType: GapType,
    method: 'insert' | 'clipboard',
    outcome: 'ok' | 'failed'
  ): void;
  rated(sessionId: string, interventionId: string, helpful: boolean): void;
  setOverride(sessionId: string, to: 'enabled' | 'disabled'): void;
}

/** Coarse size of an answer. Deliberately a bucket, never an exact length. */
export function toAnswerLengthBucket(length: number): ThinkThroughAnswerLengthBucket {
  if (length <= 40) return 'short';
  if (length <= 200) return 'medium';
  return 'long';
}

const SOURCE = 'sidepanel.think-through';

export class BusThinkThroughService implements ThinkThroughService {
  constructor(private readonly eventBus: EventBusContract) {}

  public markViewed(sessionId: string, interventionId: string): void {
    this.eventBus.publish('thinkthrough.viewed', createDomainEvent('thinkthrough.viewed', toSessionId(sessionId), SOURCE, { interventionId }));
  }

  public answered(sessionId: string, interventionId: string, gapType: GapType, answerLength: number): void {
    this.eventBus.publish(
      'thinkthrough.answered',
      createDomainEvent('thinkthrough.answered', toSessionId(sessionId), SOURCE, {
        interventionId, gapType, answerLengthBucket: toAnswerLengthBucket(answerLength),
      })
    );
  }

  public skipped(sessionId: string, interventionId: string, gapType: GapType): void {
    this.eventBus.publish('thinkthrough.skipped', createDomainEvent('thinkthrough.skipped', toSessionId(sessionId), SOURCE, { interventionId, gapType }));
  }

  public notRelevant(sessionId: string, interventionId: string, gapType: GapType): void {
    this.eventBus.publish(
      'thinkthrough.dismissed',
      createDomainEvent('thinkthrough.dismissed', toSessionId(sessionId), SOURCE, { interventionId, gapType, reason: 'not_relevant' })
    );
  }

  public addedToPrompt(
    sessionId: string, interventionId: string, gapType: GapType,
    method: 'insert' | 'clipboard', outcome: 'ok' | 'failed'
  ): void {
    this.eventBus.publish(
      'thinkthrough.added_to_prompt',
      createDomainEvent('thinkthrough.added_to_prompt', toSessionId(sessionId), SOURCE, { interventionId, gapType, method, outcome })
    );
  }

  public rated(sessionId: string, interventionId: string, helpful: boolean): void {
    this.eventBus.publish('thinkthrough.rated', createDomainEvent('thinkthrough.rated', toSessionId(sessionId), SOURCE, { interventionId, helpful }));
  }

  public setOverride(sessionId: string, to: 'enabled' | 'disabled'): void {
    this.eventBus.publish(
      'thinkthrough.condition_overridden',
      createDomainEvent('thinkthrough.condition_overridden', toSessionId(sessionId), SOURCE, { to })
    );
  }
}
