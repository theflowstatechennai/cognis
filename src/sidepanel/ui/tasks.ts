import { getActivationProfile, getAllActivationProfiles } from '../../core/config/activation-profile-loader';
import { ActivationProfile } from '../../core/types';
import { toTaskId } from '../../core/types/activation-profile.types';

export interface Skill {
  readonly name: string;
  readonly category: string;
  readonly tasks: readonly ActivationProfile[];
}

export function taskProfile(taskId: string | null | undefined): ActivationProfile | undefined {
  return taskId ? getActivationProfile(toTaskId(taskId)) : undefined;
}

/** "Writing — Technical" is stored as one string; the panel sets the two parts apart. */
export function taskParts(taskId: string | null | undefined): { skill: string; detail: string | null } | null {
  const profile = taskProfile(taskId);
  if (!profile) return null;
  const [skill, detail] = profile.display_name.split(' — ');
  return { skill, detail: detail ?? null };
}

export function taskName(taskId: string | null | undefined): string {
  const parts = taskParts(taskId);
  if (!parts) return 'Unnamed session';
  return parts.detail ? `${parts.skill}, ${parts.detail.toLowerCase()}` : parts.skill;
}

/** All tasks grouped by skill, in the order of the profile file. */
export const SKILLS: readonly Skill[] = (() => {
  const bySkill = new Map<string, ActivationProfile[]>();
  for (const profile of getAllActivationProfiles()) {
    const list = bySkill.get(profile.skill_domain) ?? [];
    bySkill.set(profile.skill_domain, [...list, profile]);
  }
  return [...bySkill.values()].map((tasks) => ({
    name: tasks[0].display_name.split(' — ')[0],
    category: tasks[0].category,
    tasks,
  }));
})();

/** Work done with an AI chat comes first: that is where the panel is open. */
export const CATEGORIES: readonly string[] = [...new Set(SKILLS.map((s) => s.category))]
  .sort((a, b) => Number(b === 'AI-Assisted Work') - Number(a === 'AI-Assisted Work'));
