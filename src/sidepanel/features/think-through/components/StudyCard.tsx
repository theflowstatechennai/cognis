import { useEffect, useState } from "react";
import { useSidepanelRuntime } from "../../../runtime/RuntimeContext";

/**
 * Evaluation-study enrolment and badge preference.
 *
 * Joining is explicit and reversible. Joining randomises, per session, whether
 * Think-through starts on or off. You can always switch it on or off for the
 * session, and every such switch is recorded separately from the assignment
 * (docs/evaluation/think-through-evaluation-plan.md §4).
 */
export function StudyCard() {
    const { thinkThroughSettings: settings } = useSidepanelRuntime();
    const [optedIn, setOptedIn] = useState(false);
    const [badge, setBadge] = useState(true);

    useEffect(() => {
        let alive = true;
        void settings.getStudyEnrollment().then((s) => alive && setOptedIn(s.optedIn));
        void settings.getBadgeEnabled().then((b) => alive && setBadge(b));
        return () => { alive = false; };
    }, [settings]);

    return (
        <section className="tt-study" aria-label="Think-through settings">
            <div className="tt-study-row">
                <div>
                    <div className="tt-study-title">Help evaluate Think-through</div>
                    <p className="tt-hint">
                        If you join, each new session is randomly set to show questions or not, so we can compare. You can still turn
                        questions on or off yourself at any time, and that is recorded separately. No text you type is saved.
                    </p>
                </div>
                <button
                    className="btn-ghost"
                    onClick={() => { const next = !optedIn; setOptedIn(next); void settings.setStudyEnrollment(next); }}
                >
                    {optedIn ? "Leave" : "Join"}
                </button>
            </div>
            <div className="tt-study-row">
                <div>
                    <div className="tt-study-title">Toolbar badge</div>
                    <p className="tt-hint">Shows how many questions are waiting while this panel is closed. No sound or pop-ups.</p>
                </div>
                <button
                    className="btn-ghost"
                    onClick={() => { const next = !badge; setBadge(next); void settings.setBadgeEnabled(next); }}
                >
                    {badge ? "On" : "Off"}
                </button>
            </div>
        </section>
    );
}
