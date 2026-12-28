/**
 * IndexedDB Schema Migration: Version 6 — Remove Typed-Text Hashes and Blank Onboarding
 *
 * What & why (ADR-026): no store changes; this repairs data written by two old bugs.
 * 1. Every stored `prompt.typed` event held an unsalted hash of the text so far. With one
 *    row per ~100 ms, the prompt could be rebuilt a few characters at a time, which breaks
 *    the "raw text is never stored" rule. The hash is removed; the rest of the event stays.
 * 2. Ending a session before onboarding created a profile with three empty answers, which
 *    counted as "onboarded". That blank record is removed so onboarding is offered again.
 *    Gap history on the profile is kept.
 *
 * Events are otherwise append-only (ADR-005). This is a one-time privacy exception.
 *
 * Architectural constraints (identical to v1-v5): runs once inside `onupgradeneeded`, in the
 * upgrade transaction, so it is applied completely or not at all. Idempotent.
 */

import { Migration } from '../indexeddb/CognisDatabase';

export const v6Migration: Migration = {
  version: 6,
  upgrade(db: IDBDatabase, transaction: IDBTransaction): void {
    if (db.objectStoreNames.contains('events')) {
      const typedEvents = transaction.objectStore('events').index('by-type').openCursor('prompt.typed');
      typedEvents.onsuccess = () => {
        const cursor = typedEvents.result;
        if (!cursor) return;
        const payload = cursor.value.payload;
        if (payload && 'currentTextHash' in payload) {
          const { currentTextHash: _removed, ...rest } = payload;
          cursor.update({ ...cursor.value, payload: rest });
        }
        cursor.continue();
      };
    }

    if (db.objectStoreNames.contains('user_profiles')) {
      const profiles = transaction.objectStore('user_profiles').openCursor();
      profiles.onsuccess = () => {
        const cursor = profiles.result;
        if (!cursor) return;
        const { onboarding, ...rest } = cursor.value;
        if (onboarding && !onboarding.answer1 && !onboarding.answer2 && !onboarding.answer3) {
          cursor.update(rest);
        }
        cursor.continue();
      };
    }
  },
};
