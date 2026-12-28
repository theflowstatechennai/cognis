/**
 * Cognis IPC Message Contracts
 *
 * Defines the typed message envelopes exchanged between extension contexts
 * via chrome.runtime.sendMessage / chrome.runtime.onMessage.
 *
 * These types sit in core/ (not in background/ or sidepanel/) so both
 * processes can import them without creating cross-context dependencies.
 *
 * Design:
 *
 * - Every query request carries a discriminated `type` field.
 *
 * - Every query response wraps its data in a typed `Result` shape so
 * callers can distinguish success from error without relying on exceptions.
 */

import { SessionReadModel } from '../../storage/projections/builders/SessionProjectionBuilder';
import { InsightReadModel } from '../../storage/projections/builders/InsightProjectionBuilder';
import { GapProfileReadModel } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { OnboardingCompletedPayload } from '../event-bus/contracts';
import { GapType } from '../types/gap.types';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';

// ---------------------------------------------------------------------------
// Query — QUERY_ACTIVE_SESSION
// ---------------------------------------------------------------------------

/**
 * Request: sent by the sidepanel SessionQueryGateway to the background worker.
 * The background responds synchronously within the onMessage handler (return true).
 */
export interface QueryActiveSessionRequest {
    readonly type: 'QUERY_ACTIVE_SESSION';
}

/**
 * Response: returned by the background SessionQueryHandler.
 *
 * - `session`: The currently active SessionReadModel, or null if no session
 * is active. A session is considered active when its status is 'active' or
 * 'paused'.
 *
 * - `error`: Present only when the handler encountered an unexpected failure.
 * The sidepanel should treat this as a disconnect and render a safe fallback.
 */
export interface QueryActiveSessionResponse {
    readonly session: SessionReadModel | null;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_THINKING_RECORD
// ---------------------------------------------------------------------------

/** What came up, and what the user did about it, for one gap type in one session. */
export interface ThinkingRecordGap {
    /** The gap was detected at least once. Presence, not a count: one prompt is re-read at every pause. */
    readonly cameUp: boolean;
    readonly asked: number;
    readonly answered: number;
}

export interface ThinkingRecordSession {
    readonly sessionId: string;
    readonly taskId: string | null;
    readonly platform: string;
    readonly startTime: number;
    /** Null while the session is still running. */
    readonly endTime: number | null;
    readonly durationMs: number;
    readonly promptCount: number;
    readonly questionsAsked: number;
    readonly questionsAnswered: number;
    readonly gaps: Partial<Record<GapType, ThinkingRecordGap>>;
}

export interface QueryThinkingRecordRequest {
    readonly type: 'QUERY_THINKING_RECORD';
}

/** Built only from the user's own sessions. Never from the quality of the AI's answers. */
export interface QueryThinkingRecordResponse {
    /** Oldest first. Sessions in which nothing happened are left out. */
    readonly sessions: readonly ThinkingRecordSession[];
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// The user's own data — DATA_EXPORT, DATA_CLEAR
// ---------------------------------------------------------------------------

export interface DataExportRequest {
    readonly type: 'DATA_EXPORT';
}

export interface DataExportResponse {
    readonly data: {
        readonly exportedAt: number;
        /** Store name to its records, exactly as stored. */
        readonly stores: Readonly<Record<string, readonly unknown[]>>;
    } | null;
    readonly error?: string;
}

export interface DataClearRequest {
    readonly type: 'DATA_CLEAR';
}

export interface DataClearResponse {
    readonly cleared: boolean;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_SESSION_INSIGHTS
// ---------------------------------------------------------------------------

export interface QuerySessionInsightsRequest {
    readonly type: 'QUERY_SESSION_INSIGHTS';
    readonly sessionId: string;
}

export interface QuerySessionInsightsResponse {
    readonly insights: InsightReadModel | null;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_IDENTITY_PROFILE
// ---------------------------------------------------------------------------

export interface QueryIdentityProfileRequest {
    readonly type: 'QUERY_IDENTITY_PROFILE';
}

export interface QueryIdentityProfileResponse {
    readonly hasOnboarded: boolean;
    readonly onboarding: OnboardingCompletedPayload | null;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_SESSION_GAPS
// ---------------------------------------------------------------------------

export interface QuerySessionGapsRequest {
    readonly type: 'QUERY_SESSION_GAPS';
    readonly sessionId: string;
}

export interface QuerySessionGapsResponse {
    readonly gapProfile: GapProfileReadModel | null;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_ADAPTATION_STATE
// ---------------------------------------------------------------------------

export interface QueryAdaptationStateRequest {
    readonly type: 'QUERY_ADAPTATION_STATE';
}

export interface QueryAdaptationStateResponse {
    readonly suppressedGaps: GapType[];
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Query — QUERY_THINKTHROUGH_SESSION (ADR-025)
// ---------------------------------------------------------------------------

/** Pending/resolved Think-through items and the evaluation condition for a session. */
export interface QueryThinkThroughSessionRequest {
    readonly type: 'QUERY_THINKTHROUGH_SESSION';
    readonly sessionId: string;
}

export interface QueryThinkThroughSessionResponse {
    readonly model: ThinkThroughSessionReadModel | null;
    readonly error?: string;
}

// ---------------------------------------------------------------------------
// Discriminated union for future extensibility
// ---------------------------------------------------------------------------

/**
 * All query request types that the background message router recognises.
 */
export type BackgroundQueryRequest =
    | QueryActiveSessionRequest
    | QueryThinkingRecordRequest
    | DataExportRequest
    | DataClearRequest
    | QuerySessionInsightsRequest
    | QueryIdentityProfileRequest
    | QueryAdaptationStateRequest
    | QuerySessionGapsRequest
    | QueryThinkThroughSessionRequest;

/** Every request the background answers, with the shape of its answer. */
export interface BackgroundQueryMap {
    QUERY_ACTIVE_SESSION: [QueryActiveSessionRequest, QueryActiveSessionResponse];
    QUERY_THINKING_RECORD: [QueryThinkingRecordRequest, QueryThinkingRecordResponse];
    QUERY_SESSION_INSIGHTS: [QuerySessionInsightsRequest, QuerySessionInsightsResponse];
    QUERY_IDENTITY_PROFILE: [QueryIdentityProfileRequest, QueryIdentityProfileResponse];
    QUERY_ADAPTATION_STATE: [QueryAdaptationStateRequest, QueryAdaptationStateResponse];
    QUERY_SESSION_GAPS: [QuerySessionGapsRequest, QuerySessionGapsResponse];
    QUERY_THINKTHROUGH_SESSION: [QueryThinkThroughSessionRequest, QueryThinkThroughSessionResponse];
    DATA_EXPORT: [DataExportRequest, DataExportResponse];
    DATA_CLEAR: [DataClearRequest, DataClearResponse];
}

/**
 * One way to ask the background something. The extension sends it over Chrome messaging;
 * the web preview calls the same background services in the page.
 */
export interface BackgroundQueries {
    query<K extends keyof BackgroundQueryMap>(request: BackgroundQueryMap[K][0] & { readonly type: K }): Promise<BackgroundQueryMap[K][1]>;
}
