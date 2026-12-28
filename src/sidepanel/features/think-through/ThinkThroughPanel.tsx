import { useEffect, useMemo, useRef } from "react";
import { QuestionCard } from "./components/QuestionCard";
import { ViewDwellTracker } from "./ViewDwellTracker";
import { getThinkThroughSettings } from "../../../core/config/think-through-questions-loader";
import type { useThinkThrough } from "./useThinkThrough";
import { Glide } from "../../ui/Glide";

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
        <Glide className="stack">
            {hasSession && (
                <section className="think-head">
                    <p className="note">Your answers stay in this panel and are not saved.</p>
                    <button type="button" className="text-button" onClick={() => controller.setVisibility(!state.shown)}>
                        {state.shown ? "Hide questions" : "Show questions"}
                    </button>
                </section>
            )}

            {!hasSession && (
                <section>
                    <h1>Questions come with a session</h1>
                    <p>Start writing in your chat, or choose a task in Now.</p>
                </section>
            )}

            {hasSession && !state.shown && (
                <section>
                    <h1>Questions are hidden for this session</h1>
                    <p>Cognis keeps the rest of your record as usual.</p>
                </section>
            )}

            {hasSession && state.shown && state.cards.length === 0 && (
                <section>
                    <h1>No questions right now</h1>
                    <p>They appear when you pause while writing a prompt and something may be missing.</p>
                </section>
            )}

            {state.shown && [...open, ...done].map((card) => (
                <QuestionCard
                    key={card.interventionId}
                    card={card}
                    insertTarget={state.insertTarget}
                    onVisibilityChange={(id, v) => { if (card.phase === "open") tracker.setCardVisible(id, v); }}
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

            {state.insertPreview && (
                <div className="confirm" role="dialog" aria-label="Confirm adding text to your prompt">
                    <h3>Add this to your {state.insertPreview.providerLabel} prompt?</h3>
                    <blockquote>{state.insertPreview.text}</blockquote>
                    <p className="note">It is added to the end of what you have already written. It is not sent. You press send yourself.</p>
                    <div className="actions">
                        <button type="button" className="button is-primary" onClick={() => void controller.confirmInsert()}>Add it</button>
                        <button type="button" className="button" onClick={controller.cancelInsert}>Cancel</button>
                    </div>
                </div>
            )}
        </Glide>
    );
}
