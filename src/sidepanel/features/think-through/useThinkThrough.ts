import { useCallback, useEffect, useRef, useState } from 'react';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { resolveQuestion, getDimensionLabel } from '../../../core/config/think-through-questions-loader';
import type { GapType } from '../../../core/types/gap.types';
import type { InsertTarget } from '../../runtime/ComposerGateway';

/**
 * useThinkThrough — state for the Think-through tab (ADR-025).
 *
 * Privacy (ADR-025 §6, invariants 1 and 3): the user's answers live ONLY in this
 * hook's React state. They are never put on an event, persisted, logged, or written
 * to any storage. Only the answer's LENGTH is handed to the service (which turns it
 * into a coarse bucket). Unmounting, ending the session, or closing the panel drops
 * them. Question text is resolved from the bundled bank by id, never transported.
 */

export interface ThinkThroughCard {
  readonly interventionId: string;
  readonly sessionId: string;
  readonly gapType: GapType;
  readonly questionId: string;
  readonly label: string;
  readonly question: string;
  readonly phase: 'open' | 'answered';
  /** Transient. Never leaves this hook except through the user's own Copy / Add click. */
  readonly answer: string;
  readonly rated: boolean;
  /** Short user-visible result of the last Copy / Add action. */
  readonly note: string | null;
}

export interface InsertPreview {
  readonly interventionId: string;
  readonly providerLabel: string;
  readonly text: string;
}

export interface ThinkThroughState {
  readonly cards: readonly ThinkThroughCard[];
  readonly shown: boolean;
  readonly assigned: 'on' | 'off' | 'none' | null;
  readonly override: 'enabled' | 'disabled' | null;
  readonly pendingCount: number;
  readonly insertTarget: InsertTarget | null;
  readonly insertPreview: InsertPreview | null;
}

const composeText = (c: ThinkThroughCard): string => `${c.label}: ${c.answer.trim()}`;

