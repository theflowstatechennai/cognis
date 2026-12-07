/**
 * ViewDwellTracker selftest. Run: npx tsx src/sidepanel/features/think-through/ViewDwellTracker.selftest.ts
 */
import { ViewDwellTracker, DwellTimers } from './ViewDwellTracker';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(a: unknown, b: unknown, label: string): void {
    if (a === b) this.passed++; else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
  }
}

class FakeTimers implements DwellTimers {
  now = 0; private next = 1; private pending = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number) { const id = this.next++; this.pending.set(id, { at: this.now + ms, fn }); return id; }
  clearTimeout(h: unknown) { this.pending.delete(h as number); }
  advance(ms: number) {
    this.now += ms;
    for (const [id, t] of [...this.pending]) if (t.at <= this.now) { this.pending.delete(id); t.fn(); }
  }
  get count() { return this.pending.size; }
}

function rig(dwell = 1000) {
  const timers = new FakeTimers();
  const viewed: string[] = [];
  const tracker = new ViewDwellTracker(dwell, (id) => viewed.push(id), timers);
  return { timers, viewed, tracker };
}

const c = new Checker();

{ const r = rig(); r.tracker.setCardVisible('a', true); r.timers.advance(999);
  c.eq(r.viewed.length, 0, 'not viewed before the dwell has elapsed'); r.timers.advance(1);
  c.eq(r.viewed.join(), 'a', 'viewed once the card has been on screen for the dwell'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.timers.advance(500); r.tracker.setCardVisible('a', false); r.timers.advance(2000);
  c.eq(r.viewed.length, 0, 'scrolling away before the dwell cancels the view'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.timers.advance(500); r.tracker.setPanelVisible(false); r.timers.advance(2000);
  c.eq(r.viewed.length, 0, 'a hidden panel never counts as a view'); r.tracker.setPanelVisible(true); r.timers.advance(999);
  c.eq(r.viewed.length, 0, 'the dwell restarts from zero when the panel becomes visible again'); r.timers.advance(1);
  c.eq(r.viewed.join(), 'a', 'viewed after a full uninterrupted dwell'); }

{ const r = rig(); r.tracker.setPanelVisible(false); r.tracker.setCardVisible('a', true); r.timers.advance(5000);
  c.eq(r.viewed.length, 0, 'a card that appears while the panel is hidden is not viewed'); c.eq(r.timers.count, 0, 'no timer runs while the panel is hidden'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.timers.advance(1000); r.tracker.setCardVisible('a', false); r.tracker.setCardVisible('a', true); r.timers.advance(5000);
  c.eq(r.viewed.length, 1, 'a card fires at most once'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.tracker.setCardVisible('b', true); r.timers.advance(1000);
  c.eq(r.viewed.sort().join(), 'a,b', 'cards are tracked independently'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.tracker.forget('a'); r.timers.advance(5000);
  c.eq(r.viewed.length, 0, 'a forgotten (resolved) card never fires'); }

{ const r = rig(); r.tracker.setCardVisible('a', true); r.tracker.dispose(); r.timers.advance(5000);
  c.eq(r.viewed.length, 0, 'dispose cancels pending timers'); }

if (c.failed > 0) {
  console.error(`[ViewDwellTracker.selftest] FAILED: ${c.failed} failures`);
  for (const f of c.failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`[ViewDwellTracker.selftest] PASSED: ${c.passed} checks`);
process.exit(0);
