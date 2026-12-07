/// <reference types="chrome" />
/**
 * Minimal async key/value store for Think-through settings and randomisation state.
 *
 * Holds settings and queue state only (study opt-in flag, remaining assignment
 * blocks, badge preference). It must never hold user-authored text. The Chrome
 * implementation uses `chrome.storage.local` (the `storage` permission is already
 * in the manifest); tests use an in-memory store.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
}

export class ChromeLocalKeyValueStore implements KeyValueStore {
  public async get<T>(key: string): Promise<T | undefined> {
    const result = await chrome.storage.local.get(key);
    return result[key] as T | undefined;
  }
  public async set<T>(key: string, value: T): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  }
}

export class InMemoryKeyValueStore implements KeyValueStore {
  private readonly map = new Map<string, unknown>();
  public async get<T>(key: string): Promise<T | undefined> {
    return this.map.has(key) ? (JSON.parse(JSON.stringify(this.map.get(key))) as T) : undefined;
  }
  public async set<T>(key: string, value: T): Promise<void> {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
}

/** Storage keys, defined once so the panel and the background agree. */
export const THINKTHROUGH_STORAGE_KEYS = Object.freeze({
  study: 'cognis.thinkthrough.study',
  blocks: 'cognis.thinkthrough.blocks',
  lastAssignedSession: 'cognis.thinkthrough.lastAssignedSession',
  badgeEnabled: 'cognis.thinkthrough.badgeEnabled',
});

export interface StudyEnrollment {
  readonly optedIn: boolean;
  readonly changedAt: number;
}
