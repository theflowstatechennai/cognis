import { DomainEvent, SessionStartedPayload, SessionPausedPayload, SessionResumedPayload, StateChangedPayload, ReadingEngagementMeasuredPayload } from '../../../core/event-bus/contracts';
import { PromptEvents, SessionEvents, CognitiveEvents, EventType } from '../../../core/event-bus/registry';
import { StateLabel } from '../../../core/types/state.types';
import { StateRulesLoader } from '../../../core/config/state-rules-loader';
import { ProjectionBuilder } from '../interfaces';
import { ReadModelRepository } from '../../repositories/ReadModelRepository';

export interface SessionReadModel {
  projectionId: string; // e.g. "session_v1_SESSION_ID"
  sessionId: string;
  platform: string;
  /**
   * The task the user was working on during this session.
   * Populated only when the session was initiated from Surface B.
   * Undefined for sessions started implicitly by the platform adapter.
   */
  taskId?: string;
  hasTypingActivity?: boolean;
  startTime: number;
  endTime?: number;
  status: 'active' | 'paused' | 'ended';
  /** Set while paused. */
  pausedAt?: number;
  pauseReason?: SessionPausedPayload['reason'];
  totalPauseDurationMs: number;
  lastUpdated: number;

  /** Prompts actually sent. Absent on sessions recorded before this was counted. */
  promptCount?: number;
  /**
   * When the estimated state changed, oldest first. Early guesses below
   * `display.minShownConfidence` are recorded as 'unknown': they are not claims.
   */
  stateChanges?: Array<{ at: number; state: StateLabel }>;

  totalScrollReversals?: number;
  averageScrollVelocityPxPerSec?: number;
  averageReadingDurationMs?: number;
  totalReadingPhases?: number;
  processedReadingPrompts?: string[];
}

export const SESSION_CONSUMED_EVENTS: ReadonlyArray<EventType> = [
  SessionEvents.STARTED,
  SessionEvents.ENDED,
  SessionEvents.PAUSED,
  SessionEvents.RESUMED,
  PromptEvents.TYPED,
  PromptEvents.SENT,
  CognitiveEvents.STATE_CHANGED,
  CognitiveEvents.READING_ENGAGEMENT_MEASURED
];

const MAX_STATE_CHANGES = 300;
const MIN_SHOWN_CONFIDENCE = StateRulesLoader.load().display?.minShownConfidence ?? 0;

/** Time spent in the session up to `at`, pauses excluded. */
export function sessionElapsedMs(m: SessionReadModel, at: number): number {
  const until = m.endTime ?? m.pausedAt ?? at;
  return Math.max(0, until - m.startTime - m.totalPauseDurationMs);
}

function closePause(m: SessionReadModel, at: number, fallbackMs = 0): SessionReadModel {
  const { pausedAt, pauseReason: _reason, ...rest } = m;
  const pausedMs = pausedAt !== undefined ? Math.max(0, at - pausedAt) : fallbackMs;
  return { ...rest, status: 'active', totalPauseDurationMs: m.totalPauseDurationMs + pausedMs };
}

/**
 * Applies one event to a session. Pure, so the background (which stores the result) and
 * the open side panel (which shows it live) share one definition of what a session is.
 * Returns undefined for an event whose session has not started.
 */
export function foldSession(model: SessionReadModel | undefined, event: DomainEvent<any>): SessionReadModel | undefined {
  if (!model) {
    if (event.type !== SessionEvents.STARTED) return undefined;
    const payload = event.payload as SessionStartedPayload;
    return {
      projectionId: `session-v1_${event.sessionId}`,
      sessionId: event.sessionId,
      platform: payload.platform,
      taskId: payload.taskId,
      hasTypingActivity: false,
      startTime: event.timestamp,
      status: 'active',
      totalPauseDurationMs: 0,
      promptCount: 0,
      stateChanges: [],
      lastUpdated: event.timestamp
    };
  }

  let m: SessionReadModel = model;
  const live = m.status !== 'ended';

  switch (event.type) {
    case SessionEvents.ENDED: {
      if (!live) break;
      if (m.status === 'paused') m = closePause(m, event.timestamp);
      m = { ...m, status: 'ended', endTime: event.timestamp };
      break;
    }
    case SessionEvents.PAUSED: {
      // The user's own pause outranks a tab going into the background.
      const { reason } = event.payload as SessionPausedPayload;
      if (!live) break;
      if (m.status === 'paused') m = reason === 'explicit' ? { ...m, pauseReason: reason } : m;
      else m = { ...m, status: 'paused', pausedAt: event.timestamp, pauseReason: reason };
      break;
    }
    case SessionEvents.RESUMED: {
      if (m.status !== 'paused') break;
      m = closePause(m, event.timestamp, (event.payload as SessionResumedPayload).pauseDurationMs);
      break;
    }
    case PromptEvents.TYPED:
    case PromptEvents.SENT: {
      // Typing in another tab of the same session means it is not paused after all.
      if (m.status === 'paused' && m.pauseReason !== 'explicit') m = closePause(m, event.timestamp);
      m = event.type === PromptEvents.TYPED
        ? { ...m, hasTypingActivity: true }
        : { ...m, promptCount: (m.promptCount ?? 0) + 1 };
      break;
    }
    case CognitiveEvents.STATE_CHANGED: {
      const { currentState, confidence } = event.payload as StateChangedPayload;
      const state: StateLabel = confidence >= MIN_SHOWN_CONFIDENCE ? currentState : 'unknown';
      const changes = m.stateChanges ?? [];
      const current = changes.length > 0 ? changes[changes.length - 1].state : 'unknown';
      if (!live || state === current) break;
      m = { ...m, stateChanges: [...changes, { at: event.timestamp, state }].slice(-MAX_STATE_CHANGES) };
      break;
    }
    case CognitiveEvents.READING_ENGAGEMENT_MEASURED: {
      m = foldReading(m, event.payload as ReadingEngagementMeasuredPayload);
      break;
    }
  }

  return { ...m, lastUpdated: event.timestamp };
}

function foldReading(m: SessionReadModel, payload: ReadingEngagementMeasuredPayload): SessionReadModel {
  const processed = m.processedReadingPrompts ?? [];
  // Exactly once per prompt
  if (processed.includes(payload.promptEventId)) return m;

  const n = m.totalReadingPhases || 0;
  const average = (previous: number | undefined, next: number) => Math.round(((previous || 0) * n + next) / (n + 1));
  return {
    ...m,
    processedReadingPrompts: [...processed, payload.promptEventId],
    totalScrollReversals: (m.totalScrollReversals || 0) + payload.scrollReversals,
    totalReadingPhases: n + 1,
    averageScrollVelocityPxPerSec: average(m.averageScrollVelocityPxPerSec, payload.scrollVelocityPxPerSec),
    averageReadingDurationMs: average(m.averageReadingDurationMs, payload.readingDurationMs)
  };
}

export class SessionProjectionBuilder implements ProjectionBuilder {
  public readonly projectionId = 'session-v1';
  public readonly consumedEvents = SESSION_CONSUMED_EVENTS;

  constructor(private readonly repo: ReadModelRepository) {}

  public async handleEvent(event: DomainEvent<any>): Promise<void> {
    const model = (await this.repo.get<SessionReadModel>(`${this.projectionId}_${event.sessionId}`)) ?? undefined;
    const next = foldSession(model, event);
    if (next) await this.repo.put(next);
  }

  public async clear(): Promise<void> {
    console.warn(`[SessionProjectionBuilder] clear() called. Not implemented for session-level rebuilds yet.`);
  }
}
