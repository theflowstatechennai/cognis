/**
 * Composer Insertion Gates Loader (ADR-025 §2.5)
 *
 * Direct insertion into a provider's composer is allowed only when BOTH the
 * live-browser verification gate and the terms-of-use review gate are recorded as
 * true for that provider. Unknown providers are disabled. Both the side panel (to
 * enable the button) and the content script (defence in depth) call this.
 */
import gatesJson from "./composer_insertion_gates.json";

export interface ProviderInsertionGate {
  readonly liveVerified: boolean;
  readonly termsReviewed: boolean;
  readonly evidence: string;
}

export interface ComposerInsertionGatesConfig {
  readonly version: string;
  readonly note?: string;
  readonly providers: Readonly<Record<string, ProviderInsertionGate>>;
}

const defaultConfig = gatesJson as ComposerInsertionGatesConfig;

export function isDirectInsertionEnabled(
  providerId: string,
  config: ComposerInsertionGatesConfig = defaultConfig
): boolean {
  const gate = config.providers[providerId];
  return !!gate && gate.liveVerified === true && gate.termsReviewed === true;
}

export function getComposerInsertionGates(): ComposerInsertionGatesConfig {
  return defaultConfig;
}
