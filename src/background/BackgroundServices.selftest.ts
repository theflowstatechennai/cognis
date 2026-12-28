/**
 * The whole background against a real (in-memory) IndexedDB.
 *   npx tsx src/background/BackgroundServices.selftest.ts
 */
import 'fake-indexeddb/auto';
import { EventBus } from '../core/event-bus/EventBus';
import { createDomainEvent } from '../core/event-bus/createDomainEvent';
import { toSessionId, toTimestamp } from '../core/types/session.types';
import { InMemoryKeyValueStore } from '../shared/KeyValueStore';
import { CognisDatabase } from '../storage/indexeddb/CognisDatabase';
import { migrations } from '../storage/migrations';
import { Checker } from '../tests/helpers/Checker';
import { BackgroundServices, STALE_SESSION_MS } from './BackgroundServices';

async function main(): Promise<void> {
  const c = new Checker('BackgroundServices');
  console.log = () => {};
  const print = console.info;
  let now = 1_800_000_000_000;
  const errorReporter = { report: (...e: unknown[]) => c.ok(false, `no error is reported (${e.map(String).join(' ')})`) } as any;
  const eventBus = new EventBus(errorReporter);
  const db = new CognisDatabase(migrations, 'test');
  await db.open();
  const services = new BackgroundServices({ eventBus, db, settings: new InMemoryKeyValueStore(), errorReporter, now: () => now });
  const ended: Array<{ id: string; reason: string; at: number }> = [];
  eventBus.subscribe('session.ended', (e) => ended.push({ id: String(e.sessionId), reason: e.payload.reason, at: Number(e.timestamp) }));
  const publish = (type: any, session: string, payload: any) =>
    eventBus.publish(type, createDomainEvent(type, toSessionId(session), 'test', payload, { clock: () => toTimestamp(now) }) as any);
  const minutes = (n: number) => { now += n * 60_000; };

  c.equal((await services.query({ type: 'QUERY_ACTIVE_SESSION' })).session, null, 'no session at first');
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions, [], 'an empty record');

  publish('session.started', 'a', { platform: 'chatgpt', taskId: 'coding' });
  publish('prompt.typed', 'a', { textLength: 10, wordCount: 2, revisionDepth: 0 });
  minutes(5);
  publish('gap.detected', 'a', { gapType: 'audience', confidence: 0.8 });
  publish('gap.detected', 'a', { gapType: 'stakes', confidence: 0.8 });
  for (const [id, gapType] of [['1', 'audience'], ['2', 'stakes']]) {
    publish('thinkthrough.suggested', 'a', { interventionId: id, gapType, questionId: `${gapType}.1` });
  }
  publish('thinkthrough.answered', 'a', { interventionId: '1', gapType: 'audience', answerLengthBucket: 'short' });
  publish('thinkthrough.skipped', 'a', { interventionId: '2', gapType: 'stakes' });
  publish('prompt.sent', 'a', { promptHash: 'h', textLength: 10, wordCount: 2, wasEnriched: false });
  minutes(5);
  c.equal((await services.query({ type: 'QUERY_ACTIVE_SESSION' })).session?.sessionId, 'a', 'a running session is the active one');
  publish('session.ended', 'a', { reason: 'explicit' });

  const [record] = (await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions;
  c.equal(
    [record.taskId, record.durationMs, record.promptCount, record.questionsAsked, record.questionsAnswered],
    ['coding', 600_000, 1, 2, 1], 'the record counts what happened, asked without delay'
  );
  c.equal([record.gaps.audience?.answered, record.gaps.stakes?.answered], [1, 0], 'answered and skipped questions are told apart');

  publish('session.started', 'silent', { platform: 'chatgpt' });
  publish('session.ended', 'silent', { reason: 'navigation' });
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions.length, 1, 'a page that was only opened is not a session worth listing');

  publish('session.started', 'b', { platform: 'chatgpt', taskId: 'coding' });
  minutes(2);
  publish('prompt.typed', 'b', { textLength: 10, wordCount: 2, revisionDepth: 0 });
  const lastActivity = now;
  now += STALE_SESSION_MS - 1000;
  c.equal((await services.query({ type: 'QUERY_ACTIVE_SESSION' })).session?.sessionId, 'b', 'a quiet session stays open for a while');
  now += 2000;
  c.equal((await services.query({ type: 'QUERY_ACTIVE_SESSION' })).session, null, 'a forgotten session is over');
  c.equal(ended.slice(-1), [{ id: 'b', reason: 'timeout', at: lastActivity }], 'and it ended when it was last used, not now');

  // Retention (ADR-028)
  const stored = async () => ((await services.query({ type: 'DATA_EXPORT' })) as { data: any }).data.stores.events as Array<{ type: string; sessionId: string }>;
  const before = (await stored()).length;
  for (let i = 0; i < 100; i++) { now += 100; publish('prompt.typed', 'c', { textLength: i, wordCount: 1, revisionDepth: 0 }); }
  publish('response.chunk', 'c', { chunkIndex: 0, chunkText: 'x', chunkLength: 1 });
  await services.idle();
  c.equal((await stored()).length - before, 1, 'ten seconds of typing and a streaming answer add one row, not a hundred');
  await services.applyRetention();
  c.ok((await stored()).some((e) => e.sessionId === 'a'), 'nothing younger than 90 days is deleted');
  const recordBefore = (await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions;
  now += 91 * 24 * 60 * 60_000;
  await services.applyRetention();
  const left = await stored();
  c.ok(!left.some((e) => e.sessionId === 'a'), 'older raw events are deleted');
  c.ok(left.some((e) => e.sessionId === 'c'), 'except where the session was never summarised');
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions, recordBefore, 'and the record the user sees is unchanged');

  publish('identity.onboarding.completed', 'onboarding', { answer1: 'Engineer', answer2: '', answer3: '' });
  await new Promise((r) => setTimeout(r, 50));
  c.equal((await services.query({ type: 'QUERY_IDENTITY_PROFILE' })).onboarding?.answer1, 'Engineer', 'answers about the user are kept');

  publish('session.started', 'open', { platform: 'chatgpt' });
  const { data } = await services.query({ type: 'DATA_EXPORT' }) as { data: any };
  c.ok(data.stores.events.length > 0 && JSON.stringify(data.stores.user_profiles).includes('Engineer'), 'the export holds everything');
  await services.query({ type: 'DATA_CLEAR' });
  c.equal(ended.slice(-1)[0].id, 'open', 'erasing ends the open session, so its page starts afresh');
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions, [], 'nothing is left in the record');
  c.ok(!(await services.query({ type: 'QUERY_IDENTITY_PROFILE' })).hasOnboarded, 'nor about the user');

  console.log = print;
  c.finish();
}

main().catch((error) => { console.error(error); process.exit(1); });
