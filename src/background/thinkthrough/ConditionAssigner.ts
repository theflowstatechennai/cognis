import { EventBusContract, createDomainEvent, Clock, EventIdFactory } from '../../core/event-bus';
import { getActivationProfile } from '../../core/config/activation-profile-loader';
import { toTaskId } from '../../core/types/activation-profile.types';
import { KeyValueStore, THINKTHROUGH_STORAGE_KEYS, StudyEnrollment } from '../../shared/KeyValueStore';

/**
 * ConditionAssigner (ADR-025, evaluation plan §4)
 *
 * Decides, once per session and in the background (the authority), whether
 * Think-through is `on`, `off` or `none` for evaluation purposes, and publishes it
 * as `thinkthrough.condition_assigned`.
 *
 * - Enrolment is opt-in. A user who has not joined the study always gets `none`:
 *   Think-through is simply on and the session is excluded from causal comparison.
 * - Enrolled users get permuted blocks of 2 within a stratum (task category), so
 *   on/off sessions stay balanced per user and stratum; the order inside each block
 *   is random, which includes the first block. Remaining queue state is persisted so
 *   a service-worker restart cannot reset or repeat the sequence.
 * - Nothing in user behaviour can influence the draw, and an assignment is never
 *   revised: a user override is recorded separately by the panel.
 */

export const ASSIGNMENT_MECHANISM = 'permuted-blocks-2/v1';
const NOT_ENROLLED_MECHANISM = 'not-enrolled/v1';
type Arm = 'on' | 'off';

export interface ConditionAssignerOptions {
  /** Uniform [0,1) source. Defaults to crypto.getRandomValues. Tests inject a seeded one. */
  readonly random?: () => number;
  readonly clock?: Clock;
  readonly idFactory?: EventIdFactory;
}

function cryptoRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 0x100000000;
}

export class ConditionAssigner {
  private readonly random: () => number;
  private readonly clock?: Clock;
  private readonly idFactory?: EventIdFactory;
  private unsubscribe: (() => void) | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly eventBus: EventBusContract,
    private readonly store: KeyValueStore,
    options: ConditionAssignerOptions = {}
  ) {
    this.random = options.random ?? cryptoRandom;
    this.clock = options.clock;
    this.idFactory = options.idFactory;
  }

  public start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.eventBus.subscribe('session.started', (event) => {
      // Serialise assignments so concurrent session.started events cannot race on the block queue.
      this.queue = this.queue
        .then(() => this.assign(event.sessionId, event.payload.taskId))
        .catch((err) => console.error('[ConditionAssigner] assignment failed:', err));
    });
  }

  public stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Resolves when all pending assignments have been published. For tests. */
  public idle(): Promise<void> {
    return this.queue;
  }

  private async assign(sessionId: any, taskId: string | undefined): Promise<void> {
    const last = await this.store.get<string>(THINKTHROUGH_STORAGE_KEYS.lastAssignedSession);
    if (last === String(sessionId)) {
      return; // redelivered session.started: the assignment already exists
    }

    const stratum = this.stratumFor(taskId);
    const enrollment = await this.store.get<StudyEnrollment>(THINKTHROUGH_STORAGE_KEYS.study);
    let assigned: 'on' | 'off' | 'none' = 'none';
    let mechanism = NOT_ENROLLED_MECHANISM;

    if (enrollment?.optedIn) {
      assigned = await this.drawFromBlock(stratum);
      mechanism = ASSIGNMENT_MECHANISM;
    }

    await this.store.set(THINKTHROUGH_STORAGE_KEYS.lastAssignedSession, String(sessionId));
    this.eventBus.publish(
      'thinkthrough.condition_assigned',
      createDomainEvent(
        'thinkthrough.condition_assigned',
        sessionId,
        'think-through-condition-assigner',
        { assigned, mechanism, stratum },
        { clock: this.clock, idFactory: this.idFactory }
      )
    );
  }

  private stratumFor(taskId: string | undefined): string {
    if (!taskId) return 'unspecified';
    try {
      return getActivationProfile(toTaskId(taskId))?.category ?? 'unspecified';
    } catch {
      return 'unspecified';
    }
  }

  private async drawFromBlock(stratum: string): Promise<Arm> {
    const blocks = (await this.store.get<Record<string, Arm[]>>(THINKTHROUGH_STORAGE_KEYS.blocks)) ?? {};
    let remaining = blocks[stratum] ?? [];
    if (remaining.length === 0) {
      remaining = this.shuffle<Arm>(['on', 'off']);
    }
    const arm = remaining[0];
    blocks[stratum] = remaining.slice(1);
    await this.store.set(THINKTHROUGH_STORAGE_KEYS.blocks, blocks);
    return arm;
  }

  /** Fisher-Yates. */
  private shuffle<T>(items: T[]): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
