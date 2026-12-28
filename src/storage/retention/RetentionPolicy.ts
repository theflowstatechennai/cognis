import { EventBusContract, ErrorReporter } from '../../core/event-bus/types';
import { StorageEvents } from '../../core/event-bus/registry';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../core/types/session.types';
import { ReadModelRepository } from '../repositories/ReadModelRepository';
import { RetentionRepository } from '../repositories/RetentionRepository';
import { SessionReadModel } from '../projections/builders/SessionProjectionBuilder';

/**
 * Stores subject to time-based retention. Each must exist after the full migration
 * chain and carry a `by-timestamp` index. Checked by `src/storage/migrations/v5.selftest.ts`.
 */
export const RETENTION_STORES: readonly string[] = ['events'];

export const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

/**
 * Deletes raw events older than 90 days (ADR-028).
 *
 * What the user sees comes from the read models, which are kept: they are the summary of a
 * session. So an event may go only once its session has one. Events of a session without a
 * read model stay, because they would be the only trace of it.
 */
export class RetentionPolicy {
  private isExecuting = false;

  constructor(
    private readonly retentionRepo: RetentionRepository,
    private readonly readModels: ReadModelRepository,
    private readonly eventBus: EventBusContract,
    private readonly errorReporter: ErrorReporter,
    private readonly now: () => number = Date.now
  ) {}

  public async execute(): Promise<void> {
    if (this.isExecuting) return;
    this.isExecuting = true;
    const startedAt = this.now();
    const cutoff = startedAt - RETENTION_DAYS * DAY_MS;
    const stores = [...RETENTION_STORES];
    const storeCounts: Record<string, number> = Object.fromEntries(stores.map((s) => [s, 0]));
    let totalDeleted = 0;

    try {
      const sessions = await this.readModels.getAllByPrefix<SessionReadModel>('session-v1_');
      const summarised = new Set(sessions.filter((s) => s.status === 'ended').map((s) => s.sessionId));

      // Small batches, so writes from an open session are never held up for long.
      for (;;) {
        const batch = await this.retentionRepo.deleteOlderThan(stores, cutoff, BATCH_SIZE, (id) => summarised.has(id));
        for (const store of stores) storeCounts[store] += batch.storeCounts[store] ?? 0;
        totalDeleted += batch.totalDeleted;
        if (batch.totalDeleted < BATCH_SIZE) break;
      }

      if (totalDeleted > 0) {
        this.eventBus.publish(StorageEvents.RETENTION_COMPLETED, createDomainEvent(
          StorageEvents.RETENTION_COMPLETED, toSessionId('SYSTEM'), 'storage-retention',
          { cutoffTimestamp: cutoff, totalDeleted, storeCounts, durationMs: this.now() - startedAt }
        ));
      }
    } catch (error) {
      this.errorReporter.report(error, { source: 'RetentionPolicy', eventType: 'retention.failed' });
    } finally {
      this.isExecuting = false;
    }
  }
}
