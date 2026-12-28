import { EventBusContract } from '../../core/event-bus/types';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { ONBOARDING_SESSION_ID, OnboardingCompletedPayload } from '../../core/event-bus/contracts';
import { BackgroundQueries } from '../../core/ipc/messages';
import { KeyValueStore, PANEL_STORAGE_KEYS } from '../../shared/KeyValueStore';
import { Store } from './Store';

export interface Identity {
  /** `new`: show the introduction. `ready`: it was finished or skipped. */
  readonly status: 'loading' | 'new' | 'ready';
  readonly answers: OnboardingCompletedPayload | null;
}

/** What the user told Cognis about themselves. All of it is optional. */
export class IdentityStore extends Store<Identity> {
  constructor(
    private readonly eventBus: EventBusContract,
    private readonly queries: BackgroundQueries,
    private readonly settings: KeyValueStore
  ) {
    super({ status: 'loading', answers: null });
  }

  public async load(): Promise<void> {
    const [profile, skipped] = await Promise.all([
      this.queries.query({ type: 'QUERY_IDENTITY_PROFILE' }),
      this.settings.get<boolean>(PANEL_STORAGE_KEYS.introDone),
    ]);
    this.set({ status: profile.hasOnboarded || skipped ? 'ready' : 'new', answers: profile.onboarding });
  }

  public save(answers: OnboardingCompletedPayload): void {
    const blank = Object.values(answers).every((a) => a.trim().length === 0);
    if (!blank || this.get().answers) {
      this.eventBus.publish(
        'identity.onboarding.completed',
        createDomainEvent('identity.onboarding.completed', ONBOARDING_SESSION_ID, 'sidepanel.identity', answers)
      );
    }
    void this.settings.set(PANEL_STORAGE_KEYS.introDone, true);
    this.set({ status: 'ready', answers: blank ? null : answers });
  }

  public async reset(): Promise<void> {
    await this.settings.set(PANEL_STORAGE_KEYS.introDone, false);
    this.set({ status: 'new', answers: null });
  }
}
