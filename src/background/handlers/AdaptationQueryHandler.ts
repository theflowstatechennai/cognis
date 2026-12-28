import { ProfileRepository } from '../../storage/repositories/ProfileRepository';
import { GapType } from '../../core/types/gap.types';
import {
  QueryAdaptationStateResponse,
} from '../../core/ipc/messages';

/**
 * AdaptationQueryHandler
 *
 * Dedicated background-side handler for resolving longitudinal adaptation policy.
 * Translates persisted `UserProfileRecord` state into a runtime policy payload.
 *
 * Enforces the P2 rule: TRANSFERRED -> Binary Suppression.
 * Acts as a strict policy firewall (does not expose raw user counters to Content Scripts).
 */
export class AdaptationQueryHandler {
  constructor(private readonly profileRepo: ProfileRepository) {}

  public async handleQuery(): Promise<QueryAdaptationStateResponse> {
    const profile = await this.profileRepo.get('default-user');

    if (!profile || !profile.gapHistory) {
      // Missing profile or legacy profile defaults safely to no suppression.
      return { suppressedGaps: [] };
    }

    const suppressedGaps: GapType[] = [];

    for (const [gapTypeStr, state] of Object.entries(profile.gapHistory)) {
      // P2 Implementation: Only gaps strictly marked TRANSFERRED are suppressed.
      if (state.transferState === 'TRANSFERRED') {
        suppressedGaps.push(gapTypeStr as GapType);
      }
    }

    return { suppressedGaps };
  }
}
