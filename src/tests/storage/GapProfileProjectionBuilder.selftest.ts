/**
 * GapProfileProjectionBuilder selftest — pins LEGACY behaviour.
 *
 * What & why: before the Think-through migration (ADR-025) rewires this builder,
 * this test locks in how it folds `gap.detected` and the legacy `ghosttext.*`
 * events, because old sessions must keep replaying identically. Standalone:
 *   npx tsx src/tests/storage/GapProfileProjectionBuilder.selftest.ts
 */
import { GapProfileProjectionBuilder } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { CognitiveEvents, GhostTextEvents } from '../../core/event-bus/registry';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId, toTimestamp, toEventId } from '../../core/types/session.types';

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${expected}, got ${actual})`); }
  }
}

class MockReadModelRepository {
  private store = new Map<string, any>();
  async get<T>(id: string): Promise<T | undefined> { return this.store.get(id) as T | undefined; }
  async put(model: any): Promise<void> { this.store.set(model.projectionId, JSON.parse(JSON.stringify(model))); }
}

async function main(): Promise<void> {
  const c = new Checker();
  const repo = new MockReadModelRepository() as unknown as ReadModelRepository;
  const builder = new GapProfileProjectionBuilder(repo);

  let t = 1000;
  let n = 0;
  const options = { clock: () => toTimestamp(t++), idFactory: () => toEventId(`evt-${n++}`) };
  const s1 = toSessionId('gp-s1');
  const s2 = toSessionId('gp-s2');
  const id = (s: string) => `gap-profile-v1_${s}`;

  c.eq(builder.projectionId, 'gap-profile-v1', 'projectionId');
  c.eq(
    [...builder.consumedEvents].sort().join(','),
    ['gap.detected', 'ghosttext.accepted', 'ghosttext.dismissed', 'ghosttext.displayed',
      'thinkthrough.suggested', 'thinkthrough.answered', 'thinkthrough.skipped', 'thinkthrough.dismissed'].sort().join(','),
    'consumedEvents are gap.detected + the legacy ghosttext events (kept for replay) + the Think-through events',
  );

  const gap = (gapType: string, s = s1) =>
    createDomainEvent(CognitiveEvents.GAP_DETECTED, s, 'test', { gapType, confidence: 0.8 } as any, options);
  const displayed = (gapType: string) =>
    createDomainEvent(GhostTextEvents.DISPLAYED, s1, 'test', { interventionId: 'i', gapType, stem: 'x', displayLatencyMs: 5 } as any, options);
  const accepted = (gapType: string) =>
    createDomainEvent(GhostTextEvents.ACCEPTED, s1, 'test', { interventionId: 'i', gapType, stem: 'x' } as any, options);
  const dismissed = (reason: string, gapType?: string) =>
    createDomainEvent(GhostTextEvents.DISMISSED, s1, 'test', { interventionId: 'i', stem: 'x', reason, ...(gapType ? { gapType } : {}) } as any, options);

  await builder.handleEvent(gap('audience'));
  await builder.handleEvent(gap('audience'));
  await builder.handleEvent(displayed('audience'));
  await builder.handleEvent(accepted('audience'));
  let m = await repo.get<any>(id('gp-s1'));
  c.eq(m.gaps.audience.detectedCount, 2, 'detectedCount increments per gap.detected');
  c.eq(m.gaps.audience.displayedCount, 1, 'displayedCount increments per ghosttext.displayed');
  c.eq(m.gaps.audience.acceptedCount, 1, 'acceptedCount increments per ghosttext.accepted');
  c.eq(m.gaps.audience.dismissedCount, 0, 'dismissedCount starts at 0');
  c.eq(m.gaps.audience.lastDetectedAt > 0, true, 'lastDetectedAt is set');

  // Dismissal reasons: only continued_typing and caret_moved count as rejections.
  await builder.handleEvent(dismissed('continued_typing', 'constraint'));
  await builder.handleEvent(dismissed('caret_moved', 'constraint'));
  await builder.handleEvent(dismissed('explicit', 'constraint'));
  await builder.handleEvent(dismissed('timeout', 'constraint'));
  m = await repo.get<any>(id('gp-s1'));
  c.eq(m.gaps.constraint.dismissedCount, 4, 'every attributed dismissal counts as dismissed');
  c.eq(m.gaps.constraint.rejectionCount, 2, 'only continued_typing and caret_moved count as rejections');

  // Legacy events without gapType are skipped, not bucketed.
  const before = JSON.stringify((await repo.get<any>(id('gp-s1'))).gaps);
  await builder.handleEvent(dismissed('explicit'));
  const after = JSON.stringify((await repo.get<any>(id('gp-s1'))).gaps);
  c.eq(after, before, 'dismissal without gapType leaves gap buckets untouched');

  // Think-through counters are kept SEPARATE from the legacy counters (ADR-025).
  const tt = (type: any, payload: any) => createDomainEvent(type, s1, 'test', payload, options);
  await builder.handleEvent(tt('thinkthrough.suggested', { interventionId: 'a', gapType: 'audience', questionId: 'audience.1' }));
  await builder.handleEvent(tt('thinkthrough.answered', { interventionId: 'a', gapType: 'audience', answerLengthBucket: 'short' }));
  await builder.handleEvent(tt('thinkthrough.suggested', { interventionId: 'b', gapType: 'audience', questionId: 'audience.2' }));
  await builder.handleEvent(tt('thinkthrough.skipped', { interventionId: 'b', gapType: 'audience' }));
  await builder.handleEvent(tt('thinkthrough.dismissed', { interventionId: 'c', gapType: 'audience', reason: 'expired' }));
  m = await repo.get<any>(id('gp-s1'));
  c.eq(m.gaps.audience.thinkThrough.suggestedCount, 2, 'Think-through suggested counted');
  c.eq(m.gaps.audience.thinkThrough.answeredCount, 1, 'Think-through answered counted');
  c.eq(m.gaps.audience.thinkThrough.skippedCount, 1, 'Think-through skipped counted');
  c.eq(m.gaps.audience.thinkThrough.dismissedCount, 1, 'Think-through dismissed counted');
  c.eq(m.gaps.audience.acceptedCount, 1, 'legacy acceptedCount is unchanged by Think-through events');
  c.eq(m.gaps.audience.displayedCount, 1, 'legacy displayedCount is unchanged by Think-through events');
  c.eq(m.gaps.constraint.thinkThrough, undefined, 'a legacy-only gap has no Think-through block');

  // Per-session isolation.
  await builder.handleEvent(gap('stakes', s2));
  const m2 = await repo.get<any>(id('gp-s2'));
  c.eq(m2.gaps.stakes.detectedCount, 1, 'second session has its own model');
  c.eq(m2.gaps.audience, undefined, 'second session does not inherit first session gaps');

  // Replay determinism: the same event sequence into a fresh repo yields the same model.
  const seq = [gap('assumption'), displayed('assumption'), dismissed('caret_moved', 'assumption')];
  const repoB = new MockReadModelRepository() as unknown as ReadModelRepository;
  const builderB = new GapProfileProjectionBuilder(repoB);
  for (const ev of seq) await builderB.handleEvent(ev);
  const repoC = new MockReadModelRepository() as unknown as ReadModelRepository;
  const builderC = new GapProfileProjectionBuilder(repoC);
  for (const ev of seq) await builderC.handleEvent(ev);
  c.eq(
    JSON.stringify(await repoB.get<any>(id('gp-s1'))),
    JSON.stringify(await repoC.get<any>(id('gp-s1'))),
    'replaying identical events is deterministic',
  );

  if (c.failed > 0) {
    console.error(`[GapProfileProjectionBuilder.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[GapProfileProjectionBuilder.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
