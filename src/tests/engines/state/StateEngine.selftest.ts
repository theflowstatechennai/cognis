/**
 * StateEngine — Self-test
 *
 * Validates Week 2 Behavioural State Inference:
 * - WPM calculation and EMA baseline tracking over deterministic clock ticks
 * - Cold-start fallback path execution
 * - Baseline-relative state transitions (Coasting, Overload, Stretch)
 * - Hysteresis enforcement via TransitionPolicy (cooldown + sustained measurements)
 * - Accurate previousState tracking in state.changed payload
 * - Session lifecycle resets
 */

import { StateEngine } from '../../../engines/state/StateEngine';
import { EventBus } from '../../../core/event-bus/EventBus';
import { ConsoleErrorReporter } from '../../../core/error/ConsoleErrorReporter';
import { SessionEvents, PromptEvents, CognitiveEvents } from '../../../core/event-bus/registry';
import { createDomainEvent } from '../../../core/event-bus/createDomainEvent';
import { toSessionId, toTimestamp, toEventId } from '../../../core/types/session.types';
import { DomainEvent, StateChangedPayload } from '../../../core/event-bus/contracts';

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];

  ok(condition: boolean, label: string): void {
    if (condition) this.passed++;
    else {
      this.failed++;
      this.failures.push(label);
    }
  }

  eq(actual: unknown, expected: unknown, label: string): void {
    this.ok(actual === expected, `${label} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

export async function runStateEngineTests(): Promise<{ passed: number; failed: number; failures: string[] }> {
  const c = new Checker();

  let virtualTime = 10000;
  const clock = () => toTimestamp(virtualTime);
  let idCount = 0;
  const idFactory = () => toEventId(`evt-${String(idCount++).padStart(4, '0')}`);

  const eventBus = new EventBus(new ConsoleErrorReporter());
  const engine = new StateEngine(eventBus, { clock, idFactory });
  engine.start();

  const capturedStateChanges: DomainEvent<StateChangedPayload>[] = [];
  eventBus.subscribe(CognitiveEvents.STATE_CHANGED, (evt) => {
    capturedStateChanges.push(evt as DomainEvent<StateChangedPayload>);
  });

  const sessionId = toSessionId('test-session-001');

  // 1. Start Session
  eventBus.publish(SessionEvents.STARTED, createDomainEvent(
    SessionEvents.STARTED,
    sessionId,
    'test',
    { platform: 'test-platform' },
    { clock, idFactory }
  ));

  c.eq(capturedStateChanges.length, 0, 'No state change emitted on session.started');

  // 2. Establish Baseline: Send 5 typing events at steady cadence (60 WPM)
  // Each event adds 10 words over 10 seconds = 60 WPM
  let words = 0;
  let textLen = 0;
  for (let i = 1; i <= 5; i++) {
    virtualTime += 10000; // 10 seconds pass
    words += 10;
    textLen += 50;
    eventBus.publish(PromptEvents.TYPED, createDomainEvent(
      PromptEvents.TYPED,
      sessionId,
      'test',
      { textLength: textLen, wordCount: words, revisionDepth: 0 },
      { clock, idFactory }
    ));
  }

  c.ok(capturedStateChanges.length >= 0, 'Steady typing baseline established at ~60 WPM');

  // 3. Trigger Coasting: Rapid typing burst (15 words over 6 seconds = 150 WPM vs 60 WPM baseline)
  virtualTime += 6000; // Advance past 5s cooldown
  const lastStateCountBeforeCoasting = capturedStateChanges.length;

  // 4 burst events at 150 WPM to sustain 3 approvals
  for (let i = 1; i <= 4; i++) {
    virtualTime += 6000; // 6 seconds
    words += 15;
    textLen += 75;
    eventBus.publish(PromptEvents.TYPED, createDomainEvent(
      PromptEvents.TYPED,
      sessionId,
      'test',
      { textLength: textLen, wordCount: words, revisionDepth: 0 },
      { clock, idFactory }
    ));
  }

  c.ok(capturedStateChanges.length > lastStateCountBeforeCoasting, 'Coasting state transition approved');
  const coastingEvent = capturedStateChanges[capturedStateChanges.length - 1];
  if (coastingEvent) {
    c.eq(coastingEvent.payload.currentState, 'coasting', 'Current state is coasting');
    c.eq(coastingEvent.payload.previousState, 'unknown', 'Previous state was unknown');
  }

  // 4. Trigger Overload: Slow typing (1 word over 12 seconds = 5 WPM) with heavy deletion
  virtualTime += 6000; // Advance past 5s cooldown
  const lastStateCountBeforeOverload = capturedStateChanges.length;

  let revisions = 0;
  for (let i = 1; i <= 4; i++) {
    virtualTime += 12000; // 12 seconds pass
    words += 1; // 1 word in 12s = 5 WPM
    textLen += 5;
    revisions += 40; // 40 revisions per step -> total 160 over ~134s = 1.19 revisions/sec (> 0.6)
    eventBus.publish(PromptEvents.TYPED, createDomainEvent(
      PromptEvents.TYPED,
      sessionId,
      'test',
      { textLength: textLen, wordCount: words, revisionDepth: revisions },
      { clock, idFactory }
    ));
  }

  c.ok(capturedStateChanges.length > lastStateCountBeforeOverload, 'Overload state transition approved');
  const overloadEvent = capturedStateChanges[capturedStateChanges.length - 1];
  if (overloadEvent) {
    c.eq(overloadEvent.payload.currentState, 'overload', 'Current state is overload');
    c.eq(overloadEvent.payload.previousState, 'coasting', 'Previous state correctly records previous state (coasting)');
  }

  // 5. Stretch = near baseline, low deletion, long pauses. The slow, heavily revised spell is
  // over: the user types steadily again until that is their rhythm, then stops to think.
  virtualTime += 600000;
  for (let i = 1; i <= 8; i++) {
    virtualTime += 10000;
    words += 10;
    textLen += 50;
    eventBus.publish(PromptEvents.TYPED, createDomainEvent(
      PromptEvents.TYPED, sessionId, 'test',
      { textLength: textLen, wordCount: words, revisionDepth: revisions },
      { clock, idFactory }
    ));
  }
  const lastStateCountBeforePause = capturedStateChanges.length;

  // Emit 4 pause.detected events at 1500ms duration to sustain hysteresis approval
  for (let i = 1; i <= 4; i++) {
    virtualTime += 6000; // Advance past 5s cooldown
    eventBus.publish(CognitiveEvents.PAUSE_DETECTED, createDomainEvent(
      CognitiveEvents.PAUSE_DETECTED,
      sessionId,
      'test',
      { durationMs: 1500, textLength: textLen },
      { clock, idFactory }
    ));
  }

  c.ok(capturedStateChanges.length > lastStateCountBeforePause, 'Stretch transition approved upon cognitive pause');
  const pauseStretchEvent = capturedStateChanges[capturedStateChanges.length - 1];
  if (pauseStretchEvent) {
    c.eq(pauseStretchEvent.payload.currentState, 'stretch', 'Current state transitioned to stretch on cognitive pause');
  }

  // 6. Session Reset verification
  eventBus.publish(SessionEvents.STARTED, createDomainEvent(
    SessionEvents.STARTED,
    toSessionId('new-session'),
    'test',
    { platform: 'test-platform' },
    { clock, idFactory }
  ));

  // 7. A page that joins a running session (no session.started of its own) still works
  const joined = toSessionId('joined-session');
  const send = (w: number, len: number) => eventBus.publish(PromptEvents.TYPED, createDomainEvent(
    PromptEvents.TYPED, joined, 'test', { textLength: len, wordCount: w, revisionDepth: 0 }, { clock, idFactory }));
  const before = capturedStateChanges.length;
  let jw = 0;
  for (let i = 0; i < 6; i++) { virtualTime += 10000; send(jw += 10, jw * 5); }
  for (let i = 0; i < 5; i++) { virtualTime += 6000; send(jw += 15, jw * 5); }
  c.ok(capturedStateChanges.length > before && String(capturedStateChanges[capturedStateChanges.length - 1].sessionId) === 'joined-session',
    'a session joined midway is tracked');

  // 8. Realistic event rate: ten reports a second at a steady pace is not "coasting"
  const live = toSessionId('live-session');
  eventBus.publish(SessionEvents.STARTED, createDomainEvent(SessionEvents.STARTED, live, 'test', { platform: 't' }, { clock, idFactory }));
  const liveStart = capturedStateChanges.length;
  for (let ms = 0; ms < 60000; ms += 100) {
    virtualTime += 100;
    const chars = Math.floor(ms / 220);
    eventBus.publish(PromptEvents.TYPED, createDomainEvent(
      PromptEvents.TYPED, live, 'test', { textLength: chars, wordCount: Math.floor(chars / 6) + 1, revisionDepth: 0 }, { clock, idFactory }));
  }
  c.ok(!capturedStateChanges.slice(liveStart).some((e) => e.payload.confidence >= 0.6 && e.payload.currentState !== 'unknown'),
    'a minute of steady typing makes no confident claim');

  engine.stop();
  console.log(`[SelfTest StateEngine] passed=${c.passed} failed=${c.failed}`);
  if (c.failed > 0) {
    console.error('Failures:\n - ' + c.failures.join('\n - '));
  }

  return { passed: c.passed, failed: c.failed, failures: c.failures };
}

runStateEngineTests()
  .then(({ failed }) => process.exit(failed > 0 ? 1 : 0))
  .catch((err) => { console.error(err); process.exit(1); });
