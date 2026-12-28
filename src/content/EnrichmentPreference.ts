import { ENRICHMENT_STORAGE_KEYS, KeyValueStore } from '../shared/KeyValueStore';

/**
 * EnrichmentPreference (ADR-026)
 *
 * What & why: keeps the user's "prompt enrichment" setting in memory, because the send
 * handler needs it synchronously. It is off until storage says exactly `true`, so a
 * failed or slow read never changes a prompt. Changes made in the side panel apply to
 * open tabs without a reload.
 */
export class EnrichmentPreference {
  private enabled = false;
  private stopWatching: (() => void) | null = null;

  constructor(private readonly store: KeyValueStore) {}

  public async start(): Promise<void> {
    let changed = false;
    this.stopWatching = this.store.watch<boolean>(ENRICHMENT_STORAGE_KEYS.enabled, (value) => {
      changed = true;
      this.enabled = value === true;
    });
    try {
      const stored = await this.store.get<boolean>(ENRICHMENT_STORAGE_KEYS.enabled);
      // A change that arrived while reading is newer than what was read.
      if (!changed) this.enabled = stored === true;
    } catch (error) {
      console.warn('[EnrichmentPreference] Could not read the setting; enrichment stays off.', error);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public stop(): void {
    this.stopWatching?.();
    this.stopWatching = null;
  }
}
