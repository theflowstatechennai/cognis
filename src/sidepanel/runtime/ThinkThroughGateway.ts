import { BackgroundQueries } from '../../core/ipc/messages';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';

/** Read side of Think-through: asks the background for the session's read model (CQRS). */
export interface ThinkThroughGateway {
  getSessionModel(sessionId: string): Promise<ThinkThroughSessionReadModel | null>;
}

export class QueryThinkThroughGateway implements ThinkThroughGateway {
  constructor(private readonly queries: BackgroundQueries) {}

  /** Fails soft: without the stored model the panel still works from live events. */
  public async getSessionModel(sessionId: string): Promise<ThinkThroughSessionReadModel | null> {
    try {
      return (await this.queries.query({ type: 'QUERY_THINKTHROUGH_SESSION', sessionId })).model;
    } catch {
      return null;
    }
  }
}
