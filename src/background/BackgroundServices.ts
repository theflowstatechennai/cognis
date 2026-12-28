import { EventBusContract, ErrorReporter } from '../core/event-bus/types';
import { createDomainEvent } from '../core/event-bus/createDomainEvent';
import { SessionEvents } from '../core/event-bus/registry';
import { SessionEndedPayload } from '../core/event-bus/contracts';
import { toSessionId, toTimestamp } from '../core/types/session.types';
import { BackgroundQueries, BackgroundQueryMap } from '../core/ipc/messages';
import { CognisDatabase } from '../storage/indexeddb/CognisDatabase';
import { EventStoreSubscriber } from '../storage/indexeddb/EventStoreSubscriber';
import { EventRepository } from '../storage/repositories/EventRepository';
import { ReadModelRepository } from '../storage/repositories/ReadModelRepository';
import { ProfileRepository } from '../storage/repositories/ProfileRepository';
import { UserDataRepository } from '../storage/repositories/UserDataRepository';
import { RetentionRepository } from '../storage/repositories/RetentionRepository';
import { RetentionPolicy } from '../storage/retention/RetentionPolicy';
import { ProjectionManager } from '../storage/projections/ProjectionManager';
import { SessionProjectionBuilder, SessionReadModel } from '../storage/projections/builders/SessionProjectionBuilder';
import { GapProfileProjectionBuilder } from '../storage/projections/builders/GapProfileProjectionBuilder';
import { IdentityProjectionBuilder } from '../storage/projections/builders/IdentityProjectionBuilder';
import { AutomaticityProjectionBuilder } from '../storage/projections/builders/AutomaticityProjectionBuilder';
import { ResponseMetricsProjectionBuilder } from '../storage/projections/builders/ResponseMetricsProjectionBuilder';
import { InsightProjectionBuilder } from '../storage/projections/builders/InsightProjectionBuilder';
import { GlobalAnalyticalProfileProjectionBuilder } from '../storage/projections/builders/GlobalAnalyticalProfileProjectionBuilder';
import { ThinkThroughSessionProjectionBuilder } from '../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import { InsightEngine } from '../engines/insights/InsightEngine';
import { ResponseIntelligenceEngine } from '../engines/response/ResponseIntelligenceEngine';
import { IdentityProfileWriter } from '../engines/identity/IdentityProfileWriter';
import { KeyValueStore } from '../shared/KeyValueStore';
import { SessionProfileUpdater } from './adaptation/SessionProfileUpdater';
import { ConditionAssigner } from './thinkthrough/ConditionAssigner';
import { SessionQueryHandler } from './handlers/SessionQueryHandler';
import { InsightQueryHandler } from './handlers/InsightQueryHandler';
import { ThinkingRecordQueryHandler } from './handlers/ThinkingRecordQueryHandler';
import { IdentityQueryHandler } from './handlers/IdentityQueryHandler';
import { GapProfileQueryHandler } from './handlers/GapProfileQueryHandler';
import { ThinkThroughQueryHandler } from './handlers/ThinkThroughQueryHandler';
import { AdaptationQueryHandler } from './handlers/AdaptationQueryHandler';

/** A session nobody has touched for this long is over, however it was left. */
export const STALE_SESSION_MS = 3 * 60 * 60 * 1000;

type Handlers = { [K in keyof BackgroundQueryMap]: (request: BackgroundQueryMap[K][0]) => Promise<BackgroundQueryMap[K][1]> };

export interface BackgroundServicesDeps {
  readonly eventBus: EventBusContract;
  readonly db: CognisDatabase;
  readonly settings: KeyValueStore;
  readonly errorReporter: ErrorReporter;
  readonly now?: () => number;
}

/**
 * Everything the background does that is not Chrome: storage, projections, engines and
 * queries. The service worker and the web preview both start this same class, so the
 * preview cannot drift from the extension.
 */
export class BackgroundServices implements BackgroundQueries {
  private readonly now: () => number;
  private readonly readModels: ReadModelRepository;
  private readonly profiles: ProfileRepository;
  private readonly userData: UserDataRepository;
  private readonly projections: ProjectionManager;
  private readonly retention: RetentionPolicy;
  private readonly handlers: Handlers;

