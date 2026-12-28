import { GapType } from '../../core/types/gap.types';
import { getDimensionLabel } from '../../core/config/think-through-questions-loader';
import rawConfig from '../../core/config/enrichment_layers.json';
import { EnrichmentEngineContract, EnrichmentInput, EnrichmentOutput } from '../../core/contracts';

type LayerSource = 'identity' | 'task' | 'gaps';

interface LayerConfig {
  readonly template: string;
  readonly requires?: LayerSource;
}

/** Fixed by Constitution §7. The state suffix comes after them. */
const LAYER_ORDER = ['identity', 'taskFrame', 'gapResolution', 'constraints', 'outputStructure'] as const;
type LayerName = (typeof LAYER_ORDER)[number];

const config = rawConfig as {
  readonly layers: Record<LayerName, LayerConfig>;
  readonly stateSuffixes?: Partial<Record<string, string>>;
};

/**
 * Prompt enrichment (opt-in, ADR-026): puts context in front of the user's own words.
 *
 * It writes only what is known. A layer about the user, their task or what their prompt
 * leaves out is dropped when there is nothing to put in it, because these lines are sent
 * in the user's name.
 */
export class EnrichmentEngine implements EnrichmentEngineContract {
  private readonly layers = LAYER_ORDER.map((name) => ({ name, ...config.layers[name] }));

  public enrich(input: EnrichmentInput): EnrichmentOutput {
    const known: Record<LayerSource, string> = {
      identity: (input.identityProfile?.insights ?? []).map((i) => `- ${i.type}: ${i.summary}`).join('\n'),
      task: input.taskName ?? '',
      gaps: (Object.keys(input.gapProfile?.gaps ?? {}) as GapType[]).map(getDimensionLabel).join(', ').toLowerCase(),
    };
    const applied = this.layers.filter((layer) => !layer.requires || known[layer.requires].length > 0);
    const context = applied.map((layer) =>
      layer.requires ? layer.template.replace('{items}', () => known[layer.requires!]) : layer.template
    );
    const stateSuffix = config.stateSuffixes?.[input.currentState];
    if (stateSuffix) context.push(stateSuffix);

    return {
      enrichedPrompt: `${context.join('\n\n')}\n\n### My request\n${input.prompt}`,
      enrichmentVersion: '2.0.0',
      appliedLayers: applied.map((layer) => layer.name),
      stateLabel: input.currentState,
    };
  }
}
