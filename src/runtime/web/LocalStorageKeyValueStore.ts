import { KeyValueStore } from '../../shared/KeyValueStore';

type Listener = (value: any) => void;

/** `chrome.storage.local` for a plain page. */
export class LocalStorageKeyValueStore implements KeyValueStore {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(private readonly storage: Storage = window.localStorage) {}

  public async get<T>(key: string): Promise<T | undefined> {
    const stored = this.storage.getItem(key);
    return stored === null ? undefined : (JSON.parse(stored) as T);
  }

  public async set<T>(key: string, value: T): Promise<void> {
    this.storage.setItem(key, JSON.stringify(value));
    this.listeners.get(key)?.forEach((listener) => listener(value));
  }

  public watch<T>(key: string, listener: (value: T | undefined) => void): () => void {
    const listeners = this.listeners.get(key) ?? new Set<Listener>();
    this.listeners.set(key, listeners.add(listener));
    return () => { listeners.delete(listener); };
  }
}
