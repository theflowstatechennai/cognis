/**
 * BadgeController selftest (ADR-025, findings F5).
 *   npx tsx src/background/thinkthrough/BadgeController.selftest.ts
 */
import { EventBus } from '../../core/event-bus/EventBus';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../core/types/session.types';
import { BadgeController, BadgeSurface, PanelPresence } from './BadgeController';
import { InMemoryKeyValueStore, THINKTHROUGH_STORAGE_KEYS } from '../../shared/KeyValueStore';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
  }
}

class FakeSurface implements BadgeSurface {
  text = ''; color = ''; writes: string[] = [];
  setText(t: string) { this.text = t; this.writes.push(t); }
  setColor(c: string) { this.color = c; }
}
class FakePresence implements PanelPresence {
  open = false; private ls: Array<() => void> = [];
  isOpen() { return this.open; }
  onChange(l: () => void) { this.ls.push(l); }
  set(open: boolean) { this.open = open; this.ls.forEach((l) => l()); }
}

async function main(): Promise<void> {
  const c = new Checker();
  const sid = toSessionId('badge-1');

  const make = (models: Record<string, any> = {}) => {
    const bus = new EventBus({ report: () => {} });
    const surface = new FakeSurface();
    const presence = new FakePresence();
    const settings = new InMemoryKeyValueStore();
    const ctl = new BadgeController({ eventBus: bus, surface, presence, settings, loadModel: async (id) => models[id] ?? null });
    ctl.start();
    const pub = async (type: any, payload: any, session = sid) => {
      bus.publish(type, createDomainEvent(type, session, 't', payload));
      await ctl.idle();
    };
    return { bus, surface, presence, settings, ctl, pub };
  };
  const sug = (id: string, gap = 'audience') => ({ interventionId: id, gapType: gap, questionId: `${gap}.1` });

  // count shown, neutral colour, no text by default
  {
    const t = make();
    c.eq(t.surface.color, '#6B7280', 'the badge colour is neutral grey');
    await t.pub('session.started', { platform: 'x' });
    c.eq(t.surface.text, '', 'no badge with nothing pending');
    await t.pub('thinkthrough.suggested', sug('a'));
    c.eq(t.surface.text, '1', 'badge shows the pending count');
    await t.pub('thinkthrough.suggested', sug('b', 'stakes'));
    c.eq(t.surface.text, '2', 'badge increments');
    await t.pub('thinkthrough.answered', { interventionId: 'a', gapType: 'audience', answerLengthBucket: 'short' });
    c.eq(t.surface.text, '1', 'badge decrements when a question is answered');
    await t.pub('thinkthrough.skipped', { interventionId: 'b', gapType: 'stakes' });
    c.eq(t.surface.text, '', 'badge clears when nothing is pending');
  }

  // cleared while a panel is open, returns when it closes
  {
    const t = make();
    await t.pub('thinkthrough.suggested', sug('a'));
    t.presence.set(true); await t.ctl.idle();
    c.eq(t.surface.text, '', 'badge is cleared while the panel is open');
    await t.pub('thinkthrough.suggested', sug('b', 'stakes'));
    c.eq(t.surface.text, '', 'badge stays cleared while the panel is open');
    t.presence.set(false); await t.ctl.idle();
    c.eq(t.surface.text, '2', 'badge returns with the pending count once the panel closes');
  }

  // the setting switches it off
  {
    const t = make();
    await t.settings.set(THINKTHROUGH_STORAGE_KEYS.badgeEnabled, false);
    await t.pub('thinkthrough.suggested', sug('a'));
    c.eq(t.surface.text, '', 'badge setting off: never shows');
  }

  // capped
  {
    const t = make();
    for (let i = 0; i < 12; i++) await t.pub('thinkthrough.suggested', sug(`q${i}`));
    c.eq(t.surface.text, '9+', 'badge text is capped at 9+');
  }

  // withheld never produces a badge; session end clears
  {
    const t = make();
    await t.pub('thinkthrough.withheld', { gapType: 'audience', questionId: 'audience.1', reason: 'assigned_off' });
    c.eq(t.surface.text, '', 'a withheld opportunity never shows a badge');
    await t.pub('thinkthrough.suggested', sug('a'));
    await t.pub('session.ended', { reason: 'user' });
    c.eq(t.surface.text, '', 'session end clears the badge');
  }

  // hydration after a service-worker restart
  {
    const models = {
      [String(sid)]: { items: {
        p1: { interventionId: 'p1', status: 'pending' }, p2: { interventionId: 'p2', status: 'pending' }, r1: { interventionId: 'r1', status: 'answered' },
      } },
    };
    const t = make(models);
    await t.pub('thinkthrough.suggested', sug('p3', 'temporal'));
    c.eq(t.surface.text, '3', 'a restarted worker hydrates pending items from the read model, then applies the new event');
  }

  // writes only on change (no flicker)
  {
    const t = make();
    await t.pub('thinkthrough.suggested', sug('a'));
    await t.pub('thinkthrough.viewed', { interventionId: 'a' });
    await t.pub('thinkthrough.condition_overridden', { to: 'enabled' });
    c.eq(t.surface.writes.filter((w) => w === '1').length, 1, 'the badge text is only written when it changes');
  }

  if (c.failed > 0) {
    console.error(`[BadgeController.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[BadgeController.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
