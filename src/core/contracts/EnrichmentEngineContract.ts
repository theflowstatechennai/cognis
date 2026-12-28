import { GapType } from '../types/gap.types';
import { StateLabel } from '../types/state.types';

/** One thing the user told Cognis about themselves, for example "My work: Engineer". */
export interface IdentityLine {
  readonly label: string;
  readonly text: string;
}

export interface EnrichmentInput {
  readonly identity: readonly IdentityLine[];
  /** The task the user named for this session, if they named one. */
  readonly taskName: string | null;
  /** What this prompt seems to leave out. */
  readonly gaps: readonly GapType[];
  readonly currentState: StateLabel;
  readonly prompt: string;
}

export interface EnrichmentOutput {
  readonly enrichedPrompt: string;
  readonly enrichmentVersion: string;
  readonly appliedLayers: readonly string[];
  readonly stateLabel: StateLabel;
}

export interface EnrichmentEngineContract {
  enrich(input: EnrichmentInput): EnrichmentOutput;
}