export function useThinkThrough(sessionId: string | undefined) {
  const { eventBus, thinkThroughService: service, thinkThroughGateway: gateway, composerGateway: composer } = useSidepanelRuntime();

  const [cards, setCards] = useState<ThinkThroughCard[]>([]);
  const [assigned, setAssigned] = useState<'on' | 'off' | 'none' | null>(null);
  const [override, setOverride] = useState<'enabled' | 'disabled' | null>(null);
  const [insertTarget, setInsertTarget] = useState<InsertTarget | null>(null);
  const [insertPreview, setInsertPreview] = useState<InsertPreview | null>(null);
  const sessionRef = useRef<string | undefined>(sessionId);
  sessionRef.current = sessionId;

  const addCard = useCallback((card: Omit<ThinkThroughCard, 'label' | 'question' | 'phase' | 'answer' | 'rated' | 'note'>) => {
    const resolved = resolveQuestion(card.questionId);
    if (!resolved) return;
    setCards((prev) =>
      prev.some((c) => c.interventionId === card.interventionId)
        ? prev
        : [...prev, { ...card, label: getDimensionLabel(card.gapType), question: resolved.text, phase: 'open', answer: '', rated: false, note: null }]
    );
  }, []);

  // Live events.
  useEffect(() => {
    const unsubs = [
      eventBus.subscribe('thinkthrough.suggested', (e) =>
        addCard({ interventionId: e.payload.interventionId, sessionId: String(e.sessionId), gapType: e.payload.gapType, questionId: e.payload.questionId })),
      // A card the user has not answered locally is removed when it is resolved elsewhere
      // (engine expiry/supersede, another panel). A locally answered card stays so the user can Copy / Add.
      eventBus.subscribe('thinkthrough.skipped', (e) => setCards((p) => p.filter((c) => c.interventionId !== e.payload.interventionId))),
      eventBus.subscribe('thinkthrough.dismissed', (e) =>
        setCards((p) => p.filter((c) => c.interventionId !== e.payload.interventionId || (c.phase === 'answered' && e.payload.reason !== 'not_relevant')))),
      eventBus.subscribe('thinkthrough.answered', (e) =>
        setCards((p) => p.filter((c) => c.interventionId !== e.payload.interventionId || c.phase === 'answered'))),
      eventBus.subscribe('thinkthrough.condition_assigned', (e) => { if (String(e.sessionId) === sessionRef.current) setAssigned(e.payload.assigned); }),
      eventBus.subscribe('thinkthrough.condition_overridden', (e) => { if (String(e.sessionId) === sessionRef.current) setOverride(e.payload.to); }),
      eventBus.subscribe('session.started', () => { setCards([]); setAssigned(null); setOverride(null); setInsertPreview(null); }),
      eventBus.subscribe('session.ended', () => { setCards([]); setAssigned(null); setOverride(null); setInsertPreview(null); }),
    ];
    return () => {
      unsubs.forEach((u) => u());
      setCards([]); // answers do not outlive the hook
    };
  }, [eventBus, addCard]);

  // Hydrate from the background read model when the panel opens or the session changes.
  useEffect(() => {
    let cancelled = false;
    if (!sessionId) return;
    void gateway.getSessionModel(sessionId).then((model) => {
      if (cancelled || !model) return;
      if (model.assigned) setAssigned(model.assigned);
      if (model.override) setOverride(model.override);
      for (const item of Object.values(model.items)) {
        if (item.status === 'pending') {
          addCard({ interventionId: item.interventionId, sessionId, gapType: item.gapType, questionId: item.questionId });
        }
      }
    });
    return () => { cancelled = true; };
  }, [gateway, sessionId, addCard]);

  // Where would "Add to my prompt" go right now?
  const refreshTarget = useCallback(() => { void composer.getInsertTarget().then(setInsertTarget).catch(() => setInsertTarget(null)); }, [composer]);
  useEffect(() => { refreshTarget(); }, [refreshTarget, cards.length]);

  const patch = useCallback((id: string, fn: (c: ThinkThroughCard) => ThinkThroughCard) =>
    setCards((p) => p.map((c) => (c.interventionId === id ? fn(c) : c))), []);

  const find = (id: string) => cards.find((c) => c.interventionId === id);

  const shown = override !== null ? override === 'enabled' : assigned !== 'off';

  return {
    state: {
      cards, shown, assigned, override,
      pendingCount: cards.filter((c) => c.phase === 'open').length,
      insertTarget, insertPreview,
    } as ThinkThroughState,

    setAnswer: (id: string, text: string) => patch(id, (c) => ({ ...c, answer: text })),

    submitAnswer: (id: string) => {
      const c = find(id);
      if (!c || c.phase !== 'open' || c.answer.trim().length === 0) return;
      // Mark answered BEFORE publishing: the event comes straight back on this bus, and the
      // 'answered' subscriber must see this card as already answered so it is kept.
      patch(id, (x) => ({ ...x, phase: 'answered' }));
      service.answered(c.sessionId, id, c.gapType, c.answer.trim().length);
    },
    skip: (id: string) => { const c = find(id); if (c) service.skipped(c.sessionId, id, c.gapType); },
    notRelevant: (id: string) => { const c = find(id); if (c) service.notRelevant(c.sessionId, id, c.gapType); },
    markViewed: (id: string) => { const c = find(id); if (c) service.markViewed(c.sessionId, id); },
    /** Removes an answered card from view (and drops its transient answer). Not an event. */
    clearCard: (id: string) => setCards((p) => p.filter((c) => c.interventionId !== id)),

    rate: (id: string, helpful: boolean) => {
      const c = find(id);
      if (!c || c.rated) return;
      service.rated(c.sessionId, id, helpful);
      patch(id, (x) => ({ ...x, rated: true }));
    },

    copy: async (id: string) => {
      const c = find(id);
      if (!c || c.phase !== 'answered') return;
      const ok = await composer.copy(composeText(c));
      service.addedToPrompt(c.sessionId, id, c.gapType, 'clipboard', ok ? 'ok' : 'failed');
      patch(id, (x) => ({ ...x, note: ok ? 'Copied. Paste it into your prompt.' : 'Could not copy.' }));
    },

    /** Step 1 of "Add to my prompt": show exactly what would be added. Nothing is inserted yet. */
    requestInsert: (id: string) => {
      const c = find(id);
      if (!c || c.phase !== 'answered' || !insertTarget?.enabled || !insertTarget.label) return;
      setInsertPreview({ interventionId: id, providerLabel: insertTarget.label, text: composeText(c) });
    },
    cancelInsert: () => setInsertPreview(null),
    /** Step 2: the user confirmed. Appends only; never submits. */
    confirmInsert: async () => {
      const p = insertPreview;
      if (!p) return;
      const c = find(p.interventionId);
      setInsertPreview(null);
      if (!c) return;
      const result = await composer.insert(p.text);
      service.addedToPrompt(c.sessionId, c.interventionId, c.gapType, 'insert', result.ok ? 'ok' : 'failed');
      patch(c.interventionId, (x) => ({
        ...x,
        note: result.ok ? `Added to your ${p.providerLabel} prompt. Review it, then send when you're ready.` : `Couldn't add it to ${p.providerLabel}. Use Copy instead.`,
      }));
    },

    setVisibility: (visible: boolean) => { if (sessionRef.current) service.setOverride(sessionRef.current, visible ? 'enabled' : 'disabled'); },
  };
}
