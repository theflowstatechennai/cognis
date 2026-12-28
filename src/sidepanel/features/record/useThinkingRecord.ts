import { useCallback, useEffect, useState } from 'react';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { SessionEvents, ThinkThroughEvents } from '../../../core/event-bus/registry';
import type { ThinkingRecordSession } from '../../../core/ipc/messages';

/** Null while loading. Reloads when a session starts or ends, or a question is asked or answered. */
export function useThinkingRecord(): { sessions: readonly ThinkingRecordSession[] | null; failed: boolean; reload: () => void } {
  const { queries, eventBus } = useSidepanelRuntime();
  const [sessions, setSessions] = useState<readonly ThinkingRecordSession[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    void queries.query({ type: 'QUERY_THINKING_RECORD' })
      .then((r) => { setSessions(r.sessions); setFailed(false); })
      .catch(() => setFailed(true));
  }, [queries]);

  useEffect(() => {
    reload();
    const stops = [SessionEvents.STARTED, SessionEvents.ENDED, ThinkThroughEvents.SUGGESTED, ThinkThroughEvents.ANSWERED]
      .map((type) => eventBus.subscribe(type, reload));
    return () => stops.forEach((stop) => stop());
  }, [eventBus, reload]);

  return { sessions, failed, reload };
}