  constructor(private readonly deps: BackgroundServicesDeps) {
    const { eventBus, db, errorReporter } = deps;
    this.now = deps.now ?? Date.now;
    this.readModels = new ReadModelRepository(db);
    this.profiles = new ProfileRepository(db);
    this.userData = new UserDataRepository(db);
    const events = new EventRepository(db);

    new EventStoreSubscriber(eventBus, events, errorReporter).subscribeToAll();

    this.projections = new ProjectionManager(
      [
        new SessionProjectionBuilder(this.readModels),
        new GapProfileProjectionBuilder(this.readModels),
        new IdentityProjectionBuilder(this.readModels),
        new AutomaticityProjectionBuilder(this.readModels),
        new ResponseMetricsProjectionBuilder(this.readModels),
        new InsightProjectionBuilder(this.readModels),
        new GlobalAnalyticalProfileProjectionBuilder(this.readModels),
        new ThinkThroughSessionProjectionBuilder(this.readModels),
      ],
      eventBus,
      events,
      errorReporter
    );
    this.projections.startLiveSubscriptions();

    new ConditionAssigner(eventBus, deps.settings).start();
    new ResponseIntelligenceEngine().start(eventBus);
    new InsightEngine().start(eventBus, this.readModels);
    new SessionProfileUpdater(this.profiles, this.readModels, eventBus, errorReporter, () => this.projections.idle()).start();
    new IdentityProfileWriter(this.profiles).start(eventBus);

    this.retention = new RetentionPolicy(new RetentionRepository(db), this.readModels, eventBus, errorReporter, this.now);
    this.handlers = this.createHandlers();
  }

  /** Answers reflect every event received before the question was asked. */
  public async query<K extends keyof BackgroundQueryMap>(
    request: BackgroundQueryMap[K][0] & { readonly type: K }
  ): Promise<BackgroundQueryMap[K][1]> {
    await this.projections.idle();
    return this.handlers[request.type](request);
  }

  public idle(): Promise<void> {
    return this.projections.idle();
  }

  /** Deletes raw events past their time (ADR-028). Meant to be called about once a day. */
  public async applyRetention(): Promise<void> {
    await this.endStaleSessions();
    await this.retention.execute();
  }

  private createHandlers(): Handlers {
    const session = new SessionQueryHandler(this.readModels);
    const insights = new InsightQueryHandler(this.readModels);
    const record = new ThinkingRecordQueryHandler(this.readModels, this.now);
    const identity = new IdentityQueryHandler(this.profiles);
    const gaps = new GapProfileQueryHandler(this.readModels);
    const thinkThrough = new ThinkThroughQueryHandler(this.readModels);
    const adaptation = new AdaptationQueryHandler(this.profiles);
    return {
      QUERY_ACTIVE_SESSION: async () => {
        await this.endStaleSessions();
        return session.handleQueryActiveSession();
      },
      QUERY_THINKING_RECORD: () => record.handle(),
      QUERY_SESSION_INSIGHTS: (r) => insights.handleQuerySessionInsights(r),
      QUERY_IDENTITY_PROFILE: () => identity.handleQueryIdentityProfile(),
      QUERY_SESSION_GAPS: (r) => gaps.handleQuerySessionGaps(r.sessionId),
      QUERY_THINKTHROUGH_SESSION: (r) => thinkThrough.handle(r.sessionId),
      QUERY_ADAPTATION_STATE: () => adaptation.handleQuery(),
      DATA_EXPORT: async () => ({ data: { exportedAt: this.now(), stores: await this.userData.exportAll() } }),
      DATA_CLEAR: () => this.clearEverything(),
    };
  }

  private async liveSessions(): Promise<SessionReadModel[]> {
    const all = await this.readModels.getAllByPrefix<SessionReadModel>('session-v1_');
    return all.filter((s) => s.status !== 'ended');
  }

  /**
   * A crash, a killed browser or a forgotten session leaves it "live" for ever. Ending it at
   * the last moment anything happened keeps its length true.
   */
  private async endStaleSessions(): Promise<void> {
    const cutoff = this.now() - STALE_SESSION_MS;
    for (const s of await this.liveSessions()) {
      if (s.lastUpdated < cutoff) this.publishEnded(s.sessionId, 'timeout', s.lastUpdated);
    }
    await this.projections.idle();
  }

  private async clearEverything(): Promise<{ cleared: boolean }> {
    const live = await this.liveSessions();
    await this.userData.clearAll();
    // Open pages still hold the erased session. Ending it makes them begin a new one.
    for (const s of live) this.publishEnded(s.sessionId, 'navigation', this.now());
    await this.projections.idle();
    return { cleared: true };
  }

  private publishEnded(sessionId: string, reason: SessionEndedPayload['reason'], at: number): void {
    this.deps.eventBus.publish(SessionEvents.ENDED, createDomainEvent(
      SessionEvents.ENDED, toSessionId(sessionId), 'background.sessions', { reason }, { clock: () => toTimestamp(at) }
    ));
  }
}
