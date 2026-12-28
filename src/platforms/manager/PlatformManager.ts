import { PlatformAdapter } from '../interfaces/PlatformAdapter';
import { ChatGPTAdapter } from '../chatgpt/ChatGPTAdapter';
import { ClaudeAdapter } from '../claude/ClaudeAdapter';
import { GeminiAdapter } from '../gemini/GeminiAdapter';
import { EventBus } from '../../core/event-bus/EventBus';
import { SessionId, toSessionId } from '../../core/types/session.types';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { SessionEvents } from '../../core/event-bus/registry';
import { GapDetectionEngine } from '../../engines/gap/GapDetectionEngine';
import { PromptEnricher } from '../interfaces/PromptEnricher';

/**
 * Platform Manager
 *
 * Responsible for detecting the current host environment (e.g., ChatGPT, Claude)
 * based on URL or DOM signatures, and instantiating the correct PlatformAdapter.
 * It manages the lifecycle of the active adapter and orchestrates global session events.
 */
export class PlatformManager {
  private activeAdapter: PlatformAdapter | null = null;
  private currentSessionId: SessionId | null = null;
  private url = '';
  /** True when this page started the session itself, so closing the page ends it. */
  private ownsSession = false;
  /** True while the user has paused the session from the panel. */
  private suspended = false;
  private hiddenAt: number | null = null;

  private boundOnVisibilityChange = this.onVisibilityChange.bind(this);
  private boundOnBeforeUnload = this.onBeforeUnload.bind(this);

  constructor(
    private readonly eventBus: EventBus,
    private readonly gapEngine?: GapDetectionEngine,
    private readonly promptEnricher?: PromptEnricher
  ) {}

  /**
   * Phase 1: Prepares the platform adapter based on URL. Does not start observation.
   */
  public prepareAdapter(currentUrl: string = window.location.href): void {
    if (this.activeAdapter) {
      this.endObservation();
    }

    this.url = currentUrl;
    this.activeAdapter = this.createAdapterForUrl(currentUrl);

    if (!this.activeAdapter) {
      console.warn('[PlatformManager] No supported platform detected for URL:', currentUrl);
    }
  }

  /**
   * Phase 2: Begins observation for an explicit or implicitly created session.
   */
  public beginObservation(sessionId?: SessionId): void {
    if (!this.activeAdapter) {
      console.warn('[PlatformManager] Cannot begin observation: no active adapter prepared.');
      return;
    }

    if (this.currentSessionId) {
      if (!sessionId || sessionId === this.currentSessionId) return;
      // The user started a named session in the panel: this page follows it. One page never
      // records under one id while the panel shows another.
      const previous = this.currentSessionId;
      const owned = this.ownsSession;
      this.endObservation();
      if (owned) this.publishEnded(previous, 'navigation');
    }

    let actualSessionId = sessionId;
    let generatedEvent = null;

    if (!actualSessionId) {
      actualSessionId = toSessionId(crypto.randomUUID());
      const platform = this.getPlatformName(this.url);

      generatedEvent = createDomainEvent(
        SessionEvents.STARTED,
        actualSessionId,
        'platform-adapter',
        { platform }
      );
    }

    // Set state before publishing to prevent reentrancy loops from synchronous listeners
    this.currentSessionId = actualSessionId;
    this.ownsSession = generatedEvent !== null;

    if (generatedEvent) {
      this.eventBus.publish(SessionEvents.STARTED, generatedEvent);
    }

    // Start the platform adapter
    this.activeAdapter.start(this.currentSessionId);

    // Bind lifecycle listeners for session pause/end logic
    document.addEventListener('visibilitychange', this.boundOnVisibilityChange);
    window.addEventListener('beforeunload', this.boundOnBeforeUnload);
  }

  /**
   * Phase 3: Ends observation when a session is explicitly ended by the user.
   */
  public endObservation(): void {
    if (this.activeAdapter) {
      this.activeAdapter.stop();
    }

    document.removeEventListener('visibilitychange', this.boundOnVisibilityChange);
    window.removeEventListener('beforeunload', this.boundOnBeforeUnload);

    this.currentSessionId = null;
    this.ownsSession = false;
    this.suspended = false;
    this.hiddenAt = null;
  }

  public getSessionId(): SessionId | null {
    return this.currentSessionId;
  }

  /** The user paused the session: stop observing the page, keep the session. */
  public suspend(): void {
    if (!this.currentSessionId || this.suspended) return;
    this.suspended = true;
    this.activeAdapter?.stop();
  }

  public resume(): void {
    if (!this.currentSessionId || !this.suspended) return;
    this.suspended = false;
    this.activeAdapter?.start(this.currentSessionId);
  }

  private onVisibilityChange(): void {
    if (!this.currentSessionId || this.suspended) return;

    if (document.visibilityState === 'visible') {
      if (this.hiddenAt === null) return;
      const pauseDurationMs = Math.max(0, Date.now() - this.hiddenAt);
      this.hiddenAt = null;
      this.eventBus.publish(SessionEvents.RESUMED, createDomainEvent(
        SessionEvents.RESUMED,
        this.currentSessionId,
        'perception.lifecycle',
        { pauseDurationMs }
      ));
    } else if (this.hiddenAt === null) {
      this.hiddenAt = Date.now();
      this.eventBus.publish(SessionEvents.PAUSED, createDomainEvent(
        SessionEvents.PAUSED,
        this.currentSessionId,
        'perception.lifecycle',
        { reason: 'tab_hidden' }
      ));
    }
  }

  private onBeforeUnload(): void {
    // A session the user named in the panel outlives a reload of the page.
    if (this.currentSessionId && this.ownsSession) {
      this.publishEnded(this.currentSessionId, 'navigation');
    }
  }

  private publishEnded(sessionId: SessionId, reason: 'navigation'): void {
    this.eventBus.publish(SessionEvents.ENDED, createDomainEvent(
      SessionEvents.ENDED,
      sessionId,
      'perception.lifecycle',
      { reason }
    ));
  }

  private createAdapterForUrl(url: string): PlatformAdapter | null {
    if (url.includes('chatgpt.com')) {
      return new ChatGPTAdapter(this.eventBus, this.gapEngine, this.promptEnricher, () => this.url);
    }
    if (url.includes('claude.ai')) {
      return new ClaudeAdapter(this.eventBus, this.gapEngine, this.promptEnricher, () => this.url);
    }
    if (url.includes('gemini.google.com')) {
      return new GeminiAdapter(this.eventBus, this.gapEngine, this.promptEnricher, () => this.url);
    }
    return null;
  }

  private getPlatformName(url: string): string {
    if (url.includes('chatgpt.com')) return 'chatgpt';
    if (url.includes('claude.ai')) return 'claude';
    if (url.includes('gemini.google.com')) return 'gemini';
    return 'unknown';
  }
}
