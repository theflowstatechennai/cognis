import { DomainEvent } from '../../../core/event-bus/contracts';
import { ThinkThroughEvents, EventType } from '../../../core/event-bus/registry';
import { ProjectionBuilder } from '../interfaces';
import { ReadModelRepository } from '../../repositories/ReadModelRepository';
import { GapType } from '../../../core/types/gap.types';

/**
 * ThinkThroughSessionProjectionBuilder (ADR-025)
 *
 * Per-session read model of Think-through: which questions are pending, how each
 * resolved, the evaluation condition (assigned, user override) and funnel counters.
 * It serves the side panel (hydration when the panel opens after questions were
 * suggested), the toolbar badge, and the evaluation report.
 *
 * Privacy (ADR-019 / ADR-025 §6): it is built only from `thinkthrough.*` events,
 * which carry ids, enums and buckets, so it can never contain question or answer
 * text. Question text is resolved from the bundled bank by `questionId` at read time.
 *
 * Idempotent: every handler is keyed by interventionId, and a repeated event does
 * not double-count. Assigned condition is write-once (the first assignment wins),
 * which matches "never changed afterwards".
 */

export type ThinkThroughItemStatus = 'pending' | 'answered' | 'skipped' | 'dismissed';

export interface ThinkThroughItem {
  interventionId: string;
  gapType: GapType;
  questionId: string;
  status: ThinkThroughItemStatus;
  suggestedAt: number;
  viewedAt?: number;
  resolvedAt?: number;
  dismissReason?: 'not_relevant' | 'expired' | 'superseded' | 'session_ended';
  answerLengthBucket?: 'short' | 'medium' | 'long';
  addedToPrompt: Array<{ method: 'insert' | 'clipboard'; outcome: 'ok' | 'failed' }>;
  helpful?: boolean;
}

export interface ThinkThroughCounters {
  suggested: number;
  viewed: number;
  answered: number;
  skipped: number;
  dismissedNotRelevant: number;
  dismissedExpired: number;
  dismissedSuperseded: number;
  dismissedSessionEnded: number;
  withheldAssignedOff: number;
  withheldUserDisabled: number;
  addedInsertOk: number;
  addedClipboardOk: number;
  addedFailed: number;
  ratedHelpful: number;
  ratedNotHelpful: number;
}

export interface ThinkThroughSessionReadModel {
  projectionId: string; // "thinkthrough-session-v1_SESSION_ID"
  sessionId: string;
  assigned: 'on' | 'off' | 'none' | null;
  mechanism?: string;
  stratum?: string;
  /** Latest user override; `overrideCount` is how many were made. The assignment is never rewritten. */
  override: 'enabled' | 'disabled' | null;
  overrideCount: number;
  items: Record<string, ThinkThroughItem>;
  counters: ThinkThroughCounters;
  /** Event ids already applied (capped), so replay or redelivery never double-counts. */
  appliedEventIds: string[];
  lastUpdated: number;
}

const MAX_APPLIED_IDS = 2000;

const emptyCounters = (): ThinkThroughCounters => ({
  suggested: 0, viewed: 0, answered: 0, skipped: 0,
  dismissedNotRelevant: 0, dismissedExpired: 0, dismissedSuperseded: 0, dismissedSessionEnded: 0,
  withheldAssignedOff: 0, withheldUserDisabled: 0,
  addedInsertOk: 0, addedClipboardOk: 0, addedFailed: 0,
  ratedHelpful: 0, ratedNotHelpful: 0,
});

export class ThinkThroughSessionProjectionBuilder implements ProjectionBuilder {
  public readonly projectionId = 'thinkthrough-session-v1';
  public readonly consumedEvents: ReadonlyArray<EventType> = Object.values(ThinkThroughEvents) as EventType[];

  constructor(private readonly repo: ReadModelRepository) {}

