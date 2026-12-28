import { EventBus } from '../../core/event-bus/EventBus';
import { ErrorReporter } from '../../core/event-bus/types';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { CognitiveEvents, PromptEvents, SessionEvents, ThinkThroughEvents } from '../../core/event-bus/registry';
import { GapType } from '../../core/types/gap.types';
import { StateLabel } from '../../core/types/state.types';
import { toSessionId, toTimestamp } from '../../core/types/session.types';
import { BackgroundServices } from '../../background/BackgroundServices';
import { InMemoryKeyValueStore } from '../../shared/KeyValueStore';
import { CognisDatabase } from '../../storage/indexeddb/CognisDatabase';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface Sample {
  readonly hoursAgo: number;
  readonly minutes: number;
  readonly taskId: string;
  readonly prompts: number;
  /** Gaps that came up. `!` marks one that was thought through. */
  readonly gaps: string;
  readonly states: readonly StateLabel[];
}

const SAMPLES: readonly Sample[] = [
  { hoursAgo: 520, minutes: 24, taskId: 'ai_copilot_writing', prompts: 7, gaps: 'audience constraint stakes assumption', states: ['stretch', 'coasting'] },
  { hoursAgo: 470, minutes: 38, taskId: 'coding', prompts: 11, gaps: 'audience! constraint mechanism', states: ['coasting', 'stretch', 'overload'] },
  { hoursAgo: 402, minutes: 16, taskId: 'ai_copilot_writing', prompts: 4, gaps: 'audience constraint! assumption', states: ['stretch'] },
  { hoursAgo: 330, minutes: 52, taskId: 'ai_copilot_research', prompts: 14, gaps: 'constraint! stakes assumption! temporal', states: ['stretch', 'overload', 'stretch'] },
  { hoursAgo: 291, minutes: 21, taskId: 'coding', prompts: 6, gaps: 'audience! assumption', states: ['coasting', 'stretch'] },
  { hoursAgo: 218, minutes: 33, taskId: 'ai_copilot_writing', prompts: 8, gaps: 'constraint assumption! second_order', states: ['stretch', 'coasting', 'stretch'] },
  { hoursAgo: 149, minutes: 12, taskId: 'ai_copilot_research', prompts: 3, gaps: 'assumption', states: ['coasting'] },
  { hoursAgo: 75, minutes: 44, taskId: 'ai_copilot_writing', prompts: 9, gaps: 'constraint! assumption! temporal!', states: ['stretch', 'overload', 'stretch'] },
  { hoursAgo: 27, minutes: 29, taskId: 'coding', prompts: 6, gaps: 'assumption! intentionality', states: ['stretch'] },
];

/**
 * Writes made-up past sessions so the Record can be judged with something in it. They go
 * through the real event pipeline, on a bus of their own so the open session is untouched.
 */
export async function addSampleSessions(db: CognisDatabase, errorReporter: ErrorReporter): Promise<void> {
  const bus = new EventBus(errorReporter);
  const services = new BackgroundServices({ eventBus: bus, db, settings: new InMemoryKeyValueStore(), errorReporter });
  const now = Date.now();

  for (const [index, sample] of SAMPLES.entries()) {
    const id = toSessionId(`sample-${index}`);
    const start = now - sample.hoursAgo * HOUR;
    const length = sample.minutes * MINUTE;
    const publish = (type: any, share: number, payload: any) => bus.publish(type, createDomainEvent(
      type, id, 'web-preview.sample', payload, { clock: () => toTimestamp(Math.round(start + share * length)) }
    ) as any);

    publish(SessionEvents.STARTED, 0, { platform: 'chatgpt', taskId: sample.taskId });
    publish(PromptEvents.TYPED, 0.02, { textLength: 40, wordCount: 8, revisionDepth: 1 });
    sample.states.forEach((state, i) => publish(CognitiveEvents.STATE_CHANGED, 0.06 + (i * 0.9) / sample.states.length, {
      previousState: sample.states[i - 1] ?? 'unknown', currentState: state, confidence: 0.75,
    }));
    sample.gaps.split(' ').forEach((mark, i, all) => {
      const at = 0.1 + (i * 0.8) / all.length;
      const gapType = mark.replace('!', '') as GapType;
      const interventionId = `sample-${index}-${i}`;
      publish(CognitiveEvents.GAP_DETECTED, at, { gapType, confidence: 0.8 });
      publish(ThinkThroughEvents.SUGGESTED, at, { interventionId, gapType, questionId: `${gapType}.1` });
      publish(ThinkThroughEvents.VIEWED, at + 0.01, { interventionId });
      if (mark.endsWith('!')) publish(ThinkThroughEvents.ANSWERED, at + 0.05, { interventionId, gapType, answerLengthBucket: 'medium' });
      else publish(ThinkThroughEvents.SKIPPED, at + 0.03, { interventionId, gapType });
    });
    for (let p = 0; p < sample.prompts; p++) {
      publish(PromptEvents.SENT, 0.05 + (p * 0.9) / sample.prompts, { promptHash: `sample-${index}-${p}`, textLength: 180, wordCount: 34, wasEnriched: false });
    }
    publish(SessionEvents.ENDED, 1, { reason: 'explicit' });
    await services.idle();
  }
}
