# One-off historical export of legacy ghost-text data

**Purpose:** a descriptive record of what the old in-page ghost text produced on this install, taken **before** P1 removes the "Export Telemetry" button and the measurement code.
**Status:** NOT COMPARABLE to Think-through. Do not use it as a baseline or as evidence of improvement (see `docs/evaluation/think-through-evaluation-plan.md` §1).

**What it exports:** counts only. It never reads or writes stems, interventionIds, session ids, typed-text features or any user-authored text. Per event type and gap type: counts; for dismissals, counts by reason; for measurement events, counts by dismissal reason and confidence class; first/last timestamp; the number of distinct days and sessions (as a number, not ids); and a summary of the `adaptation_preferences` store (exposure / acceptance / rejection totals and persisted state per gap type). It is read-only.

## How to run (about one minute)

1. In Chrome, open the Cognis side panel.
2. Right-click inside the panel, choose **Inspect**, and open the **Console** tab of the DevTools window that appears.
3. Paste the script below and press Enter. A file `cognis_legacy_ghosttext_summary_<date>.json` downloads.
4. Save that file to `docs/evaluation/legacy/` (or tell me where it is) and I will record it.

```js
(async () => {
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('cognis_v1');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const getAll = (db, store) => new Promise((res, rej) => {
    if (!db.objectStoreNames.contains(store)) return res([]);
    const q = db.transaction(store, 'readonly').objectStore(store).getAll();
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };

  const db = await open();
  const events = (await getAll(db, 'events')).filter(e => typeof e.type === 'string' && e.type.startsWith('ghosttext.'));
  const prefs = await getAll(db, 'adaptation_preferences');

  const out = {
    exportedAt: new Date().toISOString(),
    label: 'LEGACY in-page ghost text. Descriptive only. NOT comparable to Think-through.',
    totalEvents: events.length,
    byType: {}, byTypeAndGap: {}, dismissalReasons: {}, measurement: { byReason: {}, byConfidence: {}, byGapAndReason: {} },
    firstTimestamp: null, lastTimestamp: null, distinctDays: 0, distinctSessions: 0,
    adaptationPreferences: prefs.map(p => ({
      gapType: p.gapType, persistedState: p.persistedState, totalExposures: p.totalExposures,
      totalAcceptances: p.totalAcceptances, totalExplicitRejections: p.totalExplicitRejections,
      policyVersion: p.policyVersion
    }))
  };
  const days = new Set(), sessions = new Set();
  for (const e of events) {
    const p = e.payload || {};
    inc(out.byType, e.type);
    inc(out.byTypeAndGap, `${e.type}|${p.gapType || 'unattributed'}`);
    if (e.type === 'ghosttext.dismissed') inc(out.dismissalReasons, `${p.gapType || 'unattributed'}|${p.reason || 'unknown'}`);
    if (e.type === 'ghosttext.measurement.computed') {
      inc(out.measurement.byReason, p.dismissalReason || 'unknown');
      inc(out.measurement.byConfidence, p.confidence || 'unknown');
      inc(out.measurement.byGapAndReason, `${p.gapType || 'unattributed'}|${p.dismissalReason || 'unknown'}`);
    }
    if (typeof e.timestamp === 'number') {
      out.firstTimestamp = out.firstTimestamp === null ? e.timestamp : Math.min(out.firstTimestamp, e.timestamp);
      out.lastTimestamp = out.lastTimestamp === null ? e.timestamp : Math.max(out.lastTimestamp, e.timestamp);
      days.add(new Date(e.timestamp).toISOString().slice(0, 10));
    }
    if (e.sessionId) sessions.add(e.sessionId);
  }
  out.distinctDays = days.size;
  out.distinctSessions = sessions.size;

  console.table(out.byType);
  console.table(out.byTypeAndGap);
  const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `cognis_legacy_ghosttext_summary_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  db.close();
})();
```

## Notes

- If `totalEvents` is 0 or very small, that is itself the finding: there is no usable legacy history on this install.
- The `ghosttext.generated` and `ghosttext.displayed` events carry a static stem string. The script never reads it.
- This script is a one-off. It is not added to the product, and it does not replace the evaluation plan's control condition.
