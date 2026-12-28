import { EventBus } from '../../core/event-bus/EventBus';
import { PlatformConfig } from '../selectors/interfaces';
import { SessionId } from '../../core/types/session.types';
import { PromptEnricher } from '../interfaces/PromptEnricher';
import { PromptEvents } from '../../core/event-bus/registry';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';

/** Lets React/ProseMirror commit the text we wrote before the send button is used. */
const EDITOR_FLUSH_MS = 50;
/** How long to wait for a usable send button once we hold back the user's Enter. */
const SEND_BUTTON_WAIT_MS = 1000;
/** How long to watch for the composer to empty, which is the sign the site sent the prompt. */
const SEND_CONFIRM_MS = 1500;
const POLL_MS = 10;
/** Sites may turn one Enter into a button click too; both belong to the same send. */
const DUPLICATE_WINDOW_MS = 50;

/**
 * SubmitInterceptor
 *
 * What & why: records `prompt.sent` and, only when the user has switched prompt
 * enrichment on, wraps the prompt before it goes out.
 *
 * The user's send must never depend on Cognis:
 * - Enrichment off (the default): the event is only observed, never blocked.
 * - Enrichment on: Enter/click is held back only if a usable send button exists. If the
 *   button then disappears, the user's own text is restored and Enter is replayed.
 * - `prompt.sent` is recorded only when a send is about to happen or was seen to happen.
 */
export class SubmitInterceptor {
  private isDestroyed = false;
  /** Holding the user's send while the enriched text is written. */
  private isEnriching = false;
  /** Waiting to see whether a native send went through (or skipping its duplicate event). */
  private isSettling = false;
  /** Our own replayed click/Enter; must reach the site untouched. */
  private isReplaying = false;
  private abortController: AbortController = new AbortController();
  
  constructor(
    private readonly eventBus: EventBus,
    private readonly config: PlatformConfig,
    private readonly sessionId: SessionId,
    private readonly promptEnricher?: PromptEnricher
  ) {}

  public connect(): boolean {
    if (this.isDestroyed) {
      console.warn('[SubmitInterceptor] Cannot reconnect a destroyed observer.');
      return false;
    }

    const options = { capture: true, signal: this.abortController.signal };
    
    document.addEventListener('keydown', (e) => {
      let target = e.target as Element;
      if (target && target.nodeType === Node.TEXT_NODE) {
          target = target.parentElement as Element;
      }

      if (target && target.closest) {
          const matchedInput = target.closest(this.config.selectors.promptInput);
          if (matchedInput) {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              this.onSubmitTriggered(e);
            }
          }
      }
    }, options);

    document.addEventListener('click', (e) => {
      let target = e.target as Element;
      if (target && target.nodeType === Node.TEXT_NODE) {
          target = target.parentElement as Element;
      }

      if (this.config.selectors.submitButton && target && target.closest && target.closest(this.config.selectors.submitButton)) {
        this.onSubmitTriggered(e);
      }
    }, options);

