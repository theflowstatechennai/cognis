import { EventBusContract } from '../../core/event-bus/types';
import { BridgeStatus } from '../../core/event-bus/ExtensionEventBridge';
import { BackgroundQueries } from '../../core/ipc/messages';
import { KeyValueStore } from '../../shared/KeyValueStore';
import { AnswerStore } from './AnswerStore';
import type { ComposerGateway } from './ComposerGateway';
import { EnrichmentSettings, KeyValueEnrichmentSettings } from './EnrichmentSettings';
import { IdentityStore } from './IdentityStore';
import type { PageMonitor } from './PageMonitor';
import { SessionStore } from './SessionStore';
import { Store } from './Store';
import { QueryThinkThroughGateway, ThinkThroughGateway } from './ThinkThroughGateway';
import { BusThinkThroughService, ThinkThroughService } from './ThinkThroughService';
import { KeyValueThinkThroughSettings, ThinkThroughSettings } from './ThinkThroughSettings';

/** Everything the panel's components may use. They reach it through `useSidepanelRuntime()`. */
export interface SidepanelContainer {
  readonly eventBus: EventBusContract;
  readonly queries: BackgroundQueries;
  readonly settings: KeyValueStore;
  readonly connection: Store<BridgeStatus>;
  readonly session: SessionStore;
  readonly identity: IdentityStore;
  readonly answer: AnswerStore;
  readonly page: PageMonitor;
  readonly composerGateway: ComposerGateway;
  readonly thinkThroughService: ThinkThroughService;
  readonly thinkThroughGateway: ThinkThroughGateway;
  readonly thinkThroughSettings: ThinkThroughSettings;
  readonly enrichmentSettings: EnrichmentSettings;
}

export interface ContainerParts {
  readonly eventBus: EventBusContract;
  readonly queries: BackgroundQueries;
  readonly settings: KeyValueStore;
  readonly connection: Store<BridgeStatus>;
  readonly page: PageMonitor;
  readonly composerGateway: ComposerGateway;
}

/** Built the same way in the extension and in the web preview; only the parts differ. */
export function createContainer(parts: ContainerParts): SidepanelContainer {
  const { eventBus, queries, settings } = parts;
  return Object.freeze({
    ...parts,
    session: new SessionStore(eventBus, queries),
    identity: new IdentityStore(eventBus, queries, settings),
    answer: new AnswerStore(eventBus),
    thinkThroughService: new BusThinkThroughService(eventBus),
    thinkThroughGateway: new QueryThinkThroughGateway(queries),
    thinkThroughSettings: new KeyValueThinkThroughSettings(settings),
    enrichmentSettings: new KeyValueEnrichmentSettings(settings),
  });
}

/** Loads what the background knows. Used at start and every time the link comes back. */
export async function syncContainer(container: SidepanelContainer): Promise<void> {
  try {
    await Promise.all([container.session.load(), container.identity.load()]);
    container.connection.set('connected');
  } catch (error) {
    console.warn('[Cognis] The background did not answer:', error);
    container.connection.set('disconnected');
  }
}
