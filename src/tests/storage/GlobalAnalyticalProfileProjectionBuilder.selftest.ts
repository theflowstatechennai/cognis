/**
 * GlobalAnalyticalProfileProjectionBuilder selftest — pins LEGACY behaviour.
 *
 * What & why: the Think-through migration (ADR-025) redefines "resolution" from
 * `ghosttext.accepted` to "answered". Before that rewiring, this test locks in
 * the current fold so stored history and V1GapResolutionEvaluator keep working:
 * detection and resolution trackers, the 30-day bounded window, and the fact
 * that the projection is global (not session-scoped). Standalone:
 *   npx tsx src/tests/storage/GlobalAnalyticalProfileProjectionBuilder.selftest.ts
 */
import { GlobalAnalyticalProfileProjectionBuilder } from '../../storage/projections/builders/GlobalAnalyticalProfileProjectionBuilder';
import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { CognitiveEvents, GhostTextEvents, ResponseEvents } from '../../core/event-bus/registry';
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

const DAY = 24 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const c = new Checker();
  const repo = new MockReadModelRepository() as unknown as ReadModelRepository;
  const builder = new GlobalAnalyticalProfileProjectionBuilder(repo);
  const ID = 'global-analytical-profile-v1';

  let n = 0;
  const at = (ts: number) => ({ clock: () => toTimestamp(ts), idFactory: () => toEventId(`evt-${n++}`) });
  const sA = toSessionId('ga-sA');
  const sB = toSessionId('ga-sB');
  const base = 100 * DAY;

  c.eq(builder.projectionId, ID, 'projectionId');
  c.eq(
    [...builder.consumedEvents].sort().join(','),
    ['gap.detected', 'ghosttext.accepted', 'response.analysis.completed', 'thinkthrough.answered'].sort().join(','),
    'consumedEvents are gap.detected, response.analysis.completed, legacy ghosttext.accepted and thinkthrough.answered',
  );

  const gap = (gapType: string, ts: number, s = sA) =>
    createDomainEvent(CognitiveEvents.GAP_DETECTED, s, 't', { gapType, confidence: 0.7 } as any, at(ts));
  const accepted = (gapType: string, ts: number, s = sA) =>
    createDomainEvent(GhostTextEvents.ACCEPTED, s, 't', { interventionId: 'i', gapType, stem: 'x' } as any, at(ts));
  const analysis = (ts: number, s = sA) =>
    createDomainEvent(ResponseEvents.ANALYSIS_COMPLETED, s, 't', { promptHash: 'h' } as any, at(ts));

  await builder.handleEvent(gap('audience', base));
  await builder.handleEvent(gap('audience', base + 1000, sB)); // different session, same global model
  await builder.handleEvent(accepted('audience', base + 2000));
  await builder.handleEvent(analysis(base + 3000));
  let m = await repo.get<any>(ID);
  c.eq(m.gaps.audience.detection.recentTimestamps.length, 2, 'detections accumulate across sessions (global scope)');
  c.eq(m.gaps.audience.resolution.recentTimestamps.length, 1, 'ghosttext.accepted feeds the resolution tracker');
  c.eq(m.responseAnalysis.recentTimestamps.length, 1, 'response.analysis.completed feeds responseAnalysis');
  c.eq(m.gaps.audience.detection.historicalEarliest, base, 'historicalEarliest is the first detection');
  c.eq(m.gaps.audience.detection.historicalCount, 0, 'nothing pruned inside the window');

  // A Think-through answer feeds the same resolution tracker (ADR-025); the legacy accept still does too.
  await builder.handleEvent(createDomainEvent('thinkthrough.answered', sA, 't', { interventionId: 'i', gapType: 'audience', answerLengthBucket: 'short' } as any, at(base + 2500)));
  m = await repo.get<any>(ID);
  c.eq(m.gaps.audience.resolution.recentTimestamps.length, 2, 'a thinkthrough.answered event is also counted as a resolution');
  await builder.handleEvent(createDomainEvent('thinkthrough.skipped', sA, 't', { interventionId: 'i', gapType: 'audience' } as any, at(base + 2600)));
  m = await repo.get<any>(ID);
  c.eq(m.gaps.audience.resolution.recentTimestamps.length, 2, 'a skipped or unconsumed Think-through event does not count');

  // Events lacking gapType are ignored for gap trackers.
  await builder.handleEvent(createDomainEvent(CognitiveEvents.GAP_DETECTED, sA, 't', { confidence: 0.5 } as any, at(base + 4000)));
  m = await repo.get<any>(ID);
  c.eq(Object.keys(m.gaps).join(','), 'audience', 'gap.detected without gapType creates no bucket');

  // 30-day window: old timestamps move to historicalCount, recent ones stay.
  await builder.handleEvent(gap('audience', base + 40 * DAY));
  m = await repo.get<any>(ID);
  c.eq(m.gaps.audience.detection.historicalCount, 2, 'detections older than 30 days are counted historically');
  c.eq(m.gaps.audience.detection.recentTimestamps.length, 1, 'only the in-window detection stays in recentTimestamps');
  c.eq(m.gaps.audience.resolution.historicalCount, 2, 'old resolutions (legacy accept + Think-through answer) are also pruned into historicalCount');

  // Out-of-order arrival is sorted before pruning (monotonic recentTimestamps).
  await builder.handleEvent(gap('stakes', base + 41 * DAY));
  await builder.handleEvent(gap('stakes', base + 40 * DAY + 500));
  m = await repo.get<any>(ID);
  const ts: number[] = m.gaps.stakes.detection.recentTimestamps;
  c.eq(ts[0] <= ts[1], true, 'out-of-order timestamps are sorted');

  if (c.failed > 0) {
    console.error(`[GlobalAnalyticalProfileProjectionBuilder.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[GlobalAnalyticalProfileProjectionBuilder.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
