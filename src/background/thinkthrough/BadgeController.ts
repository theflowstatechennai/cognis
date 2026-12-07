/// <reference types="chrome" />
import { EventBusContract } from '../../core/event-bus';
import { ThinkThroughEvents } from '../../core/event-bus/registry';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import { KeyValueStore, THINKTHROUGH_STORAGE_KEYS } from '../../shared/KeyValueStore';

/**
 * BadgeController (ADR-025, findings F5)
 *
 * The side panel cannot be opened without a user gesture, so pending Think-through
 * questions are signalled by a quiet toolbar badge: the COUNT of unresolved
 * questions, in a neutral colour. No sound, no notification permission, no
 * auto-open, no animation.
 *
 * The badge is cleared while a panel is connected, when the session ends, when
 * nothing is pending, and when the user has switched the badge off (setting). It
 * only counts questions that are actually shown, so withheld opportunities never
 * produce a badge in an `off` session.
 *
 * It keeps its own pending set from the event stream (not from the projection, whose
 * async write may not have landed yet) and hydrates from the read model when it first
 * sees a session after a service-worker restart.
 */

export interface BadgeSurface {
  setText(text: string): void;
  setColor(color: string): void;
}

export interface PanelPresence {
  isOpen(): boolean;
  onChange(listener: () => void): void;
}

export class ChromeBadgeSurface implements BadgeSurface {
  public setText(text: string): void {
    void chrome.action.setBadgeText({ text });
  }
  public setColor(color: string): void {
    void chrome.action.setBadgeBackgroundColor({ color });
  }
}

/** Tracks open side panels via their persistent bridge ports (no core change needed). */
export class ChromePanelPresence implements PanelPresence {
  private count = 0;
  private readonly listeners: Array<() => void> = [];

  constructor(portName = 'cognis-event-bridge') {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== portName) return;
      this.count++;
      this.notify();
      port.onDisconnect.addListener(() => {
        this.count = Math.max(0, this.count - 1);
        this.notify();
      });
    });
  }
  public isOpen(): boolean { return this.count > 0; }
  public onChange(listener: () => void): void { this.listeners.push(listener); }
  private notify(): void { this.listeners.forEach((l) => l()); }
}

const BADGE_COLOR = '#6B7280';
const MAX_SHOWN = 9;

export interface BadgeControllerDeps {
  readonly eventBus: EventBusContract;
  readonly surface: BadgeSurface;
  readonly presence: PanelPresence;
  readonly settings: KeyValueStore;
  /** Loads a session's Think-through model (for hydration after a service-worker restart). */
  readonly loadModel: (sessionId: string) => Promise<ThinkThroughSessionReadModel | null>;
}

export class BadgeController {
  private sessionId: string | null = null;
  private pending = new Set<string>();
  private lastText: string | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: BadgeControllerDeps) {}

  public start(): void {
    const { eventBus, presence } = this.deps;
    this.deps.surface.setColor(BADGE_COLOR);

    eventBus.subscribe('session.started', (e) => this.enqueue(() => this.switchSession(String(e.sessionId), false)));
    eventBus.subscribe('session.ended', () => this.enqueue(async () => {
      this.pending.clear();
      this.sessionId = null;
      await this.render();
    }));
    eventBus.subscribe('thinkthrough.suggested', (e) => this.enqueue(async () => {
      await this.ensureSession(String(e.sessionId));
      this.pending.add(e.payload.interventionId);
      await this.render();
    }));
    for (const type of [ThinkThroughEvents.ANSWERED, ThinkThroughEvents.SKIPPED, ThinkThroughEvents.DISMISSED] as const) {
      eventBus.subscribe(type, (e) => this.enqueue(async () => {
        await this.ensureSession(String(e.sessionId));
        this.pending.delete((e.payload as { interventionId: string }).interventionId);
        await this.render();
      }));
    }
    presence.onChange(() => this.enqueue(() => this.render()));
  }

  /** Resolves when queued updates are done. For tests. */
  public idle(): Promise<void> {
    return this.chain;
  }

  private enqueue(fn: () => Promise<void>): void {
    this.chain = this.chain.then(fn).catch((err) => console.error('[BadgeController] update failed:', err));
  }

  private async ensureSession(sessionId: string): Promise<void> {
    if (this.sessionId !== sessionId) {
      await this.switchSession(sessionId, true);
    }
  }

  private async switchSession(sessionId: string, hydrate: boolean): Promise<void> {
    this.sessionId = sessionId;
    this.pending = new Set<string>();
    if (hydrate) {
      const model = await this.deps.loadModel(sessionId);
      if (model) {
        for (const item of Object.values(model.items)) {
          if (item.status === 'pending') this.pending.add(item.interventionId);
        }
      }
    }
    await this.render();
  }

  private async render(): Promise<void> {
    const enabled = (await this.deps.settings.get<boolean>(THINKTHROUGH_STORAGE_KEYS.badgeEnabled)) ?? true;
    let text = '';
    if (enabled && !this.deps.presence.isOpen() && this.pending.size > 0) {
      text = this.pending.size > MAX_SHOWN ? `${MAX_SHOWN}+` : String(this.pending.size);
    }
    if (text !== this.lastText) {
      this.lastText = text;
      this.deps.surface.setText(text);
    }
  }
}
