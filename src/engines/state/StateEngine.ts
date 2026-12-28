import { EventBusContract, Clock, EventIdFactory, createDomainEvent } from '../../core/event-bus';
import { PromptEvents, SessionEvents, CognitiveEvents } from '../../core/event-bus/registry';
import { DomainEvent, StateChangedPayload, PromptTypedPayload, PauseDetectedPayload, SessionStartedPayload } from '../../core/event-bus/contracts';
import { DEFAULT_SAMPLING, StateRulesLoader } from '../../core/config/state-rules-loader';
import { InteractionTracker } from './InteractionTracker';
import { StateEvaluator } from './StateEvaluator';
import { TransitionPolicy } from './TransitionPolicy';
import { toSessionId, toTimestamp } from '../../core/types/session.types';

export interface StateEngineOptions {
  readonly clock?: Clock;
  readonly idFactory?: EventIdFactory;
}

export class StateEngine {
  private readonly tracker: InteractionTracker;
  private readonly evaluator: StateEvaluator;
  private readonly policy: TransitionPolicy;
  private readonly clock: Clock;
  private readonly idFactory?: EventIdFactory;
  private readonly measurementIntervalMs: number;
  private lastMeasuredAt = 0;
  private activeSessionId: string | null = null;
  private unsubscribeHandlers: Array<() => void> = [];

  constructor(
    private readonly eventBus: EventBusContract,
    options: StateEngineOptions = {}
  ) {
    const rules = StateRulesLoader.load();
    const sampling = rules.sampling ?? DEFAULT_SAMPLING;
    this.measurementIntervalMs = sampling.measurementIntervalMs;
    this.tracker = new InteractionTracker(rules.baseline?.emaAlpha ?? 0.3, sampling);
    this.evaluator = new StateEvaluator(rules);
    this.policy = new TransitionPolicy(rules);
    this.clock = options.clock ?? (() => toTimestamp(Date.now()));
    this.idFactory = options.idFactory;
  }

  public start(): void {
    if (this.unsubscribeHandlers.length > 0) return;

    this.unsubscribeHandlers.push(
      this.eventBus.subscribe(SessionEvents.STARTED, this.handleSessionStarted.bind(this)),
      this.eventBus.subscribe(SessionEvents.ENDED, this.handleSessionEnded.bind(this)),
      this.eventBus.subscribe(PromptEvents.TYPED, this.handleTyped.bind(this)),
      this.eventBus.subscribe(CognitiveEvents.PAUSE_DETECTED, this.handlePause.bind(this))
    );
  }

  public stop(): void {
    for (const unsubscribe of this.unsubscribeHandlers) {
      unsubscribe();
    }
    this.unsubscribeHandlers = [];
  }

  private handleSessionStarted(event: DomainEvent<SessionStartedPayload>): void {
    this.begin(event.sessionId);
  }

  private handleSessionEnded(event: DomainEvent<unknown>): void {
    if (event.sessionId === this.activeSessionId) this.activeSessionId = null;
  }

  /** Nothing is known about a session until its own typing shows it, so it starts 'unknown'. */
  private begin(sessionId: string, wordsAlreadyThere = 0): void {
    this.activeSessionId = sessionId;
    this.lastMeasuredAt = 0;
    this.tracker.reset(this.clock(), wordsAlreadyThere);
    this.policy.reset('unknown');
  }

  private handleTyped(event: DomainEvent<PromptTypedPayload>): void {
    // A page that joins a session already under way never sees its `session.started`.
    if (event.sessionId !== this.activeSessionId) this.begin(event.sessionId, event.payload.wordCount);
    const now = this.clock();
    const { wordCount, textLength, revisionDepth } = event.payload;
    this.tracker.trackTyping(wordCount, textLength, revisionDepth, now);

    if (now - this.lastMeasuredAt < this.measurementIntervalMs) return;
    this.lastMeasuredAt = now;
    this.evaluateAndPublish(now);
  }

  private handlePause(event: DomainEvent<PauseDetectedPayload>): void {
    if (event.sessionId !== this.activeSessionId) return;
    const now = this.clock();
    this.tracker.trackPause(event.payload.durationMs || 1000, now);
    this.evaluateAndPublish(now);
  }

  private evaluateAndPublish(now: number): void {
    if (!this.activeSessionId) return;

    const previousState = this.policy.getCurrentState();
    const snapshot = this.tracker.generateSnapshot(now);
    const evaluation = this.evaluator.evaluate(snapshot);
    const approvedState = this.policy.approveTransition(evaluation.state, now);

    if (approvedState) {
      const payload: StateChangedPayload = {
        previousState,
        currentState: approvedState,
        confidence: evaluation.confidence
      };

      const event = createDomainEvent(
        CognitiveEvents.STATE_CHANGED,
        toSessionId(this.activeSessionId),
        'StateEngine',
        payload,
        { clock: () => toTimestamp(now), idFactory: this.idFactory }
      );

      this.eventBus.publish(CognitiveEvents.STATE_CHANGED, event);
    }
  }
}
