/// <reference types="chrome" />
/**
 * Minimal async key/value store for user settings and Think-through randomisation state.
 *
 * Holds settings and queue state only (study opt-in flag, remaining assignment
 * blocks, badge preference, enrichment switch). It must never hold user-authored text. The Chrome
 * implementation uses `chrome.storage.local` (the `storage` permission is already
 * in the manifest); tests use an in-memory store.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  /** Calls `listener` whenever `key` changes, from any context. Returns an unsubscribe function. */
  watch<T>(key: string, listener: (value: T | undefined) => void): () => void;
}

export class ChromeLocalKeyValueStore implements KeyValueStore {
  public async get<T>(key: string): Promise<T | undefined> {
    const result = await chrome.storage.local.get(key);
    return result[key] as T | undefined;
  }
  public async set<T>(key: string, value: T): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  }
  public watch<T>(key: string, listener: (value: T | undefined) => void): () => void {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area === 'local' && key in changes) listener(changes[key].newValue as T | undefined);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }
}

export class InMemoryKeyValueStore implements KeyValueStore {
  private readonly map = new Map<string, unknown>();
  private readonly watchers = new Map<string, Set<(value: any) => void>>();
  public async get<T>(key: string): Promise<T | undefined> {
    return this.map.has(key) ? (JSON.parse(JSON.stringify(this.map.get(key))) as T) : undefined;
  }
  public async set<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
    this.watchers.get(key)?.forEach((listener) => listener(JSON.parse(JSON.stringify(value))));
  }
  public watch<T>(key: string, listener: (value: T | undefined) => void): () => void {
    const listeners = this.watchers.get(key) ?? new Set();
    this.watchers.set(key, listeners.add(listener));
    return () => { listeners.delete(listener); };
  }
}

/** Storage keys, defined once so the panel and the background agree. */
export const THINKTHROUGH_STORAGE_KEYS = Object.freeze({
  study: 'cognis.thinkthrough.study',
  blocks: 'cognis.thinkthrough.blocks',
  lastAssignedSession: 'cognis.thinkthrough.lastAssignedSession',
  badgeEnabled: 'cognis.thinkthrough.badgeEnabled',
});

/** Side panel preferences. */
export const PANEL_STORAGE_KEYS = Object.freeze({
  /** boolean: the introduction was finished or skipped. */
  introDone: 'cognis.panel.introDone',
  /** 'system' | 'light' | 'dark' */
  appearance: 'cognis.panel.appearance',
});

export const ENRICHMENT_STORAGE_KEYS = Object.freeze({
  /** `true` only when the user switched prompt enrichment on. Absent means off (ADR-026). */
  enabled: 'cognis.enrichment.enabled',
});

export interface StudyEnrollment {
  readonly optedIn: boolean;
  readonly changedAt: number;
}
