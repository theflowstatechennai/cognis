import { useEffect, useMemo, useRef } from "react";
import { QuestionCard } from "./components/QuestionCard";
import { StudyCard } from "./components/StudyCard";
import { ViewDwellTracker } from "./ViewDwellTracker";
import { getThinkThroughSettings } from "../../../core/config/think-through-questions-loader";
import type { useThinkThrough } from "./useThinkThrough";

type ThinkThroughController = ReturnType<typeof useThinkThrough>;

interface ThinkThroughPanelProps {
    controller: ThinkThroughController;
    hasSession: boolean;
}

/**
 * Think-through tab (ADR-025): fixed, local questions about the dimensions your task
 * may be missing. Nothing is sent to an AI, and nothing you type here is saved.
 */
export function ThinkThroughPanel({ controller, hasSession }: ThinkThroughPanelProps) {
    const { state } = controller;
    const dwellMs = getThinkThroughSettings().minViewDwellMs;

    // The tracker outlives renders; read the latest controller when it fires.
    const controllerRef = useRef(controller);
    controllerRef.current = controller;

    const tracker = useMemo(
        () => new ViewDwellTracker(dwellMs, (id) => controllerRef.current.markViewed(id)),
        [dwellMs]
    );

    useEffect(() => {
        const sync = () => tracker.setPanelVisible(document.visibilityState === "visible");
        sync();
        document.addEventListener("visibilitychange", sync);
        return () => {
            document.removeEventListener("visibilitychange", sync);
            tracker.dispose();
        };
    }, [tracker]);

    const open = state.cards.filter((c) => c.phase === "open");
    const done = state.cards.filter((c) => c.phase === "answered");

    return (
        <div className="tt-root">
            <header className="tt-header">
                <div>
                    <h2 className="tt-title">Think-through</h2>
                    <p className="tt-hint">Questions about what your task might be missing. Answer in your own words.</p>
                </div>
                <button
                    className="btn-ghost"
                    onClick={() => controller.setVisibility(!state.shown)}
                    disabled={!hasSession}
                    aria-pressed={state.shown}
                >
                    {state.shown ? "Hide questions" : "Show questions"}
                </button>
            </header>

            {!hasSession && <p className="tt-hint">Start a session to get questions while you write prompts.</p>}

            {hasSession && !state.shown && (
                <p className="tt-hint">Questions are hidden for this session. You can show them at any time.</p>
            )}

            {hasSession && state.shown && state.cards.length === 0 && (
                <p className="tt-hint">
                    No questions right now. They appear when you pause while writing a prompt and something may be missing.
                </p>
            )}

            {state.shown && open.map((card) => (
                <QuestionCard
                    key={card.interventionId}
                    card={card}
                    insertTarget={state.insertTarget}
                    onVisibilityChange={(id, v) => tracker.setCardVisible(id, v)}
                    onAnswerChange={controller.setAnswer}
                    onSubmit={(id) => { tracker.forget(id); controller.submitAnswer(id); }}
                    onSkip={(id) => { tracker.forget(id); controller.skip(id); }}
                    onNotRelevant={(id) => { tracker.forget(id); controller.notRelevant(id); }}
                    onCopy={controller.copy}
                    onRequestInsert={controller.requestInsert}
                    onRate={controller.rate}
                    onClear={controller.clearCard}
                />
            ))}

            {state.shown && done.map((card) => (
                <QuestionCard
                    key={card.interventionId}
                    card={card}
                    insertTarget={state.insertTarget}
                    onVisibilityChange={() => undefined}
                    onAnswerChange={controller.setAnswer}
                    onSubmit={controller.submitAnswer}
                    onSkip={controller.skip}
                    onNotRelevant={controller.notRelevant}
                    onCopy={controller.copy}
                    onRequestInsert={controller.requestInsert}
                    onRate={controller.rate}
                    onClear={controller.clearCard}
                />
            ))}

            {state.insertPreview && (
                <div className="tt-confirm" role="dialog" aria-label="Confirm adding text to your prompt">
                    <div className="tt-study-title">Add this to your {state.insertPreview.providerLabel} prompt?</div>
                    <p className="tt-confirm-text">{state.insertPreview.text}</p>
                    <p className="tt-hint">It is added to the end of what you have already written. It is not sent. You press send yourself.</p>
                    <div className="tt-actions">
                        <button className="btn-primary" onClick={() => void controller.confirmInsert()}>Add</button>
                        <button className="btn-ghost" onClick={controller.cancelInsert}>Cancel</button>
                    </div>
                </div>
            )}

            <StudyCard />
        </div>
    );
}
