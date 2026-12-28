import type { StateLabel } from '../../../core/types/state.types';
import type { SessionReadModel } from '../../../storage/projections/builders/SessionProjectionBuilder';

export type KnownState = Exclude<StateLabel, 'unknown'>;

export const STATE_WORDS: Record<StateLabel, { name: string; why: string }> = {
  stretch: { name: 'Stretching', why: 'You stop to think, then write at your usual pace.' },
  coasting: { name: 'Coasting', why: 'You are writing faster than usual and changing little.' },
  overload: { name: 'Overloaded', why: 'You are writing slower than usual and deleting a lot.' },
  unknown: { name: 'Settling in', why: 'Cognis needs about half a minute of writing to learn your pace.' },
};

export interface StateSpan { readonly state: StateLabel; readonly from: number; readonly to: number }

/** The session as a run of states, from its start to now. Before the first change nothing is known. */
export function stateSpans(session: SessionReadModel, now: number): StateSpan[] {
  const end = session.endTime ?? session.pausedAt ?? now;
  const changes = [{ at: session.startTime, state: 'unknown' as StateLabel }, ...(session.stateChanges ?? [])];
  return changes
    .map((c, i) => ({ state: c.state, from: c.at, to: Math.max(c.at, changes[i + 1]?.at ?? end) }))
    .filter((s) => s.to > s.from);
}

export function stateNow(session: SessionReadModel): StateLabel {
  return session.stateChanges?.slice(-1)[0]?.state ?? 'unknown';
}
