/**
 * ConditionAssigner selftest (ADR-025, evaluation plan §4).
 *   npx tsx src/background/thinkthrough/ConditionAssigner.selftest.ts
 */
import { EventBus } from '../../core/event-bus/EventBus';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../core/types/session.types';
import { getAllActivationProfiles } from '../../core/config/activation-profile-loader';
import { ConditionAssigner, ASSIGNMENT_MECHANISM } from './ConditionAssigner';
import { InMemoryKeyValueStore, THINKTHROUGH_STORAGE_KEYS } from '../../shared/KeyValueStore';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function rig(seed: number, store = new InMemoryKeyValueStore()) {
  const bus = new EventBus({ report: () => {} });
  const out: any[] = [];
  bus.subscribe('thinkthrough.condition_assigned', (e) => out.push(e));
  const assigner = new ConditionAssigner(bus, store, { random: mulberry32(seed) });
  assigner.start();
  const startSession = async (id: string, taskId?: string) => {
    bus.publish('session.started', createDomainEvent('session.started', toSessionId(id), 'test', { platform: 'test', ...(taskId ? { taskId } : {}) }));
    await assigner.idle();
  };
  return { bus, out, assigner, store, startSession };
}

async function main(): Promise<void> {
  const c = new Checker();
  const profiles = getAllActivationProfiles();
  const taskA = profiles[0];
  const taskB = profiles.find((p) => p.category !== taskA.category) ?? profiles[1];
  const enrol = (store: InMemoryKeyValueStore) => store.set(THINKTHROUGH_STORAGE_KEYS.study, { optedIn: true, changedAt: 1 });

  // Not enrolled -> always none
  {
    const r = await rig(1);
    for (let i = 0; i < 4; i++) await r.startSession(`n${i}`, taskA.task_id);
    c.eq(r.out.length, 4, 'one assignment per session');
    c.eq(r.out.every((e) => e.payload.assigned === 'none'), true, 'not enrolled: every session is none (never randomised)');
    c.eq(r.out[0].payload.mechanism, 'not-enrolled/v1', 'not enrolled: the mechanism says so');
    c.eq(Object.keys(r.out[0].payload).sort().join(','), 'assigned,mechanism,stratum', 'assignment payload carries no extra fields');
  }

  // Enrolled -> balanced permuted blocks within a stratum
  {
    const r = await rig(7); await enrol(r.store);
    for (let i = 0; i < 20; i++) await r.startSession(`s${i}`, taskA.task_id);
    const arms = r.out.map((e) => e.payload.assigned);
    let balanced = true;
    for (let i = 0; i < arms.length; i += 2) if (new Set([arms[i], arms[i + 1]]).size !== 2) balanced = false;
    c.eq(balanced, true, 'every block of 2 contains exactly one on and one off');
    c.eq(arms.filter((a) => a === 'on').length, 10, 'on and off are equal over complete blocks');
    c.eq(r.out[0].payload.mechanism, ASSIGNMENT_MECHANISM, 'mechanism and version are recorded');
    c.eq(r.out[0].payload.stratum, taskA.category, 'stratum is the task category');
  }

  // Strata are independent
  {
    const r = await rig(11); await enrol(r.store);
    for (let i = 0; i < 8; i++) await r.startSession(`m${i}`, i % 2 === 0 ? taskA.task_id : taskB.task_id);
    const byStratum: Record<string, string[]> = {};
    for (const e of r.out) (byStratum[e.payload.stratum] ??= []).push(e.payload.assigned);
    const ok = Object.values(byStratum).every((arr) => arr.every((_, i) => i % 2 === 1 || new Set([arr[i], arr[i + 1]]).size === 2));
    c.eq(ok, true, 'blocks are balanced separately in each stratum');
    c.eq(Object.keys(byStratum).length, 2, 'two strata observed');
  }

  // Persistence across a service-worker restart
  {
    const store = new InMemoryKeyValueStore();
    const r1 = await rig(3, store); await enrol(store);
    await r1.startSession('p0', taskA.task_id);
    const first = r1.out[0].payload.assigned;
    const r2 = await rig(999, store); // a "restarted" worker with a different RNG state
    await r2.startSession('p1', taskA.task_id);
    c.eq(r2.out[0].payload.assigned, first === 'on' ? 'off' : 'on', 'a restart completes the open block with the complementary arm');
  }

  // Redelivery does not re-draw
  {
    const r = await rig(5); await enrol(r.store);
    await r.startSession('dup', taskA.task_id);
    await r.startSession('dup', taskA.task_id);
    c.eq(r.out.length, 1, 'a redelivered session.started yields a single assignment');
  }

  // First-block order is itself random
  {
    const firsts = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const r = await rig(seed); await enrol(r.store);
      await r.startSession('f', taskA.task_id);
      firsts.add(r.out[0].payload.assigned);
    }
    c.eq(firsts.size, 2, 'across seeds the first arm of a block varies (on and off both occur)');
  }

  // Unknown / missing task
  {
    const r = await rig(2); await enrol(r.store);
    await r.startSession('u1');
    await r.startSession('u2', 'no-such-task');
    c.eq(r.out[0].payload.stratum, 'unspecified', 'a session without a task gets the unspecified stratum');
    c.eq(r.out[1].payload.stratum, 'unspecified', 'an unknown task id gets the unspecified stratum');
  }

  // Assignments never depend on user behaviour: overrides after assignment do not trigger a new draw
  {
    const r = await rig(4); await enrol(r.store);
    await r.startSession('o1', taskA.task_id);
    r.bus.publish('thinkthrough.condition_overridden', createDomainEvent('thinkthrough.condition_overridden', toSessionId('o1'), 'test', { to: 'enabled' }));
    await r.assigner.idle();
    c.eq(r.out.length, 1, 'an override does not cause a new assignment');
  }

  if (c.failed > 0) {
    console.error(`[ConditionAssigner.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ConditionAssigner.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
