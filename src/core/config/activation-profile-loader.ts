import activationProfilesJson from "./activation_profiles.json";

import {
  ActivationProfile,
  ActivationProfilesConfig,
  TaskId,
  toTaskId,
  toSkillDomain,
  toHours,
} from "../types";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const rawConfig = activationProfilesJson as any;

const mappedProfiles: ActivationProfile[] = rawConfig.profiles.map((p: any) => ({
  ...p,
  task_id: toTaskId(p.task_id),
  skill_domain: toSkillDomain(p.skill_domain),
  transition_threshold_hours: p.transition_threshold_hours !== null ? toHours(p.transition_threshold_hours) : null,
}));

const activationProfiles: ActivationProfilesConfig = {
  ...rawConfig,
  profiles: mappedProfiles,
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns every activation profile in the taxonomy.
 */
export function getAllActivationProfiles(): readonly ActivationProfile[] {
  return activationProfiles.profiles;
}

/**
 * Returns the activation profile for a specific task.
 */
export function getActivationProfile(
  taskId: TaskId
): ActivationProfile | undefined {
  return activationProfiles.profiles.find(
    profile => profile.task_id === taskId
  );
}
