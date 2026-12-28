import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { GapProfileReadModel } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import {
  QuerySessionGapsResponse,
} from '../../core/ipc/messages';

/**
 * GapProfileQueryHandler
 *
 * Dedicated background-side handler for GapProfile read-model queries.
 */
export class GapProfileQueryHandler {
  /** Prefix used by GapProfileProjectionBuilder for all gap-profile projection IDs. */
  private static readonly GAP_PROFILE_PREFIX = 'gap-profile-v1_';

  constructor(private readonly readModelRepo: ReadModelRepository) {}

  public async handleQuerySessionGaps(sessionId: string): Promise<QuerySessionGapsResponse> {
    const projectionId = `${GapProfileQueryHandler.GAP_PROFILE_PREFIX}${sessionId}`;
    const gapProfile = await this.readModelRepo.get<GapProfileReadModel>(projectionId);
    return { gapProfile: gapProfile ?? null };
  }
}
