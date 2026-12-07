/**
 * ViewDwellTracker — decides when a Think-through card counts as VIEWED.
 *
 * A card counts only when it is on screen AND the panel itself is visible (the tab
 * is not hidden, the window not minimised) continuously for `dwellMs`. Losing either
 * condition cancels the pending timer. Each card fires at most once. This keeps
 * `viewed` an honest denominator for answer / skip / not-relevant rates in the
 * evaluation plan (a card that was never actually seen must not count as skipped).
 *
 * Pure and timer-injected, so it is unit-testable without a DOM.
 */
export interface DwellTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export class ViewDwellTracker {
  private panelVisible = true;
  private readonly cardVisible = new Set<string>();
  private readonly timers = new Map<string, unknown>();
  private readonly fired = new Set<string>();

  constructor(
    private readonly dwellMs: number,
    private readonly onViewed: (id: string) => void,
    private readonly t: DwellTimers = {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    }
  ) {}

  public setPanelVisible(visible: boolean): void {
    this.panelVisible = visible;
    for (const id of this.cardVisible) this.reevaluate(id);
  }

  public setCardVisible(id: string, visible: boolean): void {
    if (visible) this.cardVisible.add(id);
    else this.cardVisible.delete(id);
    this.reevaluate(id);
  }

  /** Forget a card (resolved or removed). */
  public forget(id: string): void {
    this.cardVisible.delete(id);
    this.cancel(id);
  }

  public dispose(): void {
    for (const id of [...this.timers.keys()]) this.cancel(id);
    this.cardVisible.clear();
  }

  private reevaluate(id: string): void {
    const shouldRun = this.panelVisible && this.cardVisible.has(id) && !this.fired.has(id);
    if (shouldRun && !this.timers.has(id)) {
      this.timers.set(id, this.t.setTimeout(() => {
        this.timers.delete(id);
        if (this.panelVisible && this.cardVisible.has(id) && !this.fired.has(id)) {
          this.fired.add(id);
          this.onViewed(id);
        }
      }, this.dwellMs));
    } else if (!shouldRun) {
      this.cancel(id);
    }
  }

  private cancel(id: string): void {
    const h = this.timers.get(id);
    if (h !== undefined) {
      this.t.clearTimeout(h);
      this.timers.delete(id);
    }
  }
}
