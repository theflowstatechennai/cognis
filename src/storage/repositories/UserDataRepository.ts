import { CognisDatabase } from '../indexeddb/CognisDatabase';

/**
 * Everything Cognis has stored about the user, as one thing they can take or erase.
 * It reads the store list from the open database, so a store added by a later migration
 * can never be forgotten by "Delete everything".
 */
export class UserDataRepository {
  constructor(private readonly db: CognisDatabase) {}

  public async exportAll(): Promise<Record<string, unknown[]>> {
    const names = await this.storeNames();
    return this.db.transaction(names, 'readonly', async (tx) => {
      const rows = await Promise.all(names.map((name) => new Promise<unknown[]>((resolve, reject) => {
        const request = tx.objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })));
      return Object.fromEntries(names.map((name, i) => [name, rows[i]]));
    });
  }

  public async clearAll(): Promise<void> {
    const names = await this.storeNames();
    await this.db.transaction(names, 'readwrite', (tx) => {
      names.forEach((name) => tx.objectStore(name).clear());
    });
  }

  private async storeNames(): Promise<string[]> {
    return Array.from((await this.db.open()).objectStoreNames);
  }
}
