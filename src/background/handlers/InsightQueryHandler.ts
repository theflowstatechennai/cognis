import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { InsightReadModel } from '../../storage/projections/builders/InsightProjectionBuilder';
import {
  QuerySessionInsightsRequest,
  QuerySessionInsightsResponse,
} from '../../core/ipc/messages';

/**
 * InsightQueryHandler
 *
 * Dedicated background-side handler for insight read-model queries.
 *
 * Architectural invariant:
 * - This is the symmetric counterpart to InsightGateway in the sidepanel.
 *   Gateway (sidepanel) ↔ Handler (background).
 * - The handler does NOT modify state. It is a pure read path.
 */
export class InsightQueryHandler {
  private static readonly INSIGHT_PREFIX = 'insight-v1_';

  constructor(private readonly readModelRepo: ReadModelRepository) {}

  public async handleQuerySessionInsights(request: QuerySessionInsightsRequest): Promise<QuerySessionInsightsResponse> {
    const id = `${InsightQueryHandler.INSIGHT_PREFIX}${request.sessionId}`;
    const insights = await this.readModelRepo.get<InsightReadModel>(id);

    return { insights: insights ?? null };
  }
}
