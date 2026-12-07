import { DomainEvent, GapDetectedPayload, GhostTextDisplayedPayload, GhostTextAcceptedPayload, GhostTextDismissedPayload } from '../../../core/event-bus/contracts';
import { CognitiveEvents, GhostTextEvents, ThinkThroughEvents, EventType } from '../../../core/event-bus/registry';
import { ProjectionBuilder } from '../interfaces';
import { ReadModelRepository } from '../../repositories/ReadModelRepository';
import { GapType } from '../../../core/types/gap.types';

export interface GapProfileReadModel {
  projectionId: string; // "gap-profile-v1_SESSION_ID"
  sessionId: string;
  gaps: Record<GapType, {
    detectedCount: number;
    displayedCount: number;
    acceptedCount: number;
    dismissedCount: number;
    rejectionCount: number;
    lastDetectedAt: number;
    /**
     * Think-through counters (ADR-025), kept SEPARATE from the legacy ghost-text counters
     * above so history is never silently mixed. Optional: absent on legacy models.
     */
    thinkThrough?: {
      suggestedCount: number;
      answeredCount: number;
      skippedCount: number;
      dismissedCount: number;
    };
  }>;
  lastUpdated: number;
}

export class GapProfileProjectionBuilder implements ProjectionBuilder {
  public readonly projectionId = 'gap-profile-v1';
  public readonly consumedEvents: ReadonlyArray<EventType> = [
    CognitiveEvents.GAP_DETECTED,
    GhostTextEvents.DISPLAYED,
    GhostTextEvents.ACCEPTED,
    GhostTextEvents.DISMISSED,
    ThinkThroughEvents.SUGGESTED,
    ThinkThroughEvents.ANSWERED,
    ThinkThroughEvents.SKIPPED,
    ThinkThroughEvents.DISMISSED
  ];

  constructor(private readonly repo: ReadModelRepository) {}

  public async handleEvent(event: DomainEvent<any>): Promise<void> {
    const id = `${this.projectionId}_${event.sessionId}`;
    
    let model = await this.repo.get<GapProfileReadModel>(id);

    if (!model) {
      model = {
        projectionId: id,
        sessionId: event.sessionId,
        gaps: {} as Record<GapType, any>,
        lastUpdated: event.timestamp
      };
    }

    const initGapType = (type: GapType) => {
      if (!model!.gaps[type]) {
        model!.gaps[type] = {
          detectedCount: 0,
          displayedCount: 0,
          acceptedCount: 0,
          dismissedCount: 0,
          rejectionCount: 0,
          lastDetectedAt: 0
        };
      }
    };

    const ttCounters = (type: GapType) => {
      initGapType(type);
      const g = model!.gaps[type];
      if (!g.thinkThrough) {
        g.thinkThrough = { suggestedCount: 0, answeredCount: 0, skippedCount: 0, dismissedCount: 0 };
      }
      return g.thinkThrough;
    };

    switch (event.type) {
      case ThinkThroughEvents.SUGGESTED: {
        ttCounters((event.payload as { gapType: GapType }).gapType).suggestedCount++;
        break;
      }
      case ThinkThroughEvents.ANSWERED: {
        ttCounters((event.payload as { gapType: GapType }).gapType).answeredCount++;
        break;
      }
      case ThinkThroughEvents.SKIPPED: {
        ttCounters((event.payload as { gapType: GapType }).gapType).skippedCount++;
        break;
      }
      case ThinkThroughEvents.DISMISSED: {
        ttCounters((event.payload as { gapType: GapType }).gapType).dismissedCount++;
        break;
      }
      case CognitiveEvents.GAP_DETECTED: {
        const payload = event.payload as GapDetectedPayload;
        initGapType(payload.gapType);
        model.gaps[payload.gapType].detectedCount++;
        model.gaps[payload.gapType].lastDetectedAt = event.timestamp;
        break;
      }
      case GhostTextEvents.DISPLAYED: {
        const payload = event.payload as GhostTextDisplayedPayload;
        initGapType(payload.gapType);
        model.gaps[payload.gapType].displayedCount++;
        break;
      }
      case GhostTextEvents.ACCEPTED: {
        const payload = event.payload as GhostTextAcceptedPayload;
        initGapType(payload.gapType);
        model.gaps[payload.gapType].acceptedCount++;
        break;
      }
      case GhostTextEvents.DISMISSED: {
        const payload = event.payload as GhostTextDismissedPayload;
        // gapType is optional on GhostTextDismissedPayload to ensure defensive replay of
        // legacy events that pre-date this field. If absent, the dismissal is unattributed
        // and we skip it rather than corrupting the projection with an invalid bucket.
        if (payload.gapType) {
          initGapType(payload.gapType);
          model.gaps[payload.gapType].dismissedCount++;
          if (payload.reason === 'continued_typing' || payload.reason === 'caret_moved') {
            model.gaps[payload.gapType].rejectionCount++;
          }
        }
        break;
      }
    }

    model.lastUpdated = event.timestamp;
    await this.repo.put(model);
  }

  public async clear(): Promise<void> {
    console.warn(`[GapProfileProjectionBuilder] clear() not implemented for bulk deletion.`);
  }
}
