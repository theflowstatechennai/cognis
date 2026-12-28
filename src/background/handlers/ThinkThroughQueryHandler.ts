import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import {
  QueryThinkThroughSessionResponse,
} from '../../core/ipc/messages';

/**
 * ThinkThroughQueryHandler (ADR-025)
 *
 * Serves the Think-through read model to the side panel. The panel never reads
 * IndexedDB itself (Constitution v1.2, Presentation law). The model holds ids,
 * enums and counters only, so a response can never contain question or answer text.
 */
export class ThinkThroughQueryHandler {
  private static readonly PREFIX = 'thinkthrough-session-v1_';

  constructor(private readonly readModelRepo: ReadModelRepository) {}

  /** Exposed for tests and for the badge controller. */
  public async handle(sessionId: string): Promise<QueryThinkThroughSessionResponse> {
    const model = await this.readModelRepo.get<ThinkThroughSessionReadModel>(
      `${ThinkThroughQueryHandler.PREFIX}${sessionId}`
    );
    return { model: model ?? null };
  }
}
