// surface-b/SurfaceB.tsx

import { useMemo, useState } from "react";

import { TaskPicker } from "./components/TaskPicker";
import { BrainMap } from "./components/BrainMap";
import { DisclosureLabel } from "./components/DisclosureLabel";
import { TabNav, type SurfaceBTab } from "./components/TabNav";

import { Header } from "./components/Header";
import { EmptyState } from "./components/EmptyState";
import { CurrentState } from "./components/CurrentState";
import { CognitiveTopology } from "./components/CognitiveTopology";
import { ObservationsTimeline } from "./components/ObservationsTimeline";
import { SessionMetrics } from "./components/SessionMetrics";
import { SessionReview } from "./components/SessionReview";

import { ResponseMetricsHUD } from "../surface-a/components/ResponseMetricsHUD";
import { useResponseMetrics } from "../surface-a/hooks/useResponseMetrics";

import { getAllActivationProfiles } from "../../../core/config";
import type { TaskOption } from "./types";

import { useSession } from "../session/hooks/useSession";
import { useInsights } from "./hooks/useInsights";
import { SessionState } from "../session/types";

import { ProgressPanel } from "../progress/ProgressPanel";
import { useProgress } from "../progress/hooks/useProgress";

import { useSidepanelRuntime } from "../../runtime/RuntimeContext";

import { ThinkThroughPanel } from "../think-through/ThinkThroughPanel";
import { useThinkThrough } from "../think-through/useThinkThrough";


// ---------------------------------------------------------------------------
// Static activation profile configuration
// ---------------------------------------------------------------------------

const profiles = getAllActivationProfiles();


// ---------------------------------------------------------------------------
// Surface B
// ---------------------------------------------------------------------------

export function SurfaceB() {
    // -----------------------------------------------------------------------
    // Task selection
    // -----------------------------------------------------------------------

    const [selectedTaskId, setSelectedTaskId] =
        useState<string | null>(null);

    const [activeTab, setActiveTab] =
        useState<SurfaceBTab>("task");

    const taskOptions: TaskOption[] = useMemo(
        () =>
            profiles.map((profile) => ({
                id: profile.task_id,
                label: profile.display_name,
            })),
        []
    );

    const selectedProfile = useMemo(
        () =>
            profiles.find(
                (profile) =>
                    profile.task_id === selectedTaskId
            ),
        [selectedTaskId]
    );


    // -----------------------------------------------------------------------
    // Session state
    // -----------------------------------------------------------------------

    const {
        currentState,
        currentSession,
        selectTask,
        startSession,
        endSession,
        connectionStatus,
    } = useSession();


    // -----------------------------------------------------------------------
    // Runtime state
    // -----------------------------------------------------------------------

    const { runtimeState } = useSidepanelRuntime();

    // Think-through state lives here (always mounted) so questions that arrive while
    // another tab is open are not lost.
    const thinkThrough = useThinkThrough(
        currentSession?.id && currentSession.id !== "pending" ? currentSession.id : undefined
    );

    const isStreaming = runtimeState.isStreaming;


    // -----------------------------------------------------------------------
    // Insights
    // -----------------------------------------------------------------------

    const { insights } = useInsights(
        currentSession?.id !== "pending"
            ? currentSession?.id
            : undefined
    );


    // -----------------------------------------------------------------------
    // Response metrics
    // -----------------------------------------------------------------------

    const {
        state: responseState,
        metrics: responseMetrics,
    } = useResponseMetrics();


    // -----------------------------------------------------------------------
    // Week 8 — Progress
    // -----------------------------------------------------------------------

    const {
        progress,
        loading: progressLoading,
        error: progressError,
    } = useProgress(
        selectedTaskId,
        selectedProfile ?? null
    );


    // -----------------------------------------------------------------------
    // Connection state
    // -----------------------------------------------------------------------

    if (
        connectionStatus !== "connected" &&
        connectionStatus !== "reconnecting"
    ) {
        return (
            <div className="surface-container">
                <Header
                    connectionStatus={connectionStatus}
                    sessionState={currentState}
                    isStreaming={isStreaming}
                />

                <div className="hero-state" style={{ marginTop: "1rem" }}>
                    <p className="state-desc">
                        Cognis is temporarily disconnected.
                    </p>
                    <p className="state-desc">
                        Your ChatGPT session is not affected.
                    </p>
                </div>
            </div>
        );
    }


    // -----------------------------------------------------------------------
    // Session tab content
    // -----------------------------------------------------------------------

    let sessionView;

    if (currentState === SessionState.SESSION_ENDED) {
        sessionView = (
            <SessionReview
                session={currentSession}
                insightsModel={insights}
            />
        );
    } else if (
        currentState === SessionState.IDLE ||
        currentState === SessionState.TASK_SELECTED
    ) {
        sessionView = (
            <EmptyState startSession={startSession} />
        );
    } else {
        sessionView = (
            <>
                <CurrentState
                    sessionState={currentState}
                    isStreaming={isStreaming}
                />

                <ResponseMetricsHUD
                    state={responseState}
                    metrics={responseMetrics}
                />

                <CognitiveTopology
                    isStreaming={isStreaming}
                    isActive={
                        currentState ===
                        SessionState.SESSION_ACTIVE
                    }
                />

                <ObservationsTimeline
                    insightsModel={insights}
                />

                <SessionMetrics
                    session={currentSession}
                />

                <div
                    style={{
                        display: "flex",
                        gap: "0.6rem",
                    }}
                >
                    <button
                        className="btn-ghost"
                        onClick={endSession}
                    >
                        End Session
                    </button>
                </div>
            </>
        );
    }


    // -----------------------------------------------------------------------
    // Surface B
    // -----------------------------------------------------------------------

    return (
        <div className="surface-container">

            <Header
                connectionStatus={connectionStatus}
                sessionState={currentState}
                isStreaming={isStreaming}
            />

            <TabNav
                active={activeTab}
                onChange={setActiveTab}
                thinkCount={thinkThrough.state.pendingCount}
            />

            {activeTab === "task" && (
                <div className="tab-panel">
                    <TaskPicker
                        tasks={taskOptions}
                        selectedTaskId={selectedTaskId}
                        onTaskSelect={(id) => {
                            setSelectedTaskId(id);
                            selectTask(id);
                            setActiveTab("session");
                        }}
                    />

                    <BrainMap
                        profile={selectedProfile}
                        isStreaming={isStreaming}
                    />

                    <DisclosureLabel />
                </div>
            )}

            {activeTab === "session" && (
                <div className="tab-panel">
                    {sessionView}
                </div>
            )}

            {activeTab === "think" && (
                <div className="tab-panel">
                    <ThinkThroughPanel
                        controller={thinkThrough}
                        hasSession={!!currentSession && currentSession.id !== "pending"}
                    />
                </div>
            )}

            {activeTab === "progress" && (
                <div className="tab-panel">
                    <ProgressPanel
                        session={currentSession}
                        insights={insights}

                        cognitiveProgress={
                            progress?.cognitiveProgress ??
                            null
                        }

                        motorProgress={
                            progress?.motorProgress ??
                            null
                        }

                        skillBalance={
                            progress?.skillBalance ??
                            null
                        }

                        skillTransfer={
                            progress?.skillTransfer ??
                            null
                        }

                        progressLoading={
                            progressLoading
                        }

                        progressError={
                            progressError
                        }
                    />
                </div>
            )}

        </div>
    );
}
