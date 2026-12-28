import { EventBus } from '../../core/event-bus/EventBus';
import { ConsoleErrorReporter } from '../../core/error/ConsoleErrorReporter';
import { CognisDatabase } from '../../storage/indexeddb/CognisDatabase';
import { EventRepository } from '../../storage/repositories/EventRepository';
import { EventStoreSubscriber } from '../../storage/indexeddb/EventStoreSubscriber';
import { migrations } from '../../storage/migrations';
import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { ProjectionManager } from '../../storage/projections/ProjectionManager';
import { SessionProjectionBuilder } from '../../storage/projections/builders/SessionProjectionBuilder';
import { GapProfileProjectionBuilder } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { IdentityProjectionBuilder } from '../../storage/projections/builders/IdentityProjectionBuilder';
import { AutomaticityProjectionBuilder } from '../../storage/projections/builders/AutomaticityProjectionBuilder';
import { ResponseMetricsProjectionBuilder } from '../../storage/projections/builders/ResponseMetricsProjectionBuilder';
import { InsightProjectionBuilder } from '../../storage/projections/builders/InsightProjectionBuilder';
import { ThinkThroughSessionProjectionBuilder, ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import { BusThinkThroughService } from '../../sidepanel/runtime/ThinkThroughService';
import { KeyValueThinkThroughSettings } from '../../sidepanel/runtime/ThinkThroughSettings';
import { KeyValueEnrichmentSettings } from '../../sidepanel/runtime/EnrichmentSettings';
import { InMemoryKeyValueStore } from '../../shared/KeyValueStore';
import type { ComposerGateway } from '../../sidepanel/runtime/ComposerGateway';
import { InsightEngine } from '../../engines/insights/InsightEngine';
import { ResponseIntelligenceEngine } from '../../engines/response/ResponseIntelligenceEngine';
import { LocalSessionGateway, LocalInsightGateway } from './gateways';
import { SessionManager } from '../../sidepanel/features/session/manager/SessionManager';
import { SessionService, IdentityService, SidepanelContainer, ConnectionStatus } from '../../sidepanel/runtime/container';
import { MockHarness } from '../../mock/harness/MockHarness';
import { ScenarioPlayer } from './ScenarioPlayer';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { OnboardingCompletedPayload, ONBOARDING_SESSION_ID } from '../../core/event-bus/contracts';

/** Mock composer: Copy works in a plain page; direct insertion is never offered (no provider tab). */
const mockComposerGateway: ComposerGateway = {
  copy: async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  },
  getInsertTarget: async () => ({
    provider: null, label: null, enabled: false,
    unavailableReason: 'The mock runtime has no provider tab.',
  }),
  insert: async () => ({ ok: false, reason: 'disabled' }),
};

/**
 * Bootstraps the Mock Runtime.
 * 
 * Instantiates the EventBus, Storage, Projection Builders, Engines, and Gateways
 * entirely within the local browser tab without relying on a background worker.
 * Returns the identical SidepanelContainer interface as the Live Runtime, proving
 * that everything below the EventBus is runtime-agnostic.
 * 
 * Also returns the ScenarioPlayer so the Demo UI can trigger scripts.
 */
