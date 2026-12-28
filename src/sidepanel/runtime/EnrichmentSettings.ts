import { ENRICHMENT_STORAGE_KEYS, KeyValueStore } from '../../shared/KeyValueStore';

/**
 * The user's prompt-enrichment switch (ADR-026). Off until they turn it on.
 * Open ChatGPT and Claude tabs pick up a change through the same storage key.
 */
export interface EnrichmentSettings {
  getEnabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
}

export class KeyValueEnrichmentSettings implements EnrichmentSettings {
  constructor(private readonly store: KeyValueStore) {}

  public async getEnabled(): Promise<boolean> {
    return (await this.store.get<boolean>(ENRICHMENT_STORAGE_KEYS.enabled)) === true;
  }
  public async setEnabled(enabled: boolean): Promise<void> {
    await this.store.set<boolean>(ENRICHMENT_STORAGE_KEYS.enabled, enabled);
  }
}
