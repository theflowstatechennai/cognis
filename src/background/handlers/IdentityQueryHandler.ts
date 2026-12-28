import { ProfileRepository } from '../../storage/repositories/ProfileRepository';
import {
  QueryIdentityProfileResponse,
} from '../../core/ipc/messages';

/**
 * IdentityQueryHandler
 *
 * Dedicated background-side handler for identity read-model queries.
 */
export class IdentityQueryHandler {
  constructor(private readonly profileRepo: ProfileRepository) {}

  public async handleQueryIdentityProfile(): Promise<QueryIdentityProfileResponse> {
    const profile = await this.profileRepo.get('default-user');
    const hasOnboarded = !!profile?.onboarding;
    return { hasOnboarded, onboarding: profile?.onboarding ?? null };
  }
}
