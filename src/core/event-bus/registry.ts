/**
 * Cognis Event Registry
 *
 * Single source of truth for all domain event names in the system.
 * Every event emitted or consumed by any Cognis module must reference
 * constants from this registry. Magic strings are forbidden.
 *
 * Event names are immutable public contracts.
 * Changing an event name is a breaking architectural change.
 * (Constitution Section 5 — Event Contract Law)
 *
 * All constants are frozen at runtime to prevent mutation.
 */

// ---------------------------------------------------------------------------
// Session Events
// ---------------------------------------------------------------------------

export const SessionEvents = Object.freeze({
  STARTED: 'session.started',
  ENDED: 'session.ended',
  PAUSED: 'session.paused',
  RESUMED: 'session.resumed',
} as const);

// ---------------------------------------------------------------------------
// Prompt Events
// ---------------------------------------------------------------------------

export const PromptEvents = Object.freeze({
  TYPED: 'prompt.typed',
  SENT: 'prompt.sent',
  ENRICHED: 'prompt.enriched',
  CANCELLED: 'prompt.cancelled',
} as const);

// ---------------------------------------------------------------------------
// Enrichment Events
// ---------------------------------------------------------------------------

export const EnrichmentEvents = Object.freeze({
  /**
   * The single highest-confidence unaddressed gap, identified for a pre-send
   * nudge. Local heuristic substitute for the "silent meta-call" LLM pass —
   * see EnrichmentLeverageGapIdentifiedPayload for why.
   */
  LEVERAGE_GAP_IDENTIFIED: 'enrichment.leverageGap',
} as const);

// ---------------------------------------------------------------------------
// Cognitive Events
// ---------------------------------------------------------------------------

export const CognitiveEvents = Object.freeze({
  PAUSE_DETECTED: 'pause.detected',
  STATE_CHANGED: 'state.changed',
  GAP_DETECTED: 'gap.detected',
  READING_ENGAGEMENT_MEASURED: 'reading.engagement.measured',
} as const);

// ---------------------------------------------------------------------------
// Ghost Text Events (LEGACY, frozen by ADR-025)
//
// The in-page ghost-text overlay was retired. These types remain so stored
// history stays readable and replayable. No code may produce them.
// ---------------------------------------------------------------------------

export const GhostTextEvents = Object.freeze({
  GENERATED: 'ghosttext.generated',
  DISPLAYED: 'ghosttext.displayed',
  ACCEPTED: 'ghosttext.accepted',
  DISMISSED: 'ghosttext.dismissed',
  MEASUREMENT_COMPUTED: 'ghosttext.measurement.computed',
} as const);

// ---------------------------------------------------------------------------
// Think-through Events (ADR-025)
//
// Side-panel replacement for the retired ghost-text overlay. Payloads carry ids,
// enums and numeric buckets only, never user-authored text (ADR-019).
// ---------------------------------------------------------------------------

export const ThinkThroughEvents = Object.freeze({
  SUGGESTED: 'thinkthrough.suggested',
  VIEWED: 'thinkthrough.viewed',
  ANSWERED: 'thinkthrough.answered',
  SKIPPED: 'thinkthrough.skipped',
  DISMISSED: 'thinkthrough.dismissed',
  ADDED_TO_PROMPT: 'thinkthrough.added_to_prompt',
  RATED: 'thinkthrough.rated',
  WITHHELD: 'thinkthrough.withheld',
  CONDITION_ASSIGNED: 'thinkthrough.condition_assigned',
  CONDITION_OVERRIDDEN: 'thinkthrough.condition_overridden',
} as const);

// ---------------------------------------------------------------------------
// Response Events
// ---------------------------------------------------------------------------

export const ResponseEvents = Object.freeze({
  STARTED: 'response.started',
  CHUNK: 'response.chunk',
  COMPLETED: 'response.completed',
  ABANDONED: 'response.abandoned',
  ANALYSIS_COMPLETED: 'response.analysis.completed',
} as const);

// ---------------------------------------------------------------------------
// Insight Events
// ---------------------------------------------------------------------------

export const InsightEvents = Object.freeze({
  GENERATED: 'insight.generated',
  MILESTONE_REACHED: 'milestone.reached',
  AUTOMATICITY_UPDATED: 'automaticity.updated',
} as const);

// ---------------------------------------------------------------------------
// Hardware Events
// ---------------------------------------------------------------------------

export const HardwareEvents = Object.freeze({
  CONNECTED: 'hardware.connected',
  DISCONNECTED: 'hardware.disconnected',
  SIGNAL_RECEIVED: 'hardware.signal.received',
} as const);

// ---------------------------------------------------------------------------
// Adaptation Events
// ---------------------------------------------------------------------------

export const AdaptationEvents = Object.freeze({
  CONFIGURED: 'adaptation.configured',
} as const);

// ---------------------------------------------------------------------------
// Identity Events
// ---------------------------------------------------------------------------

export const IdentityEvents = Object.freeze({
  ONBOARDING_COMPLETED: 'identity.onboarding.completed',
} as const);

// ---------------------------------------------------------------------------
// Storage Events
// ---------------------------------------------------------------------------

export const StorageEvents = Object.freeze({
  RETENTION_COMPLETED: 'storage.retention.completed',
} as const);

// ---------------------------------------------------------------------------
// Derived EventType union
// ---------------------------------------------------------------------------

/**
 * Union of every valid event type string in Cognis.
 * Used by DomainEvent.type and EventBus publish/subscribe signatures.
 */
export type EventType =
  | typeof SessionEvents[keyof typeof SessionEvents]
  | typeof PromptEvents[keyof typeof PromptEvents]
  | typeof EnrichmentEvents[keyof typeof EnrichmentEvents]
  | typeof CognitiveEvents[keyof typeof CognitiveEvents]
  | typeof GhostTextEvents[keyof typeof GhostTextEvents]
  | typeof ThinkThroughEvents[keyof typeof ThinkThroughEvents]
  | typeof ResponseEvents[keyof typeof ResponseEvents]
  | typeof InsightEvents[keyof typeof InsightEvents]
  | typeof HardwareEvents[keyof typeof HardwareEvents]
  | typeof AdaptationEvents[keyof typeof AdaptationEvents]
  | typeof IdentityEvents[keyof typeof IdentityEvents]
  | typeof StorageEvents[keyof typeof StorageEvents];
