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
        <article className={`question is-${card.phase}`} ref={ref} aria-label={`${card.label} question`}>
            <p className="note">{card.label}</p>
            <h1 key={card.phase}>{card.question}</h1>

            {card.phase === "open" ? (
                <>
                    <textarea
                        className="field"
                        rows={3}
                        value={card.answer}
                        placeholder="In your own words"
                        onChange={(e) => props.onAnswerChange(card.interventionId, e.target.value)}
                        aria-label={`Your answer: ${card.label}`}
                    />
                    <div className="actions">
                        <button type="button" className="button is-primary" disabled={!canSubmit} onClick={() => props.onSubmit(card.interventionId)}>
                            Done
                        </button>
                        <button type="button" className="text-button" onClick={() => props.onSkip(card.interventionId)}>Skip</button>
                        <button type="button" className="text-button" onClick={() => props.onNotRelevant(card.interventionId)}>Not relevant</button>
                    </div>
                </>
            ) : (
                <>
                    <blockquote>{card.answer.trim()}</blockquote>
                    <div className="actions">
                        <button type="button" className="button is-primary" onClick={() => props.onCopy(card.interventionId)}>Copy</button>
                        {insertTarget?.enabled && (
                            <button type="button" className="button" onClick={() => props.onRequestInsert(card.interventionId)}>
                                {`Add to my ${insertTarget.label} prompt`}
                            </button>
                        )}
                        <button type="button" className="text-button" onClick={() => props.onClear(card.interventionId)}>Close</button>
                    </div>
                    {!card.rated && (
                        <div className="rate" role="group" aria-label="Was this question useful?">
                            <span>Was this question useful?</span>
                            <button type="button" className="text-button" onClick={() => props.onRate(card.interventionId, true)}>Yes</button>
                            <button type="button" className="text-button" onClick={() => props.onRate(card.interventionId, false)}>No</button>
                        </div>
                    )}
                </>
            )}
            <p className="note" role="status">{card.note && <span key={card.note} className="fade">{card.note}</span>}</p>
        </article>
    );
}
