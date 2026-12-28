import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { SessionReadModel, sessionElapsedMs } from '../../storage/projections/builders/SessionProjectionBuilder';
import { GapProfileReadModel } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { GapType } from '../../core/types/gap.types';
import { QueryThinkingRecordResponse, ThinkingRecordGap, ThinkingRecordSession } from '../../core/ipc/messages';

/**
 * ThinkingRecordQueryHandler (ADR-027)
 *
 * The user's sessions with what came up in each and what they thought through.
 * It replaces the per-task progress query, whose curves were computed from how good the
 * AI's answers looked, which says nothing about the person.
 */
export class ThinkingRecordQueryHandler {
  constructor(
    private readonly readModelRepo: ReadModelRepository,
    private readonly now: () => number = Date.now
  ) {}

  public async handle(): Promise<QueryThinkingRecordResponse> {
    const [sessions, gapProfiles] = await Promise.all([
      this.readModelRepo.getAllByPrefix<SessionReadModel>('session-v1_'),
      this.readModelRepo.getAllByPrefix<GapProfileReadModel>('gap-profile-v1_'),
    ]);
    const gapsBySession = new Map(gapProfiles.map((g) => [g.sessionId, g]));

    return {
      sessions: sessions
        .filter((s) => s.hasTypingActivity || (s.promptCount ?? 0) > 0)
        .sort((a, b) => a.startTime - b.startTime)
        .map((s) => this.toRecord(s, gapsBySession.get(s.sessionId))),
    };
  }

  private toRecord(session: SessionReadModel, profile: GapProfileReadModel | undefined): ThinkingRecordSession {
    const gaps: Partial<Record<GapType, ThinkingRecordGap>> = {};
    for (const [type, g] of Object.entries(profile?.gaps ?? {})) {
      gaps[type as GapType] = {
        cameUp: g.detectedCount > 0,
        asked: g.thinkThrough?.suggestedCount ?? 0,
        answered: g.thinkThrough?.answeredCount ?? 0,
      };
    }
    const total = (key: 'asked' | 'answered') => Object.values(gaps).reduce((sum, g) => sum + g[key], 0);
    return {
      sessionId: session.sessionId,
      taskId: session.taskId ?? null,
      platform: session.platform,
      startTime: session.startTime,
      endTime: session.endTime ?? null,
      durationMs: sessionElapsedMs(session, this.now()),
      promptCount: session.promptCount ?? 0,
      questionsAsked: total('asked'),
      questionsAnswered: total('answered'),
      gaps,
    };
  }
}
