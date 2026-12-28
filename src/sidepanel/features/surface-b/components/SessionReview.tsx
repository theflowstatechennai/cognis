import { SessionRecord } from "../../session/types";
import { InsightReadModel } from "../../../../storage/projections/builders/InsightProjectionBuilder";

interface SessionReviewProps {
    session: SessionRecord | null;
    insightsModel: InsightReadModel | null;
}

export function SessionReview({ session, insightsModel }: SessionReviewProps) {
    if (!session) return null;

    const insights = insightsModel?.insights || [];
    
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap-lg)' }}>
            <div className="hero-state">
                <span className="micro-label">Session Review</span>
                <div className="state-name" style={{ fontSize: '2rem', marginTop: '0.4rem' }}>Session complete</div>
            </div>

            {insights.length > 0 ? (
                <section>
                    <h2 className="section-heading">Moments worth noticing</h2>
                    <div className="timeline-list">
                        {insights.map((insight: any, idx: number) => (
                            <div key={insight.id} className="timeline-item">
                                <span className="timeline-time">0{idx + 1}</span>
                                <span className="timeline-content">{insight.summary}</span>
                            </div>
                        ))}
                    </div>
                </section>
            ) : (
                <p className="state-desc">No observations were recorded for this session.</p>
            )}
        </div>
    );
}
