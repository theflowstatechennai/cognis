import { useEffect, useRef } from "react";
import type { ThinkThroughCard } from "../useThinkThrough";
import type { InsertTarget } from "../../../runtime/ComposerGateway";

interface QuestionCardProps {
    card: ThinkThroughCard;
    insertTarget: InsertTarget | null;
    /** Reports whether this card is currently on screen (for the viewed dwell). */
    onVisibilityChange: (id: string, visible: boolean) => void;
    onAnswerChange: (id: string, text: string) => void;
    onSubmit: (id: string) => void;
    onSkip: (id: string) => void;
    onNotRelevant: (id: string) => void;
    onCopy: (id: string) => void;
    onRequestInsert: (id: string) => void;
    onRate: (id: string, helpful: boolean) => void;
    onClear: (id: string) => void;
}

export function QuestionCard(props: QuestionCardProps) {
    const { card, insertTarget } = props;
    const ref = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const node = ref.current;
        if (!node || typeof IntersectionObserver === "undefined") {
            props.onVisibilityChange(card.interventionId, true);
            return () => props.onVisibilityChange(card.interventionId, false);
        }
        const observer = new IntersectionObserver(
            (entries) => props.onVisibilityChange(card.interventionId, entries.some((e) => e.isIntersecting)),
            { threshold: 0.6 }
        );
        observer.observe(node);
        return () => {
            observer.disconnect();
            props.onVisibilityChange(card.interventionId, false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [card.interventionId]);

    const canSubmit = card.answer.trim().length > 0;

    return (
        <article className="tt-card" ref={ref} aria-label={`${card.label} question`}>
            <div className="tt-dimension">{card.label}</div>
            <p className="tt-question">{card.question}</p>

            {card.phase === "open" ? (
                <>
                    <textarea
                        className="tt-answer"
                        rows={3}
                        value={card.answer}
                        placeholder="Think it through here. This stays in the panel and is not saved."
                        onChange={(e) => props.onAnswerChange(card.interventionId, e.target.value)}
                        aria-label={`Your answer: ${card.label}`}
                    />
                    <div className="tt-actions">
                        <button className="btn-primary" disabled={!canSubmit} onClick={() => props.onSubmit(card.interventionId)}>
                            Done
                        </button>
                        <button className="btn-ghost" onClick={() => props.onSkip(card.interventionId)}>
                            Skip
                        </button>
                        <button className="btn-ghost" onClick={() => props.onNotRelevant(card.interventionId)}>
                            Not relevant
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <p className="tt-answered-text">{card.answer.trim()}</p>
                    <div className="tt-actions">
                        <button className="btn-ghost" onClick={() => props.onCopy(card.interventionId)}>
                            Copy
                        </button>
                        <button
                            className="btn-ghost"
                            disabled={!insertTarget?.enabled}
                            title={insertTarget?.unavailableReason ?? undefined}
                            onClick={() => props.onRequestInsert(card.interventionId)}
                        >
                            {insertTarget?.label ? `Add to my ${insertTarget.label} prompt` : "Add to my prompt"}
                        </button>
                        <button className="btn-ghost" onClick={() => props.onClear(card.interventionId)}>
                            Close
                        </button>
                    </div>
                    {insertTarget && !insertTarget.enabled && insertTarget.unavailableReason && (
                        <p className="tt-hint">{insertTarget.unavailableReason}</p>
                    )}
                    {!card.rated && (
                        <div className="tt-rate" role="group" aria-label="Was this question useful?">
                            <span className="tt-hint">Was this question useful?</span>
                            <button className="btn-ghost" onClick={() => props.onRate(card.interventionId, true)}>Yes</button>
                            <button className="btn-ghost" onClick={() => props.onRate(card.interventionId, false)}>No</button>
                        </div>
                    )}
                </>
            )}

            <p className="tt-note" aria-live="polite">{card.note ?? ""}</p>
        </article>
    );
}
