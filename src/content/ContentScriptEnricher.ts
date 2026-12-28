import { EventBusContract } from '../core/event-bus/types';
import { PromptEvents, CognitiveEvents, SessionEvents, IdentityEvents } from '../core/event-bus/registry';
import { OnboardingCompletedPayload } from '../core/event-bus/contracts';
import { createDomainEvent } from '../core/event-bus/createDomainEvent';
import { GapType } from '../core/types/gap.types';
import { StateLabel } from '../core/types/state.types';
import { toSessionId } from '../core/types/session.types';
import { toTaskId } from '../core/types/activation-profile.types';
import { getActivationProfile } from '../core/config/activation-profile-loader';
import { EnrichmentEngineContract, IdentityLine } from '../core/contracts';
import { PromptEnricher } from '../platforms/interfaces/PromptEnricher';

/** Keeps what is known about the user, the task and the prompt, and hands it to the engine on send. */
export class ContentScriptEnricher implements PromptEnricher {
  private currentState: StateLabel = 'unknown';
  private readonly activeGaps = new Set<GapType>();
  private identity: readonly IdentityLine[] = [];
  private taskName: string | null = null;

  constructor(
    private readonly eventBus: EventBusContract,
    private readonly engine: EnrichmentEngineContract,
    private readonly isEnrichmentOn: () => boolean = () => false
  ) {}

  /** What the user told Cognis about themselves. Blank answers are left out, never invented. */
  public setIdentity(answers: OnboardingCompletedPayload): void {
    this.identity = [
      { label: 'My work', text: answers.answer1.trim() },
      { label: 'How I like answers written', text: answers.answer2.trim() },
      { label: 'What I want to get better at', text: answers.answer3.trim() },
    ].filter((line) => line.text.length > 0);
  }

  public setTask(taskId: string | undefined): void {
    this.taskName = taskId ? getActivationProfile(toTaskId(taskId))?.display_name ?? null : null;
  }

  public setActiveGaps(gaps: readonly GapType[]): void {
    gaps.forEach((gap) => this.activeGaps.add(gap));
  }

  public start(): void {
    const { eventBus } = this;
    eventBus.subscribe(CognitiveEvents.STATE_CHANGED, (event) => { this.currentState = event.payload.currentState; });
    eventBus.subscribe(PromptEvents.TYPED, () => this.activeGaps.clear());
    eventBus.subscribe(CognitiveEvents.GAP_DETECTED, (event) => { this.activeGaps.add(event.payload.gapType); });
    eventBus.subscribe(SessionEvents.STARTED, (event) => this.setTask(event.payload.taskId));
    eventBus.subscribe(SessionEvents.ENDED, () => this.activeGaps.clear());
    eventBus.subscribe(IdentityEvents.ONBOARDING_COMPLETED, (event) => this.setIdentity(event.payload));
  }

  public isEnabled(): boolean {
    return this.isEnrichmentOn();
  }

  /** Any failure sends the user's own text. */
  public async enrich(rawText: string, sessionId: string): Promise<string> {
    try {
      const output = this.engine.enrich({
        identity: this.identity,
        taskName: this.taskName,
        gaps: [...this.activeGaps],
        currentState: this.currentState,
        prompt: rawText,
      });
      this.eventBus.publish(PromptEvents.ENRICHED, createDomainEvent(
        PromptEvents.ENRICHED, toSessionId(sessionId), 'ContentScriptEnricher',
        { enrichmentVersion: output.enrichmentVersion, appliedLayers: output.appliedLayers, stateLabel: output.stateLabel }
      ));
      return output.enrichedPrompt;
    } catch (error) {
      console.error('[Cognis] Enrichment failed; sending the original prompt:', error);
      return rawText;
    }
  }
}