export async function bootstrapMockRuntime(): Promise<{
  container: SidepanelContainer;
  player: ScenarioPlayer;
}> {
  const errorReporter = new ConsoleErrorReporter();
  const eventBus = new EventBus(errorReporter);

  // 1. Initialize Storage
  // We use a separate IndexedDB name for mock to avoid polluting real production data.
  const db = new CognisDatabase(migrations, 'cognis_mock_db');
  await db.open();

  // 2. Initialize Repository & Subscriber
  const eventRepo = new EventRepository(db);
  const subscriber = new EventStoreSubscriber(eventBus, eventRepo, errorReporter);
  subscriber.subscribeToAll();

  // 3. Initialize Projections
  const readModelRepo = new ReadModelRepository(db);
  const builders = [
    new SessionProjectionBuilder(readModelRepo),
    new GapProfileProjectionBuilder(readModelRepo),
    new IdentityProjectionBuilder(readModelRepo),
    new AutomaticityProjectionBuilder(readModelRepo),
    new ResponseMetricsProjectionBuilder(readModelRepo),
    new InsightProjectionBuilder(readModelRepo),
    new ThinkThroughSessionProjectionBuilder(readModelRepo)
  ];
  const projectionManager = new ProjectionManager(builders, eventBus, eventRepo, errorReporter);
  projectionManager.startLiveSubscriptions();

  // 4. Start Engines
  const responseIntelligenceEngine = new ResponseIntelligenceEngine();
  responseIntelligenceEngine.start(eventBus);

  const insightEngine = new InsightEngine();
  insightEngine.start(eventBus, readModelRepo);

  // 5. Initialize Gateways (Local implementation for mock)
  const sessionGateway = new LocalSessionGateway(eventBus, readModelRepo);
  const insightGateway = new LocalInsightGateway(readModelRepo);

  // 6. Session Manager & Service
  const sessionManager = new SessionManager(sessionGateway);
  const sessionService: SessionService = {
    startSession: (taskId: string) => {
      sessionManager.selectTask(taskId);
      sessionManager.startSession();
    },
    endSession: () => sessionManager.endSession(),
    pauseSession: () => sessionManager.pauseSession(),
    resumeSession: () => sessionManager.resumeSession(),
  };

  const identityService: IdentityService = {
    completeOnboarding: (payload: OnboardingCompletedPayload) => {
      console.log('[MockRuntime] completeOnboarding called', payload);
      const event = createDomainEvent(
        'identity.onboarding.completed',
        ONBOARDING_SESSION_ID,
        'mock.onboarding',
        payload
      );
      eventBus.publish('identity.onboarding.completed', event);
    }
  };

  // 7. Hydrate initial state
  let activeSession = null;
  let connectionStatus: ConnectionStatus = 'connected';
  const platform = 'mock-harness';
  const isStreaming = false;
  const identityStatus = 'not_onboarded';

  try {
    activeSession = await sessionGateway.getActiveSession();
    if (activeSession) {
      sessionGateway.restoreSession(activeSession.sessionId);
      sessionManager.restoreSession(activeSession.taskId ?? 'restored-task');
    }
  } catch (error) {
    console.warn('[MockRuntime] Session hydrate failed:', error);
  }

  // 8. Prepare Mock Harness & Scenario Player
  // We wrap the event bus for the harness so that any event it generates is treated
  // as authoritative and remote, mimicking the behavior of ExtensionEventBridge 
  // receiving events from the background script.
  const harnessEventBus = {
    publish: (type: any, event: any) => {
      eventBus.publish(type, { ...event, isAuthoritative: true, origin: 'remote' });
    },
    subscribe: eventBus.subscribe.bind(eventBus)
  };
  
  const harness = new MockHarness(harnessEventBus, { platform });
  const player = new ScenarioPlayer(harness);

  const container: SidepanelContainer = Object.freeze({
    sessionService,
    identityService,
    eventBus,
    insightGateway,
    thinkThroughService: new BusThinkThroughService(eventBus),
    thinkThroughGateway: {
      getSessionModel: async (sessionId: string) =>
        (await readModelRepo.get<ThinkThroughSessionReadModel>(`thinkthrough-session-v1_${sessionId}`)) ?? null,
    },
    composerGateway: mockComposerGateway,
    thinkThroughSettings: new KeyValueThinkThroughSettings(new InMemoryKeyValueStore()),
    enrichmentSettings: new KeyValueEnrichmentSettings(new InMemoryKeyValueStore()),
    runtimeState: Object.freeze({
      activeSession,
      connectionStatus,
      platform,
      isStreaming,
      identityStatus
    }),
  });

  console.log(`[MockRuntime] Bootstrap complete. Session: ${activeSession?.sessionId ?? 'none'}.`);

  return { container, player };
}
