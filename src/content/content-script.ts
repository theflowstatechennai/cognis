import { EventBus } from '../core/event-bus/EventBus';
import { ExtensionEventBridge } from '../core/event-bus/ExtensionEventBridge';
import { ConsoleErrorReporter } from '../core/error/ConsoleErrorReporter';
import {
  SessionEvents,
  PromptEvents,
  CognitiveEvents,
  ResponseEvents,
  ThinkThroughEvents,
  EventType
} from '../core/event-bus/registry';
import { isDirectInsertionEnabled } from '../core/config/composer-insertion-gates-loader';
import { ComposerWriter } from '../platforms/composer/ComposerWriter';
import { SelectorRegistry } from '../platforms/selectors/registry';
import { ChromeLocalKeyValueStore } from '../shared/KeyValueStore';
import { ChromeQueryClient } from '../shared/QueryClient';
import { registerComposerInsertHandler } from './ComposerInsertHandler';
import { ContentRuntime } from './ContentRuntime';
import { answerPagePing } from './PagePing';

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

/** Content script composition root: Chrome wiring only. The work is in ContentRuntime. */
async function bootstrapContentScript(): Promise<void> {
  if (!SelectorRegistry.resolve(window.location.href)) {
    console.warn('[Cognis] Content script loaded on unsupported page:', window.location.hostname);
    return;
  }

  const eventBus = new EventBus(new ConsoleErrorReporter());
  new ExtensionEventBridge('content-script', eventBus, eventsToBridge).initialize();

  // "Add to my prompt": a transient panel->tab command, gated per provider (ADR-025).
  registerComposerInsertHandler({
    extensionId: chrome.runtime.id,
    getUrl: () => window.location.href,
    resolveConfig: (url) => SelectorRegistry.resolve(url),
    isEnabled: isDirectInsertionEnabled,
    writer: new ComposerWriter(),
  });

  const runtime = new ContentRuntime({
    eventBus,
    queries: new ChromeQueryClient(),
    settings: new ChromeLocalKeyValueStore(),
    url: window.location.href,
  });
  answerPagePing(() => runtime.getSessionId());
  await runtime.start();
}

bootstrapContentScript().catch(err => console.error('[Cognis] Bootstrap failed', err));
