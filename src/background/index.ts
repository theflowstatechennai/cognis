/// <reference types="chrome" />
import { EventBus } from '../core/event-bus/EventBus';
import { ExtensionEventBridge } from '../core/event-bus/ExtensionEventBridge';
import { ConsoleErrorReporter } from '../core/error/ConsoleErrorReporter';
import {
  SessionEvents,
  PromptEvents,
  CognitiveEvents,
  ResponseEvents,
  ThinkThroughEvents,
  InsightEvents,
  HardwareEvents,
  IdentityEvents,
  EventType
} from '../core/event-bus/registry';
import { BackgroundQueryRequest } from '../core/ipc/messages';
import { CognisDatabase } from '../storage/indexeddb/CognisDatabase';
import { migrations } from '../storage/migrations';
import { RetentionRepository } from '../storage/repositories/RetentionRepository';
import { RetentionPolicy } from '../storage/retention/RetentionPolicy';
import { ChromeLocalKeyValueStore } from '../shared/KeyValueStore';
import { initializeRetentionScheduler } from './retention-scheduler';
import { BackgroundServices } from './BackgroundServices';
import { BadgeController, ChromeBadgeSurface, ChromePanelPresence } from './thinkthrough/BadgeController';

const allEvents: EventType[] = [
  ...Object.values(SessionEvents),
  ...Object.values(PromptEvents),
  ...Object.values(CognitiveEvents),
  ...Object.values(ResponseEvents),
  ...Object.values(ThinkThroughEvents),
  ...Object.values(InsightEvents),
  ...Object.values(HardwareEvents),
  ...Object.values(IdentityEvents),
];

/** Pages act on these. Everything else stays in the tab it came from. */
const TAB_EVENTS: ReadonlySet<EventType> = new Set<EventType>([
  ...Object.values(SessionEvents),
  ...Object.values(ThinkThroughEvents),
  ...Object.values(IdentityEvents),
]);

/**
 * Background Service Worker Composition Root
 *
 * Chrome wiring only. What the background actually does is in BackgroundServices.
 *
 * Chrome wakes this worker by delivering a message, and drops messages that find no
 * listener once the script has run. So every listener is added synchronously here, and
 * what arrives before the database is open waits for it.
 */
function bootstrapBackground(): void {
  const errorReporter = new ConsoleErrorReporter();
  const eventBus = new EventBus(errorReporter);

  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch((err) => {
    console.warn('[Background] Failed to set sidePanel behavior:', err);
  });

  const eventBridge = new ExtensionEventBridge('background', eventBus, allEvents, {
    forwardToTabs: (type) => TAB_EVENTS.has(type),
    // Response text is used here and nowhere else (ADR-019).
    forwardToPanels: (type) => type !== ResponseEvents.CHUNK,
  });
  eventBridge.holdInbound();
  eventBridge.initialize();

  const presence = new ChromePanelPresence();
  const ready = startServices(eventBus, errorReporter, presence);

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isQuery(message)) return undefined;
    ready
      .then((services) => services.query(message as never))
      .then(sendResponse)
      .catch((error) => {
        console.error(`[Background] ${message.type} failed:`, error);
        sendResponse({ error: error instanceof Error ? error.message : 'Unknown error' });
      });
    return true; // the answer is asynchronous
  });

  ready.then(
    () => {
      eventBridge.releaseInbound();
      console.log('[Background] Bootstrap complete. Cognis is active.');
    },
    (error) => errorReporter.report(error, { eventType: 'system.bootstrap.failed', source: 'BackgroundBootstrap' })
  );
}

async function startServices(
  eventBus: EventBus,
  errorReporter: ConsoleErrorReporter,
  presence: ChromePanelPresence
): Promise<BackgroundServices> {
  const db = new CognisDatabase(migrations);
  await db.open();
  const settings = new ChromeLocalKeyValueStore();
  const services = new BackgroundServices({ eventBus, db, settings, errorReporter });

  new BadgeController({
    eventBus,
    surface: new ChromeBadgeSurface(),
    presence,
    settings,
    loadModel: async (sessionId) => (await services.query({ type: 'QUERY_THINKTHROUGH_SESSION', sessionId })).model,
  }).start();

  initializeRetentionScheduler(db, new RetentionPolicy(new RetentionRepository(db), eventBus, errorReporter));
  return services;
}

function isQuery(message: unknown): message is BackgroundQueryRequest {
  const type = (message as { type?: unknown } | null)?.type;
  return typeof type === 'string' && (type.startsWith('QUERY_') || type.startsWith('DATA_'));
}

bootstrapBackground();
