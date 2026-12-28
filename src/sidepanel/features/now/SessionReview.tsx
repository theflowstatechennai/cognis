import type { SessionReadModel } from '../../../storage/projections/builders/SessionProjectionBuilder';
import { sessionElapsedMs } from '../../../storage/projections/builders/SessionProjectionBuilder';
import { getDimensionLabel } from '../../../core/config/think-through-questions-loader';
import type { GapType } from '../../../core/types/gap.types';
import { taskName } from '../../ui/tasks';
import { plural, spell } from '../../ui/time';
import { useThinkingRecord } from '../record/useThinkingRecord';
import { StateRibbon } from './StateRibbon';
import { stateSpans } from './states';
import { Glide } from '../../ui/Glide';

export function SessionReview({ session, onAgain, onClose }: { session: SessionReadModel; onAgain: () => void; onClose: () => void }) {
  const { sessions } = useThinkingRecord();
  const record = sessions?.find((s) => s.sessionId === session.sessionId);
  const cameUp = (Object.entries(record?.gaps ?? {}) as Array<[GapType, { cameUp: boolean; answered: number }]>).filter(([, g]) => g.cameUp);
  const spans = stateSpans(session, session.endTime ?? 0);

  return (
    <Glide className="stack">
      <section className="session-head">
        <h1>{taskName(session.taskId)}</h1>
        <p className="lead is-sentence">{spell(sessionElapsedMs(session, session.endTime ?? 0))}, {plural(session.promptCount ?? 0, 'prompt')}.</p>
        <div className="actions">
          <button type="button" className="button is-primary" onClick={onAgain}>Start another</button>
          <button type="button" className="button" onClick={onClose}>Close</button>
        </div>
      </section>

      {record && (
        <section>
          <h2>What you thought through</h2>
          {record.questionsAsked === 0
            ? <p>No questions came up in this session.</p>
            : <p className="lead">{record.questionsAnswered} of {plural(record.questionsAsked, 'question')}.</p>}
          {cameUp.length > 0 && (
            <ul className="came-up">
              {cameUp.map(([type, g]) => (
                <li key={type}><i className={`dot ${g.answered > 0 ? 'is-answered' : 'is-open'}`} />{getDimensionLabel(type)}<span>{g.answered > 0 ? 'thought through' : 'came up'}</span></li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(session.stateChanges?.length ?? 0) > 0 && (
        <section>
          <h2>Your pace</h2>
          <StateRibbon spans={spans} />
          <p className="note">An estimate from how you type, not a measurement.</p>
        </section>
      )}
    </Glide>
  );
}
