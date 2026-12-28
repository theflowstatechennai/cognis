import { PlatformAdapter } from '../interfaces/PlatformAdapter';
import { EventBus } from '../../core/event-bus/EventBus';
import { SessionId } from '../../core/types/session.types';
import { ResponseObserver } from '../observers/ResponseObserver';
import { TypingObserver } from '../observers/TypingObserver';
import { ReadingObserver } from '../observers/ReadingObserver';
import { SelectorRegistry } from '../selectors/registry';
import { GapDetectionEngine } from '../../engines/gap/GapDetectionEngine';
import { PromptEnricher } from '../interfaces/PromptEnricher';
import { SubmitInterceptor } from '../observers/SubmitInterceptor';

/**
 * ChatGPT Platform Adapter
 *
 * Acts exclusively as a Composition Root.
 * Instantiates dedicated Observers based on versioned selectors.
 * Strictly isolating DOM APIs from pure business logic.
 * Contains ZERO enrichment, state, or analytics logic.
 */
export class ChatGPTAdapter implements PlatformAdapter {
  private responseObserver: ResponseObserver | null = null;
  private typingObserver: TypingObserver | null = null;
  private readingObserver: ReadingObserver | null = null;
  private submitInterceptor: SubmitInterceptor | null = null;

  constructor(
    private readonly eventBus: EventBus,
    private readonly gapEngine?: GapDetectionEngine,
    private readonly promptEnricher?: PromptEnricher,
    /** The web preview runs this adapter on a local page and passes the site it imitates. */
    private readonly getUrl: () => string = () => window.location.href
  ) {}

  public start(sessionId: SessionId): void {
    const config = SelectorRegistry.resolve(this.getUrl());
    if (!config) {
      console.warn('[ChatGPTAdapter] Platform configuration not found for URL.');
      return;
    }

    this.responseObserver = new ResponseObserver(this.eventBus, config, sessionId);
    this.typingObserver = new TypingObserver(this.eventBus, config, sessionId, this.gapEngine);
    this.readingObserver = new ReadingObserver(this.eventBus, config, sessionId);
    this.submitInterceptor = new SubmitInterceptor(this.eventBus, config, sessionId, this.promptEnricher);

    this.responseObserver.connect();
    this.typingObserver.connect();
    this.readingObserver.connect();
    this.submitInterceptor.connect();
    
    console.log('[ChatGPTAdapter] Started observing ChatGPT via Composition Root.');
  }

  public stop(): void {
    if (this.responseObserver) {
      this.responseObserver.destroy();
      this.responseObserver = null;
    }
    if (this.typingObserver) {
      this.typingObserver.destroy();
      this.typingObserver = null;
    }
    if (this.readingObserver) {
      this.readingObserver.destroy();
      this.readingObserver = null;
    }
    if (this.submitInterceptor) {
      this.submitInterceptor.destroy();
      this.submitInterceptor = null;
    }
    
    console.log('[ChatGPTAdapter] Stopped observing ChatGPT.');
  }
}
