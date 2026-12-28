import { SessionState } from "../../session/types";

interface CurrentStateProps {
    sessionState: SessionState;
    isStreaming: boolean;
}

/**
 * What Cognis itself is doing right now. It does not name a cognitive state (Stretch,
 * Coasting, Overload): the state engine's result does not reach the panel yet.
 */
export function CurrentState({ sessionState, isStreaming }: CurrentStateProps) {
    let title = "Session active";
    let desc = "Cognis is observing this session.";

    if (isStreaming) {
        title = "Analyzing response";
        desc = "Cognis is processing the outcome.";
    } else if (sessionState === SessionState.IDLE || sessionState === SessionState.TASK_SELECTED) {
        title = "Waiting";
        desc = "No session is running.";
    }

    return (
        <section>
            <span className="micro-label">Status</span>
            <div className="hero-state" style={{ marginTop: "0.6rem" }}>
                <div className="state-name">{title}</div>
                <div className="state-desc">{desc}</div>
            </div>
        </section>
    );
}
