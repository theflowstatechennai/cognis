/**
 * ThinkThroughSessionProjectionBuilder selftest (ADR-025).
 *   npx tsx src/tests/storage/ThinkThroughSessionProjectionBuilder.selftest.ts
 */
import { ThinkThroughSessionProjectionBuilder } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import { ThinkThroughQueryHandler } from '../../background/handlers/ThinkThroughQueryHandler';
import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId, toTimestamp, toEventId } from '../../core/types/session.types';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
  }
}
class MockRepo {
  store = new Map<string, any>();
  async get<T>(id: string): Promise<T | undefined> { return this.store.get(id); }
  async put(m: any): Promise<void> { this.store.set(m.projectionId, JSON.parse(JSON.stringify(m))); }
}

async function main(): Promise<void> {
  const c = new Checker();
  const mock = new MockRepo();
  const repo = mock as unknown as ReadModelRepository;
  const b = new ThinkThroughSessionProjectionBuilder(repo);
  const sid = toSessionId('ttp-1');
  let t = 1000; let n = 0;
  const ev = (type: any, payload: any, session = sid) =>
    createDomainEvent(type, session, 't', payload, { clock: () => toTimestamp(t++), idFactory: () => toEventId(`e${n++}`) });
  const get = async () => (await repo.get<any>(`thinkthrough-session-v1_${sid}`))!;

  c.eq(b.consumedEvents.length, 10, 'consumes all 10 thinkthrough events');

  await b.handleEvent(ev('thinkthrough.condition_assigned', { assigned: 'on', mechanism: 'm/v1', stratum: 'coding' }));
  await b.handleEvent(ev('thinkthrough.condition_assigned', { assigned: 'off', mechanism: 'm/v1', stratum: 'writing' }));
  let m = await get();
  c.eq(m.assigned, 'on', 'the first assignment wins; later ones never rewrite it');
  c.eq(m.stratum, 'coding', 'stratum is write-once with the assignment');

  await b.handleEvent(ev('thinkthrough.suggested', { interventionId: 'i1', gapType: 'audience', questionId: 'audience.1' }));
  await b.handleEvent(ev('thinkthrough.suggested', { interventionId: 'i2', gapType: 'stakes', questionId: 'stakes.1' }));
  await b.handleEvent(ev('thinkthrough.suggested', { interventionId: 'i3', gapType: 'constraint', questionId: 'constraint.1' }));
  await b.handleEvent(ev('thinkthrough.viewed', { interventionId: 'i1' }));
  await b.handleEvent(ev('thinkthrough.viewed', { interventionId: 'i1' }));
  await b.handleEvent(ev('thinkthrough.answered', { interventionId: 'i1', gapType: 'audience', answerLengthBucket: 'medium' }));
  await b.handleEvent(ev('thinkthrough.skipped', { interventionId: 'i2', gapType: 'stakes' }));
  await b.handleEvent(ev('thinkthrough.dismissed', { interventionId: 'i3', gapType: 'constraint', reason: 'not_relevant' }));
  m = await get();
  c.eq(m.counters.suggested, 3, 'suggested counted per intervention');
  c.eq(m.counters.viewed, 1, 'a card is counted as viewed once');
  c.eq(m.items.i1.status, 'answered', 'answered item status');
  c.eq(m.items.i1.answerLengthBucket, 'medium', 'only the length bucket is stored for an answer');
  c.eq(m.items.i2.status, 'skipped', 'skipped item status');
  c.eq(m.items.i3.dismissReason, 'not_relevant', 'dismissal reason recorded');
  c.eq(m.counters.answered + m.counters.skipped + m.counters.dismissedNotRelevant, 3, 'each item resolved exactly once');

  // a resolved item cannot be resolved again
  await b.handleEvent(ev('thinkthrough.skipped', { interventionId: 'i1', gapType: 'audience' }));
  await b.handleEvent(ev('thinkthrough.dismissed', { interventionId: 'i1', gapType: 'audience', reason: 'expired' }));
  m = await get();
  c.eq(m.items.i1.status, 'answered', 'a resolved item is not overwritten by a later resolution');
  c.eq(m.counters.skipped, 1, 'a late skip is not counted');

  // added to prompt / rated
  await b.handleEvent(ev('thinkthrough.added_to_prompt', { interventionId: 'i1', gapType: 'audience', method: 'clipboard', outcome: 'ok' }));
  await b.handleEvent(ev('thinkthrough.added_to_prompt', { interventionId: 'i1', gapType: 'audience', method: 'insert', outcome: 'failed' }));
  await b.handleEvent(ev('thinkthrough.rated', { interventionId: 'i1', helpful: true }));
  await b.handleEvent(ev('thinkthrough.rated', { interventionId: 'i1', helpful: false }));
  m = await get();
  c.eq(m.counters.addedClipboardOk, 1, 'clipboard success counted');
  c.eq(m.counters.addedFailed, 1, 'failed insertion counted separately');
  c.eq(m.counters.ratedHelpful, 1, 'first rating counted');
  c.eq(m.counters.ratedNotHelpful, 0, 'a second rating on the same item is ignored');

  // withheld + override keep assignment intact
  await b.handleEvent(ev('thinkthrough.withheld', { gapType: 'temporal', questionId: 'temporal.1', reason: 'assigned_off' }));
  await b.handleEvent(ev('thinkthrough.withheld', { gapType: 'temporal', questionId: 'temporal.1', reason: 'user_disabled' }));
  await b.handleEvent(ev('thinkthrough.condition_overridden', { to: 'disabled' }));
  m = await get();
  c.eq(m.counters.withheldAssignedOff, 1, 'withheld (assigned_off) counted');
  c.eq(m.counters.withheldUserDisabled, 1, 'withheld (user_disabled) counted');
  c.eq(m.override, 'disabled', 'override recorded');
  c.eq(m.assigned, 'on', 'an override never rewrites the assignment');

  // idempotent redelivery / replay
  const dup = ev('thinkthrough.suggested', { interventionId: 'i9', gapType: 'mechanism', questionId: 'mechanism.1' });
  await b.handleEvent(dup); await b.handleEvent(dup);
  const dupOv = ev('thinkthrough.condition_overridden', { to: 'enabled' });
  await b.handleEvent(dupOv); await b.handleEvent(dupOv);
  m = await get();
  c.eq(m.counters.suggested, 4, 'redelivering the same event does not double-count suggested');
  c.eq(m.overrideCount, 2, 'redelivering the same override does not double-count');

  // sessions are isolated
  await b.handleEvent(ev('thinkthrough.suggested', { interventionId: 'x1', gapType: 'audience', questionId: 'audience.1' }, toSessionId('ttp-2')));
  c.eq(Object.keys((await repo.get<any>('thinkthrough-session-v1_ttp-2')).items).length, 1, 'a second session has its own model');

  // the stored model never contains free text
  const json = JSON.stringify(mock.store.get(`thinkthrough-session-v1_${sid}`));
  c.eq(/"(text|answer|answerText|stem|question)"\s*:/.test(json), false, 'the read model has no text-bearing field');

  // query handler returns the model or null
  const q = new ThinkThroughQueryHandler(repo);
  c.eq((await q.handle('ttp-1')).model?.sessionId, 'ttp-1', 'query handler returns the session model');
  c.eq((await q.handle('nope')).model, null, 'query handler returns null for an unknown session');

  if (c.failed > 0) {
    console.error(`[ThinkThroughSessionProjectionBuilder.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ThinkThroughSessionProjectionBuilder.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
