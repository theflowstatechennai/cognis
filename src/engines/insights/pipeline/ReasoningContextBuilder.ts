import { ReadModelRepository } from '../../../storage/repositories/ReadModelRepository';
import { ReasoningContext } from '../interfaces';
import { SessionReadModel } from '../../../storage/projections/builders/SessionProjectionBuilder';
import { GapProfileReadModel } from '../../../storage/projections/builders/GapProfileProjectionBuilder';
import { ResponseMetricsReadModel } from '../../../storage/projections/builders/ResponseMetricsProjectionBuilder';
import { GlobalAnalyticalProfileReadModel } from '../../../storage/projections/builders/GlobalAnalyticalProfileProjectionBuilder';
import { GapType } from '../../../core/types/gap.types';

export class ReasoningContextBuilder {
  constructor(private readonly readModelRepo: ReadModelRepository) {}

  public async build(sessionId: string): Promise<ReasoningContext> {
    const now = Date.now();
    
    // Fetch all read models asynchronously in parallel (Performance budget: <10ms)
    const [
      sessionModel,
      gapModel,
      responseModel,
      globalModel
    ] = await Promise.all([
      this.readModelRepo.get<SessionReadModel>(`session-v1_${sessionId}`),
      this.readModelRepo.get<GapProfileReadModel>(`gap-profile-v1_${sessionId}`),
      this.readModelRepo.get<ResponseMetricsReadModel>(`response-metrics-v1_${sessionId}`),
      this.readModelRepo.get<GlobalAnalyticalProfileReadModel>(`global-analytical-profile-v1`)
    ]);

    // Replace any missing projections with fully materialized Default Read Models.
    // Strategies will never have to perform null checks.
    return {
      sessionId,
      now,
      sessionMetrics: sessionModel ?? this.createDefaultSessionReadModel(sessionId, now),
      gapProfile: gapModel ?? this.createDefaultGapReadModel(sessionId, now),
      responseMetrics: responseModel ?? this.createDefaultResponseMetricsReadModel(sessionId, now),
      globalAnalyticalProfile: globalModel ?? this.createDefaultGlobalAnalyticalProfile(now),
    };
  }

  private createDefaultGlobalAnalyticalProfile(now: number): GlobalAnalyticalProfileReadModel {
    const emptyTracker = () => ({ historicalCount: 0, historicalEarliest: 0, recentTimestamps: [] });
    return {
      projectionId: 'global-analytical-profile-v1',
      responseAnalysis: emptyTracker(),
      gaps: {
        'intentionality': { detection: emptyTracker(), resolution: emptyTracker() },
        'audience': { detection: emptyTracker(), resolution: emptyTracker() },
        'constraint': { detection: emptyTracker(), resolution: emptyTracker() },
        'stakes': { detection: emptyTracker(), resolution: emptyTracker() },
        'assumption': { detection: emptyTracker(), resolution: emptyTracker() },
        'mechanism': { detection: emptyTracker(), resolution: emptyTracker() },
        'temporal': { detection: emptyTracker(), resolution: emptyTracker() },
        'second_order': { detection: emptyTracker(), resolution: emptyTracker() }
      } as Record<GapType, any>,
      lastUpdated: now
    };
  }

  private createDefaultSessionReadModel(sessionId: string, now: number): SessionReadModel {
    return {
      projectionId: `session-v1_${sessionId}`,
      sessionId,
      platform: 'unknown',
      startTime: now,
      status: 'active',
      totalPauseDurationMs: 0,
      lastUpdated: now
    };
  }

  private createDefaultGapReadModel(sessionId: string, now: number): GapProfileReadModel {
    const emptyGapState = {
      detectedCount: 0,
      displayedCount: 0,
      acceptedCount: 0,
      dismissedCount: 0,
      rejectionCount: 0,
      lastDetectedAt: 0
    };
    return {
      projectionId: `gap-profile-v1_${sessionId}`,
      sessionId,
      gaps: {
        'intentionality': { ...emptyGapState },
        'audience': { ...emptyGapState },
        'constraint': { ...emptyGapState },
        'stakes': { ...emptyGapState },
        'assumption': { ...emptyGapState },
        'mechanism': { ...emptyGapState },
        'temporal': { ...emptyGapState },
        'second_order': { ...emptyGapState }
      },
      lastUpdated: now
    };
  }

  private createDefaultResponseMetricsReadModel(sessionId: string, now: number): ResponseMetricsReadModel {
    return {
      projectionId: `response-metrics-v1_${sessionId}`,
      sessionId,
      totalResponses: 0,
      sumQualityScore: 0,
      sumReasoningScore: 0,
      sumStructuralScore: 0,
      flagsFrequency: {},
      lastUpdated: now
    };
  }
}
