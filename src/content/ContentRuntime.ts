import { EventBus } from '../core/event-bus/EventBus';
import { SessionEvents } from '../core/event-bus/registry';
import { toSessionId } from '../core/types/session.types';
import { GapType } from '../core/types/gap.types';
import { BackgroundQueries } from '../core/ipc/messages';
import { KeyValueStore } from '../shared/KeyValueStore';
import { GapDetectionEngine } from '../engines/gap/GapDetectionEngine';
import { ThinkThroughEngine } from '../engines/thinkthrough/ThinkThroughEngine';
import { StateEngine } from '../engines/state/StateEngine';
import { EnrichmentEngine } from '../engines/enrichment/EnrichmentEngine';
import { PlatformManager } from '../platforms/manager/PlatformManager';
import { ContentScriptEnricher } from './ContentScriptEnricher';
import { EnrichmentPreference } from './EnrichmentPreference';

const ENRICH_TIMEOUT_MS = 1500;

export interface ContentRuntimeDeps {
  readonly eventBus: EventBus;
  readonly queries: BackgroundQueries;
  readonly settings: KeyValueStore;
  /** Address of the chat page. The web preview passes the address of the site it imitates. */
  readonly url: string;
}

/**
 * Everything Cognis does inside a chat page that is not Chrome: watch the composer and
 * the answers, run the page-side engines, and keep to the session the panel shows.
 * The content script and the web preview both start this same class.
 */
export class ContentRuntime {
  private readonly platform: PlatformManager;
  private readonly enricher: ContentScriptEnricher;
  private readonly preference: EnrichmentPreference;

  constructor(private readonly deps: ContentRuntimeDeps) {
    const { eventBus, settings } = deps;
    const gapEngine = new GapDetectionEngine(eventBus);
    gapEngine.start();
    new ThinkThroughEngine(eventBus).start();
    new StateEngine(eventBus).start();

    // Prompt enrichment is opt-in (ADR-026): off unless the user switched it on in the panel.
    this.preference = new EnrichmentPreference(settings);
    this.enricher = new ContentScriptEnricher(
      eventBus, new EnrichmentEngine(), ENRICH_TIMEOUT_MS, () => this.preference.isEnabled()
    );
    this.enricher.start();
    this.platform = new PlatformManager(eventBus, gapEngine, this.enricher);
  }

  public getSessionId(): string | null {
    return this.platform.getSessionId();
  }

  public async start(): Promise<void> {
    const { queries, url } = this.deps;
    const [active, identity] = await Promise.all([
      queries.query({ type: 'QUERY_ACTIVE_SESSION' }).catch(() => null),
      queries.query({ type: 'QUERY_IDENTITY_PROFILE' }).catch(() => null),
      this.preference.start(),
    ]);
    if (identity?.onboarding) this.enricher.setIdentity(identity.onboarding);

    this.followSession();
    this.platform.prepareAdapter(url);

    const session = active?.session;
    if (!session) {
      this.platform.beginObservation();
      return;
    }
    this.enricher.setTask(session.taskId);
    const gaps = await queries.query({ type: 'QUERY_SESSION_GAPS', sessionId: session.sessionId }).catch(() => null);
    this.enricher.setActiveGaps(Object.keys(gaps?.gapProfile?.gaps ?? {}) as GapType[]);
    this.platform.beginObservation(toSessionId(session.sessionId));
    if (session.status === 'paused' && session.pauseReason === 'explicit') this.platform.suspend();
  }

  private followSession(): void {
    const { eventBus } = this.deps;
    const isMine = (sessionId: string) => sessionId === this.platform.getSessionId();

    eventBus.subscribe(SessionEvents.STARTED, (event) => this.platform.beginObservation(event.sessionId));
    eventBus.subscribe(SessionEvents.PAUSED, (event) => {
      if (isMine(event.sessionId) && event.payload.reason === 'explicit') this.platform.suspend();
    });
    eventBus.subscribe(SessionEvents.RESUMED, (event) => {
      if (isMine(event.sessionId)) this.platform.resume();
    });
    eventBus.subscribe(SessionEvents.ENDED, (event) => {
      if (!isMine(event.sessionId)) return;
      this.platform.endObservation();
      // The user ended it: stay quiet until they start another. Otherwise it ended for some
      // other reason (another tab closed, hours of silence) and this page is still in use.
      if (event.payload.reason !== 'explicit') setTimeout(() => this.beginAgain(), 0);
    });
  }

  private beginAgain(): void {
    if (this.platform.getSessionId() === null) this.platform.beginObservation();
  }
}
