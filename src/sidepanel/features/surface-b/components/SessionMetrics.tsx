import { SessionRecord } from "../../session/types";

interface SessionMetricsProps {
    session: SessionRecord | null;
}

/** Shows only what is known about the session. Add a metric here once it is really computed. */
export function SessionMetrics({ session }: SessionMetricsProps) {
    if (!session?.startedAt) {
        return null;
    }

    const startedAt = new Date(session.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return (
        <section className="session-metrics">
            <div className="task-picker-header">
                <h2 className="section-heading" style={{ marginBottom: 0 }}>Session</h2>
                <span className="micro-label">Started {startedAt}</span>
            </div>
        </section>
    );
}