  public async handleEvent(event: DomainEvent<any>): Promise<void> {
    const id = `${this.projectionId}_${event.sessionId}`;
    let model = await this.repo.get<ThinkThroughSessionReadModel>(id);
    if (!model) {
      model = {
        projectionId: id,
        sessionId: event.sessionId,
        assigned: null,
        override: null,
        overrideCount: 0,
        items: {},
        counters: emptyCounters(),
        appliedEventIds: [],
        lastUpdated: event.timestamp,
      };
    }

    if (model.appliedEventIds.includes(event.id)) {
      return;
    }
    model.appliedEventIds.push(event.id);
    if (model.appliedEventIds.length > MAX_APPLIED_IDS) {
      model.appliedEventIds.splice(0, model.appliedEventIds.length - MAX_APPLIED_IDS);
    }

    const p = event.payload;
    const item = p?.interventionId ? model.items[p.interventionId] : undefined;

    switch (event.type) {
      case ThinkThroughEvents.SUGGESTED: {
        if (!model.items[p.interventionId]) {
          model.items[p.interventionId] = {
            interventionId: p.interventionId, gapType: p.gapType, questionId: p.questionId,
            status: 'pending', suggestedAt: event.timestamp, addedToPrompt: [],
          };
          model.counters.suggested++;
        }
        break;
      }
      case ThinkThroughEvents.VIEWED: {
        if (item && item.viewedAt === undefined) {
          item.viewedAt = event.timestamp;
          model.counters.viewed++;
        }
        break;
      }
      case ThinkThroughEvents.ANSWERED: {
        if (item && item.status === 'pending') {
          item.status = 'answered';
          item.resolvedAt = event.timestamp;
          item.answerLengthBucket = p.answerLengthBucket;
          model.counters.answered++;
        }
        break;
      }
      case ThinkThroughEvents.SKIPPED: {
        if (item && item.status === 'pending') {
          item.status = 'skipped';
          item.resolvedAt = event.timestamp;
          model.counters.skipped++;
        }
        break;
      }
      case ThinkThroughEvents.DISMISSED: {
        if (item && item.status === 'pending') {
          item.status = 'dismissed';
          item.resolvedAt = event.timestamp;
          item.dismissReason = p.reason;
          const c = model.counters;
          if (p.reason === 'not_relevant') c.dismissedNotRelevant++;
          else if (p.reason === 'expired') c.dismissedExpired++;
          else if (p.reason === 'superseded') c.dismissedSuperseded++;
          else if (p.reason === 'session_ended') c.dismissedSessionEnded++;
        }
        break;
      }
      case ThinkThroughEvents.ADDED_TO_PROMPT: {
        if (item) {
          item.addedToPrompt.push({ method: p.method, outcome: p.outcome });
          const c = model.counters;
          if (p.outcome === 'failed') c.addedFailed++;
          else if (p.method === 'insert') c.addedInsertOk++;
          else c.addedClipboardOk++;
        }
        break;
      }
      case ThinkThroughEvents.RATED: {
        if (item && item.helpful === undefined) {
          item.helpful = !!p.helpful;
          if (p.helpful) model.counters.ratedHelpful++; else model.counters.ratedNotHelpful++;
        }
        break;
      }
      case ThinkThroughEvents.WITHHELD: {
        if (p.reason === 'user_disabled') model.counters.withheldUserDisabled++;
        else model.counters.withheldAssignedOff++;
        break;
      }
      case ThinkThroughEvents.CONDITION_ASSIGNED: {
        // Write-once: the assignment is never rewritten, even by a later duplicate.
        if (model.assigned === null) {
          model.assigned = p.assigned;
          model.mechanism = p.mechanism;
          model.stratum = p.stratum;
        }
        break;
      }
      case ThinkThroughEvents.CONDITION_OVERRIDDEN: {
        model.override = p.to;
        model.overrideCount++;
        break;
      }
    }

    model.lastUpdated = event.timestamp;
    await this.repo.put(model);
  }

  public async clear(): Promise<void> {
    console.warn(`[ThinkThroughSessionProjectionBuilder] clear() not implemented for bulk deletion.`);
  }
}
