/**
 * v6 migration selftest (ADR-026): removes typed-text hashes and blank onboarding,
 * and nothing else. Uses a minimal in-memory cursor (the repo has no fake-indexeddb).
 *
 *   npx tsx src/storage/migrations/v6.selftest.ts
 */
import { migrations } from './index';
import { v6Migration } from './v6';

type Row = Record<string, any>;
let failed = 0, passed = 0;
function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else { failed++; console.error(`FAIL ${label}\n  expected ${e}\n  got      ${a}`); }
}

/** Serves rows one at a time and applies `update`, like an IndexedDB cursor. */
function cursorOver(rows: Row[], matches: (r: Row) => boolean) {
  const request: { result: any; onsuccess: (() => void) | null } = { result: null, onsuccess: null };
  const indexes = rows.map((_, i) => i).filter((i) => matches(rows[i]));
  let at = 0;
  const step = () => queueMicrotask(() => {
    const i = indexes[at++];
    request.result = i === undefined ? null : {
      value: structuredClone(rows[i]),
      update: (next: Row) => { rows[i] = structuredClone(next); },
      continue: step,
    };
    request.onsuccess?.();
  });
  step();
  return request;
}

async function upgrade(stores: Record<string, Row[]>): Promise<void> {
  const db = { objectStoreNames: { contains: (n: string) => n in stores } };
  const tx = {
    objectStore: (n: string) => ({
      openCursor: () => cursorOver(stores[n], () => true),
      index: () => ({ openCursor: (type: string) => cursorOver(stores[n], (r) => r.type === type) }),
    }),
  };
  v6Migration.upgrade(db as unknown as IDBDatabase, tx as unknown as IDBTransaction);
  await new Promise((r) => setTimeout(r, 5));
}

async function run(): Promise<void> {
  eq(migrations[migrations.length - 1]?.version, 6, 'v6 is the latest registered migration');

  const typed = (id: string, payload: Row) => ({ id, type: 'prompt.typed', sessionId: 's', timestamp: 1, payload });
  const sent = { id: 'c', type: 'prompt.sent', sessionId: 's', timestamp: 2, payload: { promptHash: 'keep' } };
  const stores = {
    events: [
      typed('a', { textLength: 1, wordCount: 1, currentTextHash: '111', revisionDepth: 0 }),
      typed('b', { textLength: 2, wordCount: 1, currentTextHash: '222', revisionDepth: 1 }),
      sent,
    ],
    user_profiles: [
      { profileId: 'blank', onboarding: { answer1: '', answer2: '', answer3: '' }, gapHistory: { audience: 1 } },
      { profileId: 'real', onboarding: { answer1: 'Dev', answer2: '', answer3: '' } },
    ],
  };
  const expected = {
    events: [
      typed('a', { textLength: 1, wordCount: 1, revisionDepth: 0 }),
      typed('b', { textLength: 2, wordCount: 1, revisionDepth: 1 }),
      sent,
    ],
    user_profiles: [
      { profileId: 'blank', gapHistory: { audience: 1 } },
      { profileId: 'real', onboarding: { answer1: 'Dev', answer2: '', answer3: '' } },
    ],
  };
  await upgrade(stores);
  eq(stores, expected, 'only the hashes and the blank onboarding are removed');
  await upgrade(stores);
  eq(stores, expected, 'running it again changes nothing');
  await upgrade({});
  eq(true, true, 'missing stores are tolerated');
}

run().then(() => {
  console.log(`[v6 migration self-test] passed=${passed} failed=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => { console.error(err); process.exit(1); });
