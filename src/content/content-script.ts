import { EventBus } from '../core/event-bus/EventBus';
import { ExtensionEventBridge } from '../core/event-bus/ExtensionEventBridge';
import { ConsoleErrorReporter } from '../core/error/ConsoleErrorReporter';
import { PlatformManager } from '../platforms/manager/PlatformManager';
import { GapDetectionEngine } from '../engines/gap/GapDetectionEngine';
import { StateEngine } from '../engines/state/StateEngine';
import { ThinkThroughEngine } from '../engines/thinkthrough/ThinkThroughEngine';
import { ContentScriptEnricher } from './ContentScriptEnricher';
import { EnrichmentPreference } from './EnrichmentPreference';
import { ChromeLocalKeyValueStore } from '../shared/KeyValueStore';
import { EnrichmentEngine } from '../engines/enrichment/EnrichmentEngine';
import { registerComposerInsertHandler } from './ComposerInsertHandler';
import { ComposerWriter } from '../platforms/composer/ComposerWriter';
import { SelectorRegistry } from '../platforms/selectors/registry';
import { isDirectInsertionEnabled } from '../core/config/composer-insertion-gates-loader';
import { DomainEvent } from '../core/event-bus/contracts';
import {
  SessionEvents,
  PromptEvents,
  CognitiveEvents,
  ResponseEvents,
  ThinkThroughEvents,
  EventType
} from '../core/event-bus/registry';
import { toSessionId } from '../core/types/session.types';

const eventsToBridge: EventType[] = [
  ...Object.values(PromptEvents),
  ...Object.values(ResponseEvents),
  ...Object.values(CognitiveEvents),
  // Events this context produces (the engine). Panel-originated events arrive inbound and are not listed.
  ThinkThroughEvents.SUGGESTED,
  ThinkThroughEvents.WITHHELD,
  ThinkThroughEvents.DISMISSED,
  SessionEvents.PAUSED,
  SessionEvents.RESUMED,
  SessionEvents.STARTED,
  SessionEvents.ENDED
];

import {
  QueryActiveSessionRequest,
  QueryActiveSessionResponse,
  QueryIdentityProfileRequest,
  QueryIdentityProfileResponse,
  QuerySessionGapsRequest,
  QuerySessionGapsResponse
} from '../core/ipc/messages';

async function bootstrapContentScript(): Promise<void> {
  const hostname = window.location.hostname;
  const isSupportedPlatform =
    hostname.includes('chatgpt.com') ||
    hostname.includes('claude.ai') ||
    hostname.includes('gemini.google.com');
  if (!isSupportedPlatform) {
    console.warn('[Cognis] Content script loaded on unsupported domain:', hostname);
    return;
  }

  const errorReporter = new ConsoleErrorReporter();
  const eventBus = new EventBus(errorReporter);
  
  const eventBridge = new ExtensionEventBridge('content-script', eventBus, eventsToBridge);
  eventBridge.initialize();

  const gapEngine = new GapDetectionEngine(eventBus);
  gapEngine.start();

  const thinkThroughEngine = new ThinkThroughEngine(eventBus);
  thinkThroughEngine.start();

  // "Add to my prompt": a transient panel->tab command, gated per provider (ADR-025).
  registerComposerInsertHandler({
    extensionId: chrome.runtime.id,
    getUrl: () => window.location.href,
    resolveConfig: (url) => SelectorRegistry.resolve(url),
    isEnabled: isDirectInsertionEnabled,
    writer: new ComposerWriter(),
  });

  const stateEngine = new StateEngine(eventBus);
  stateEngine.start();

  // Deterministic Asynchronous Bootstrap Sequence
  const activeSessionReq: QueryActiveSessionRequest = { type: 'QUERY_ACTIVE_SESSION' };
  const sessionRes = await new Promise<QueryActiveSessionResponse>((resolve) =>
    chrome.runtime.sendMessage(activeSessionReq, resolve)
  );

  let identityProfile = undefined;
  let initialActiveGaps = undefined;
  const activeSessionId = sessionRes?.session?.sessionId;

  if (activeSessionId) {
    const identityReq: QueryIdentityProfileRequest = { type: 'QUERY_IDENTITY_PROFILE' };
    const gapsReq: QuerySessionGapsRequest = { type: 'QUERY_SESSION_GAPS', sessionId: activeSessionId };

    const [identityRes, gapsRes] = await Promise.all([
      new Promise<QueryIdentityProfileResponse>((resolve) => chrome.runtime.sendMessage(identityReq, resolve)),
      new Promise<QuerySessionGapsResponse>((resolve) => chrome.runtime.sendMessage(gapsReq, resolve))
    ]);

    if (!chrome.runtime.lastError) {
      if (identityRes?.onboarding) {
        identityProfile = identityRes.onboarding;
      }
      if (gapsRes?.gapProfile?.gaps) {
        initialActiveGaps = Object.keys(gapsRes.gapProfile.gaps) as any[];
      }
    }
  }

  // Prompt enrichment is opt-in (ADR-026): off unless the user switched it on in the panel.
  const enrichmentPreference = new EnrichmentPreference(new ChromeLocalKeyValueStore());
  await enrichmentPreference.start();

  const pureEngine = new EnrichmentEngine();
  const enrichmentEngine = new ContentScriptEnricher(
    eventBus,
    pureEngine,
    1500,
    identityProfile,
    initialActiveGaps,
    () => enrichmentPreference.isEnabled()
  );
  enrichmentEngine.start();

  const platformManager = new PlatformManager(eventBus, gapEngine, enrichmentEngine);
  platformManager.prepareAdapter(window.location.href);

  if (activeSessionId) {
    console.log('[Cognis] Recovered active session:', activeSessionId);
    platformManager.beginObservation(toSessionId(activeSessionId));
  } else {
    platformManager.beginObservation();
  }

  eventBus.subscribe(SessionEvents.STARTED, (event: DomainEvent<any>) => {
    console.log('[Cognis] Authoritative session started received in content script:', event.payload);
    platformManager.beginObservation(event.sessionId);
  });

  eventBus.subscribe(SessionEvents.ENDED, (event: DomainEvent<any>) => {
    console.log('[Cognis] Authoritative session ended received in content script:', event.payload);
    platformManager.endObservation();
  });

  console.log('[Cognis] Content script initialized. Platform Ready.');
}

bootstrapContentScript().catch(err => console.error('[Cognis] Bootstrap failed', err));
