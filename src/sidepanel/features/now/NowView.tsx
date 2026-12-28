import { useState } from 'react';
import type { SessionReadModel } from '../../../storage/projections/builders/SessionProjectionBuilder';
import { sessionElapsedMs } from '../../../storage/projections/builders/SessionProjectionBuilder';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { useStore } from '../../runtime/Store';
import { taskParts, taskProfile } from '../../ui/tasks';
import { clock } from '../../ui/time';
import { useNow } from '../../ui/useNow';
import type { ThinkThroughState } from '../think-through/useThinkThrough';
import { answerChecks } from './answerChecks';
import { BrainFigure } from './BrainFigure';
import { SessionReview } from './SessionReview';
import { StateRibbon } from './StateRibbon';
import { stateNow, stateSpans, STATE_WORDS } from './states';
import { TaskPicker } from './TaskPicker';
import { useInsights } from './useInsights';
import { Glide } from '../../ui/Glide';

export function NowView({ thinkThrough, onOpenThink }: { thinkThrough: ThinkThroughState; onOpenThink: () => void }) {
  const { session: store } = useSidepanelRuntime();
  const session = useStore(store);
  const [picking, setPicking] = useState(false);
  const pick = (taskId: string) => { setPicking(false); store.start(taskId); };

  if (session?.status === 'ended' && !picking) {
    return <SessionReview session={session} onAgain={() => setPicking(true)} onClose={() => store.close()} />;
  }
  if (!session || picking) return <TaskPicker onPick={pick} onCancel={picking ? () => setPicking(false) : undefined} />;
  return <LiveSession session={session} thinkThrough={thinkThrough} onOpenThink={onOpenThink} onName={() => setPicking(true)} />;
}

function LiveSession({ session, thinkThrough, onOpenThink, onName }: {
  session: SessionReadModel; thinkThrough: ThinkThroughState; onOpenThink: () => void; onName: () => void;
}) {
  const { session: store, answer: answerStore } = useSidepanelRuntime();
  const answer = useStore(answerStore);
  const insights = useInsights(session.sessionId);
  const paused = session.status === 'paused';
  const now = useNow(!paused);
  const task = taskParts(session.taskId);
  const profile = taskProfile(session.taskId);
  const state = stateNow(session);
  const waiting = thinkThrough.shown ? thinkThrough.cards.find((c) => c.phase === 'open') : undefined;
  const checks = answer.flags ? answerChecks(answer.flags) : null;

  return (
    <Glide className="stack">
      <section className="session-head">
        <h1>{task ? <>{task.skill}{task.detail && <em>{task.detail.toLowerCase()}</em>}</> : 'Unnamed session'}</h1>
        <div className="session-bar">
          <span className="timer" role="timer" aria-label="Time in this session">{clock(sessionElapsedMs(session, now))}</span>
          <div className="actions">
            {paused
              ? <button type="button" className="button" onClick={() => store.resume()}>Resume</button>
              : <button type="button" className="button" onClick={() => store.pause()}>Pause</button>}
            <button type="button" className="button" onClick={() => store.end()}>End</button>
          </div>
        </div>
        {paused && (
          <p className="note">{session.pauseReason === 'explicit' ? 'Paused. Cognis is not watching the page.' : 'Paused while the chat is out of view.'}</p>
        )}
        {!task && (
          <p>Name what you are doing to keep it in your record. <button type="button" className="text-button" onClick={onName}>Choose a task</button></p>
        )}
      </section>

      {waiting && (
        <section>
          <h2>{thinkThrough.pendingCount === 1 ? 'A question for you' : `${thinkThrough.pendingCount} questions for you`}</h2>
          <button type="button" className="waiting" onClick={onOpenThink}>
            <q>{waiting.question}</q>
            <span>Think it through</span>
          </button>
        </section>
      )}

      <section>
        <h2>Your pace</h2>
        <p key={state} className={`state-name ink-${state} fade`}>{STATE_WORDS[state].name}</p>
        <p key={`${state}-why`} className="fade">{STATE_WORDS[state].why}</p>
        <StateRibbon spans={stateSpans(session, now)} />
        <p className="note">An estimate from how you type, not a measurement.</p>
      </section>

      {(answer.writing || checks) && (
        <section aria-live="polite">
          <h2>The last answer</h2>
          {answer.writing || !checks ? <p>Being written…</p>
            : checks.length === 0 ? <p>Nothing in its wording stands out. Check the facts that matter to you.</p>
            : <ul className="checks">{checks.map((c) => <li key={c}>{c}</li>)}</ul>}
          {!answer.writing && <p className="note">From its wording only. Cognis cannot tell whether it is true.</p>}
        </section>
      )}

      {insights.length > 0 && (
        <section>
          <h2>Noticed over time</h2>
          {insights.map((i) => <div key={i.id} className="insight"><h3>{i.title}</h3><p>{i.summary}</p></div>)}
        </section>
      )}

      {profile && (
        <section>
          <h2>What this work leans on</h2>
          <BrainFigure profile={profile} />
          <p className="note">What is expected for this kind of task. It is the same for everyone and is not read from you.</p>
        </section>
      )}
    </Glide>
  );
}