    console.log('[SubmitInterceptor] Attached and observing.');
    return true;
  }

  public disconnect(): void {
    this.abortController.abort();
  }

  public destroy(): void {
    this.disconnect();
    this.isDestroyed = true;
    console.log('[SubmitInterceptor] Destroyed.');
  }

  private getInputValue(node: HTMLElement): string {
    if ('value' in node) {
      return (node as HTMLInputElement | HTMLTextAreaElement).value || '';
    }
    return node.innerText || node.textContent || '';
  }

  private setInputValue(node: HTMLElement, value: string): void {
    if ('value' in node) {
      const el = node as HTMLInputElement | HTMLTextAreaElement;
      el.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      node.focus();
      // Select all existing text to replace it
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(node);
      selection?.removeAllRanges();
      selection?.addRange(range);
      
      // Use execCommand to trigger native browser input events that ProseMirror/React respect
      document.execCommand('insertText', false, value);
    }
  }

  private findInput(): HTMLElement | null {
    return document.querySelector(this.config.selectors.promptInput) as HTMLElement | null;
  }

  private findUsableSubmitButton(): HTMLElement | null {
    if (!this.config.selectors.submitButton) return null;
    const button = document.querySelector(this.config.selectors.submitButton) as HTMLButtonElement | null;
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return null;
    return button;
  }

  private isComposerEmpty(): boolean {
    const input = this.findInput();
    return input !== null && !this.getInputValue(input).trim();
  }

  private cyrb53(str: string, seed = 0): number {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0, ch; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }

  private onSubmitTriggered(e: Event): void {
    if (this.isReplaying) return;

    if (this.isEnriching) {
      // A second Enter while we are rewriting the text would send it half-written, or twice.
      this.block(e);
      return;
    }
    if (this.isSettling) return;

    const input = this.findInput();
    if (!input) return;

    const rawText = this.getInputValue(input);
    if (!rawText.trim()) return;

    if (this.promptEnricher?.isEnabled() && this.findUsableSubmitButton()) {
      this.block(e);
      void this.submitEnriched(this.promptEnricher, input, rawText);
      return;
    }

    this.observeNativeSubmit(rawText);
  }

  private block(e: Event): void {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** The site handles the send. We only record it. */
  private observeNativeSubmit(rawText: string): void {
    if (this.findUsableSubmitButton()) {
      // Recorded before the site reacts, so the response that follows is attributed to it.
      this.publishSent(rawText, false);
      this.isSettling = true;
      setTimeout(() => { this.isSettling = false; }, DUPLICATE_WINDOW_MS);
      return;
    }
    // No send button (the reply is still streaming, or the site changed): Enter may do nothing.
    void this.recordIfSent(rawText);
  }

  private async recordIfSent(text: string): Promise<void> {
    this.isSettling = true;
    try {
      if (await this.waitUntil(() => this.isComposerEmpty(), SEND_CONFIRM_MS)) {
        this.publishSent(text, false);
      }
    } finally {
      this.isSettling = false;
    }
  }

  private async submitEnriched(enricher: PromptEnricher, input: HTMLElement, rawText: string): Promise<void> {
    this.isEnriching = true;
    try {
      let finalText = rawText;
      try {
        finalText = await enricher.enrich(rawText, this.sessionId);
      } catch (error) {
        console.error('[SubmitInterceptor] Enrichment failed; sending the original prompt:', error);
      }

      const wasEnriched = finalText !== rawText;
      if (wasEnriched) this.setInputValue(input, finalText);
      await this.delay(EDITOR_FLUSH_MS);

      if (await this.waitUntil(() => this.findUsableSubmitButton() !== null, SEND_BUTTON_WAIT_MS)) {
        this.publishSent(finalText, wasEnriched);
        this.replay(() => this.findUsableSubmitButton()?.click());
        return;
      }

      // The button went away after we held back Enter. Give the user their own text and Enter back.
      const current = this.findInput() ?? input;
      if (wasEnriched) this.setInputValue(current, rawText);
      await this.delay(EDITOR_FLUSH_MS);
      this.replay(() => this.pressEnter(current));
    } finally {
      this.isEnriching = false;
    }
    await this.recordIfSent(rawText);
  }

  private publishSent(text: string, wasEnriched: boolean): void {
    if (this.isDestroyed) return;
    this.eventBus.publish(
      PromptEvents.SENT,
      createDomainEvent(PromptEvents.SENT, this.sessionId, 'perception.submit', {
        promptHash: this.cyrb53(text).toString(),
        textLength: text.length,
        wordCount: text.split(/\s+/).filter(w => w.length > 0).length,
        wasEnriched
      }) as any
    );
  }

  private pressEnter(target: HTMLElement): void {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
    }));
  }

  private replay(action: () => void): void {
    this.isReplaying = true;
    try {
      action();
    } finally {
      this.isReplaying = false;
    }
  }

  private async waitUntil(condition: () => boolean, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (condition()) return true;
      if (Date.now() >= deadline) return false;
      await this.delay(POLL_MS);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
