/**
 * v5 migration (remove hardware-ready stores) — self-test
 *
 * What & why: the repo has no fake-indexeddb, so this drives the migrations
 * through a minimal in-memory mock of the IndexedDB upgrade surface
 * (`objectStoreNames`, `createObjectStore`/`createIndex`, `deleteObjectStore`,
 * `transaction.objectStore`). It proves that:
 *   1. v5 deletes `signal_frame` and `state_score` and touches nothing else;
 *   2. v5 is idempotent (a database without the stores is left alone);
 *   3. a fresh install and an upgrade from v4 both end with the same four stores;
 *   4. every store RetentionPolicy prunes survives the chain and has the
 *      `by-timestamp` index RetentionRepository requires.
 *
 * Run: npx tsx src/storage/migrations/v5.selftest.ts
 */

import { v5Migration } from "./v5";
import { migrations } from "./index";
import { RETENTION_STORES } from "../retention/RetentionPolicy";

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];
  ok(condition: boolean, label: string): void {
    if (condition) this.passed++;
    else {
      this.failed++;
      this.failures.push(label);
    }
  }
  eq(actual: unknown, expected: unknown, label: string): void {
    this.ok(actual === expected, `${label} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

interface MockStore {
  keyPath: string;
  indexes: Set<string>;
}

class MockDatabase {
  readonly stores = new Map<string, MockStore>();
  readonly deleted: string[] = [];

  get objectStoreNames(): { contains(name: string): boolean } {
    return { contains: (name: string) => this.stores.has(name) };
  }

  createObjectStore(name: string, options: { keyPath: string }) {
    if (this.stores.has(name)) throw new Error(`store ${name} already exists`);
    const store: MockStore = { keyPath: options.keyPath, indexes: new Set() };
    this.stores.set(name, store);
    return {
      createIndex: (indexName: string) => {
        store.indexes.add(indexName);
      },
    };
  }

  deleteObjectStore(name: string): void {
    if (!this.stores.has(name)) throw new Error(`store ${name} does not exist`);
    this.stores.delete(name);
    this.deleted.push(name);
  }

  /** Stands in for the version-change transaction (v3 reads keyPath, v6 opens cursors; no rows here). */
  readonly transaction = {
    objectStore: (name: string) => {
      const store = this.stores.get(name);
      if (!store) throw new Error(`no store ${name}`);
      const openCursor = () => ({});
      return { keyPath: store.keyPath, openCursor, index: () => ({ openCursor }) };
    },
  };

  names(): string[] {
    return [...this.stores.keys()].sort();
  }
}

function runChain(db: MockDatabase, fromVersion: number): void {
  for (const m of migrations) {
    if (m.version > fromVersion) {
      m.upgrade(db as unknown as IDBDatabase, db.transaction as unknown as IDBTransaction);
    }
  }
}

const EXPECTED_STORES = ["adaptation_preferences", "events", "read_models", "user_profiles"];

function run(): Checker {
  const c = new Checker();

  // 1. v5 alone removes exactly the two hardware stores.
  {
    const db = new MockDatabase();
    for (const name of ["events", "signal_frame", "state_score", "read_models"]) {
      db.createObjectStore(name, { keyPath: "id" });
    }
    v5Migration.upgrade(db as unknown as IDBDatabase, db.transaction as unknown as IDBTransaction);
    c.ok(!db.stores.has("signal_frame"), "v5 deletes signal_frame");
    c.ok(!db.stores.has("state_score"), "v5 deletes state_score");
    c.eq(db.names().join(","), "events,read_models", "v5 leaves other stores untouched");
  }

  // 2. Idempotent: no hardware stores → nothing deleted, no throw.
  {
    const db = new MockDatabase();
    db.createObjectStore("events", { keyPath: "id" });
    let threw = false;
    try {
      v5Migration.upgrade(db as unknown as IDBDatabase, db.transaction as unknown as IDBTransaction);
    } catch {
      threw = true;
    }
    c.ok(!threw, "v5 on a database without hardware stores does not throw");
    c.eq(db.deleted.length, 0, "v5 deletes nothing when the stores are absent");
  }

  // 3. Registry: v5 is registered; fresh install and v4 upgrade converge.
  {
    c.ok(migrations.includes(v5Migration), "v5 is registered");
    const ascending = migrations.every((m, i) => i === 0 || m.version > migrations[i - 1].version);
    c.ok(ascending, "registry versions are strictly ascending");

    const fresh = new MockDatabase();
    runChain(fresh, 0);
    c.eq(fresh.names().join(","), EXPECTED_STORES.join(","), "fresh install ends with the four live stores");

    const upgraded = new MockDatabase();
    for (const m of migrations) {
      if (m.version <= 4) m.upgrade(upgraded as unknown as IDBDatabase, upgraded.transaction as unknown as IDBTransaction);
    }
    c.ok(upgraded.stores.has("signal_frame") && upgraded.stores.has("state_score"), "a v4 database has the hardware stores");
    runChain(upgraded, 4);
    c.eq(upgraded.names().join(","), EXPECTED_STORES.join(","), "upgrade from v4 ends with the four live stores");
  }

  // 4. Every retention store survives and has the index RetentionRepository needs.
  {
    const db = new MockDatabase();
    runChain(db, 0);
    c.ok(RETENTION_STORES.length > 0, "RetentionPolicy prunes at least one store");
    for (const name of RETENTION_STORES) {
      const store = db.stores.get(name);
      c.ok(store !== undefined, `retention store '${name}' exists after all migrations`);
      c.ok(store?.indexes.has("by-timestamp") ?? false, `retention store '${name}' has a by-timestamp index`);
    }
  }

  return c;
}

const result = run();
console.log(`[v5 migration self-test] passed=${result.passed} failed=${result.failed}`);
if (result.failed > 0) {
  console.error("Failures:\n - " + result.failures.join("\n - "));
  process.exit(1);
}
