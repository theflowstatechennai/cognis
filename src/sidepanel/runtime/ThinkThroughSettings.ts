import { KeyValueStore, THINKTHROUGH_STORAGE_KEYS, StudyEnrollment } from '../../shared/KeyValueStore';

/**
 * Think-through settings: evaluation-study enrolment and the toolbar badge preference.
 * Settings only, never user-authored text. The background reads the same keys.
 */
export interface ThinkThroughSettings {
  getStudyEnrollment(): Promise<StudyEnrollment>;
  setStudyEnrollment(optedIn: boolean): Promise<void>;
  getBadgeEnabled(): Promise<boolean>;
  setBadgeEnabled(enabled: boolean): Promise<void>;
}

export class KeyValueThinkThroughSettings implements ThinkThroughSettings {
  constructor(private readonly store: KeyValueStore, private readonly now: () => number = Date.now) {}

  public async getStudyEnrollment(): Promise<StudyEnrollment> {
    return (await this.store.get<StudyEnrollment>(THINKTHROUGH_STORAGE_KEYS.study)) ?? { optedIn: false, changedAt: 0 };
  }
  public async setStudyEnrollment(optedIn: boolean): Promise<void> {
    await this.store.set<StudyEnrollment>(THINKTHROUGH_STORAGE_KEYS.study, { optedIn, changedAt: this.now() });
  }
  public async getBadgeEnabled(): Promise<boolean> {
    return (await this.store.get<boolean>(THINKTHROUGH_STORAGE_KEYS.badgeEnabled)) ?? true;
  }
  public async setBadgeEnabled(enabled: boolean): Promise<void> {
    await this.store.set<boolean>(THINKTHROUGH_STORAGE_KEYS.badgeEnabled, enabled);
  }
}
