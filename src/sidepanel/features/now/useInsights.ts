import { useEffect, useState } from 'react';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { InsightEvents } from '../../../core/event-bus/registry';
import type { InsightReadModel } from '../../../storage/projections/builders/InsightProjectionBuilder';

export type Insights = InsightReadModel['insights'];

export function useInsights(sessionId: string | undefined): Insights {
  const { queries, eventBus } = useSidepanelRuntime();
  const [insights, setInsights] = useState<Insights>([]);
  useEffect(() => {
    let current = true;
    setInsights([]);
    if (!sessionId) return;
    const load = () => void queries.query({ type: 'QUERY_SESSION_INSIGHTS', sessionId })
      .then((r) => { if (current) setInsights(r.insights?.insights ?? []); })
      .catch(() => {}); // the rest of the session is still worth showing
    load();
    const stop = eventBus.subscribe(InsightEvents.GENERATED, (e) => { if (e.sessionId === sessionId) load(); });
    return () => { current = false; stop(); };
  }, [queries, eventBus, sessionId]);
  return insights;
}
