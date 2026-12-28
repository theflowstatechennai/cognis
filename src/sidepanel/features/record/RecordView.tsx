import { useState } from 'react';
import type { ThinkingRecordSession } from '../../../core/ipc/messages';
import { getDimensionLabel, getThinkThroughConfig } from '../../../core/config/think-through-questions-loader';
import type { GapType } from '../../../core/types/gap.types';
import { taskName } from '../../ui/tasks';
import { day, plural, spell } from '../../ui/time';
import { useThinkingRecord } from './useThinkingRecord';
import { Glide } from '../../ui/Glide';

const COLUMNS = 12;
const LIST_LENGTH = 6;

export function RecordView() {
  const { sessions, failed, reload } = useThinkingRecord();
  const [showAll, setShowAll] = useState(false);

  if (failed) {
    return <Glide className="stack"><section><h1>Your record did not load</h1><p>Nothing is lost. Try again in a moment.</p>
      <div className="actions"><button type="button" className="button" onClick={reload}>Try again</button></div></section></Glide>;
  }
  if (!sessions) return null;
  if (sessions.length === 0) {
    return <Glide className="stack"><section><h1>Nothing here yet</h1>
      <p>Write a prompt with Cognis open and your first session appears here: what came up, and what you thought through.</p></section></Glide>;
  }

  const asked = sessions.reduce((n, s) => n + s.questionsAsked, 0);
  const answered = sessions.reduce((n, s) => n + s.questionsAnswered, 0);
  const newestFirst = [...sessions].reverse();
  const listed = showAll ? newestFirst : newestFirst.slice(0, LIST_LENGTH);

  return (
    <Glide className="stack">
      <section>
        {asked > 0
          ? <h1>You thought through <b>{answered}</b> of {plural(asked, 'question')}</h1>
          : <h1>No questions yet, in {plural(sessions.length, 'session')}</h1>}
      </section>

      <section>
        <h2>What your prompts leave out</h2>
        <GapGrid sessions={sessions.slice(-COLUMNS)} />
      </section>

      <TimeByTask sessions={sessions} />

      <section>
        <h2>Sessions</h2>
        <ol className="sessions">
          {listed.map((s) => (
            <li key={s.sessionId}>
              <span>{taskName(s.taskId)}</span>
              <span>{day(s.startTime)}</span>
              <span>{s.endTime === null ? 'Running now' : spell(s.durationMs)}, {plural(s.promptCount, 'prompt')}</span>
              <span>{s.questionsAsked > 0 && `${s.questionsAnswered} of ${s.questionsAsked} thought through`}</span>
            </li>
          ))}
        </ol>
        {sessions.length > LIST_LENGTH && (
          <button type="button" className="text-button" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${sessions.length}`}
          </button>
        )}
      </section>
    </Glide>
  );
}

/** One row per kind of gap, one column per session, newest on the right. */
function GapGrid({ sessions }: { sessions: readonly ThinkingRecordSession[] }) {
  const count = (type: GapType) => sessions.filter((s) => s.gaps[type]?.cameUp).length;
  const types = (Object.keys(getThinkThroughConfig().dimensions) as GapType[]).sort((a, b) => count(b) - count(a));
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="grid" onPointerLeave={() => setNote(null)}>
      <table>
        <caption className="sr-only">Which kinds of gap came up in your last {plural(sessions.length, 'session')}</caption>
        <tbody>
          {types.map((type) => (
            <tr key={type}>
              <th scope="row">{getDimensionLabel(type)}</th>
              {sessions.map((s) => {
                const gap = s.gaps[type];
                const kind = !gap?.cameUp ? 'none' : gap.answered > 0 ? 'answered' : 'open';
                const words = { none: 'did not come up', open: 'came up', answered: 'came up, and you thought it through' }[kind];
                const text = `${getDimensionLabel(type)} ${words}. ${day(s.startTime)}, ${taskName(s.taskId).toLowerCase()}.`;
                return <td key={s.sessionId} onPointerEnter={() => setNote(text)}><i className={`dot is-${kind}`} /><span className="sr-only">{text}</span></td>;
              })}
              <td className="count">{count(type)}<span className="sr-only"> of {sessions.length}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="grid-note">
        {note ?? <><span><i className="dot is-open" />Came up</span><span><i className="dot is-answered" />Thought through</span></>}
      </p>
      <p className="note">{sessions.length > 1 && `Your last ${sessions.length} sessions, newest on the right. `}Cognis guesses from wording, so it is sometimes wrong.</p>
    </div>
  );
}

function TimeByTask({ sessions }: { sessions: readonly ThinkingRecordSession[] }) {
  const totals = new Map<string, number>();
  for (const s of sessions) if (s.taskId) totals.set(s.taskId, (totals.get(s.taskId) ?? 0) + s.durationMs);
  const rows = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (rows.length === 0) return null;
  const most = Math.max(1, rows[0][1]);
  return (
    <section>
      <h2>Where your time went</h2>
      <ul className="bars">
        {rows.map(([taskId, ms]) => (
          <li key={taskId}>
            <span>{taskName(taskId)}</span><span>{spell(ms)}</span>
            <i style={{ width: `${Math.max(1, (ms / most) * 100)}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}
