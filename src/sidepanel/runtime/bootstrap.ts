import { EventBus } from '../../core/event-bus/EventBus';
import { BridgeStatus, ExtensionEventBridge } from '../../core/event-bus/ExtensionEventBridge';
import { ConsoleErrorReporter } from '../../core/error/ConsoleErrorReporter';
import {
  SessionEvents,
  PromptEvents,
  CognitiveEvents,
  ResponseEvents,
  ThinkThroughEvents,
  InsightEvents,
  IdentityEvents,
  EventType,
} from '../../core/event-bus/registry';
import { ChromeLocalKeyValueStore } from '../../shared/KeyValueStore';
import { ChromeQueryClient } from '../../shared/QueryClient';
import { ChromeComposerGateway } from './ComposerGateway';
import { createContainer, SidepanelContainer, syncContainer } from './container';
import { ChromePageMonitor } from './PageMonitor';
import { Store } from './Store';

/** Events that may originate in the panel. The rest only ever arrive. */
const BRIDGED_EVENTS: EventType[] = [
  ...Object.values(SessionEvents),
  ...Object.values(PromptEvents),
  ...Object.values(CognitiveEvents),
  ...Object.values(ResponseEvents),
  ...Object.values(ThinkThroughEvents),
  ...Object.values(InsightEvents),
  ...Object.values(IdentityEvents),
];

/** Side panel composition root: Chrome wiring only. */
export function bootstrapSidepanelRuntime(): SidepanelContainer {
  const eventBus = new EventBus(new ConsoleErrorReporter());
  const connection = new Store<BridgeStatus>('connected');
  const container = createContainer({
    eventBus,
    queries: new ChromeQueryClient(),
    settings: new ChromeLocalKeyValueStore(),
    connection,
    page: new ChromePageMonitor(),
    composerGateway: new ChromeComposerGateway(),
  });

  new ExtensionEventBridge('side-panel', eventBus, BRIDGED_EVENTS, {
    // Events may have been missed while the link was down, so load again when it returns.
    onStatusChange: (status) => (status === 'connected' ? void syncContainer(container) : connection.set(status)),
  }).initialize();
  return container;
}
