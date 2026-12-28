import { EventBusContract, createDomainEvent } from '../../../core/event-bus';
import { InsightEvents } from '../../../core/event-bus/registry';
import { InsightGeneratedPayload } from '../../../core/event-bus/contracts';
import { toSessionId } from '../../../core/types/session.types';
import { InsightStrategy } from '../interfaces';
import { InsightValidator } from '../InsightValidator';
import { ReasoningContextBuilder } from './ReasoningContextBuilder';

const MAX_REMEMBERED = 500;

export class ReasoningPipeline {
  private readonly validator = new InsightValidator();
  /** What was last said, per session and insight. The pipeline runs after every answer. */
  private readonly said = new Map<string, string>();

  constructor(
    private readonly eventBus: EventBusContract,
    private readonly contextBuilder: ReasoningContextBuilder,
    private readonly strategies: InsightStrategy[]
  ) {}

  /**
   * Executes the cognitive reasoning pipeline.
   * @param sessionId The session that triggered the evaluation.
   */
  public async execute(sessionId: string): Promise<void> {
    // 1. Context Builder asynchronously constructs fully materialized read models
    const context = await this.contextBuilder.build(sessionId);

    // 2. Execute Strategies synchronously and deterministically
    for (const strategy of this.strategies) {
      const candidates = strategy.execute(context);

      for (const candidate of candidates) {
        // 3. Insight Validator
        if (this.validator.isValid(candidate) && this.isNews(sessionId, candidate)) {
          // 4. Publisher
          this.publishInsight(sessionId, candidate);
        }
      }
    }
  }

  private isNews(sessionId: string, candidate: import('../../../core/types/insight.types').InsightCandidate): boolean {
    const key = `${sessionId}|${candidate.id}`;
    const text = `${candidate.title}|${candidate.summary}`;
    if (this.said.get(key) === text) return false;
    this.said.set(key, text);
    if (this.said.size > MAX_REMEMBERED) this.said.delete(this.said.keys().next().value!);
    return true;
  }

  private publishInsight(sessionId: string, candidate: import('../../../core/types/insight.types').InsightCandidate): void {
    const payload: InsightGeneratedPayload = {
      insightId: candidate.id,
      domain: candidate.domain,
      title: candidate.title,
      summary: candidate.summary,
      confidence: candidate.confidence,
      evidenceCount: candidate.evidenceCount
    };

    const event = createDomainEvent(
      InsightEvents.GENERATED,
      toSessionId(sessionId),
      'InsightEngine',
      payload
    );

    this.eventBus.publish(InsightEvents.GENERATED, event);
  }
}
