import { useEffect, useRef, useState } from 'react';
import { NowView } from '../features/now/NowView';
import { Intro } from '../features/onboarding/Intro';
import { RecordView } from '../features/record/RecordView';
import { SettingsView } from '../features/settings/SettingsView';
import { useAppearance } from '../features/settings/useAppearance';
import { ThinkThroughPanel } from '../features/think-through/ThinkThroughPanel';
import { useThinkThrough } from '../features/think-through/useThinkThrough';
import { syncContainer } from '../runtime/container';
import { useSidepanelRuntime } from '../runtime/RuntimeContext';
import { useStore } from '../runtime/Store';
import { Glide } from './Glide';
import { Mark } from './Mark';

const VIEWS = ['Now', 'Think', 'Record'] as const;
type View = (typeof VIEWS)[number] | 'Settings';

export function Shell() {
  const container = useSidepanelRuntime();
  const identity = useStore(container.identity);
  const connection = useStore(container.connection);
  const { appearance, chosen, choose } = useAppearance();

  return (
    <div className="cognis" data-appearance={appearance} data-chosen={chosen || undefined}>
      {identity.status === 'new' ? <Intro />
        : identity.status === 'ready' ? <Panel appearance={appearance} onAppearance={choose} />
        : connection === 'disconnected' && <main className="body"><Disconnected /></main>}
    </div>
  );
}

function Panel({ appearance, onAppearance }: Pick<Parameters<typeof SettingsView>[0], 'appearance' | 'onAppearance'>) {
  const { session: store, connection: connectionStore } = useSidepanelRuntime();
  const session = useStore(store);
  const connection = useStore(connectionStore);
  const [view, setView] = useState<View>('Now');
  const body = useRef<HTMLElement>(null);
  const live = session && session.status !== 'ended';
  // Lives here so an answer being written survives a change of view.
  const thinkThrough = useThinkThrough(live ? session.sessionId : undefined);
  const { state } = thinkThrough;
  const waiting = state.shown ? state.pendingCount : 0;
  useEffect(() => { body.current?.scrollTo?.(0, 0); }, [view]);

  return (
    <>
      <header className="top">
        <div className="brand"><Mark /><span>Cognis</span></div>
        <PageLabel />
        <button type="button" className="gear" aria-label="Settings" aria-pressed={view === 'Settings'}
          onClick={() => setView(view === 'Settings' ? 'Now' : 'Settings')}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 6h7M13 6h5M2 14h3M9 14h9" /><circle cx="11" cy="6" r="2" /><circle cx="7" cy="14" r="2" /></svg>
        </button>
      </header>
      <nav className="tabs" aria-label="Views">
        {VIEWS.map((name) => (
          <button key={name} type="button" data-name={name} aria-current={view === name ? 'page' : undefined} onClick={() => setView(name)}>
            <span>{name}</span>
            {name === 'Think' && waiting > 0 && <sup aria-label={`${waiting} waiting`}>{waiting}</sup>}
          </button>
        ))}
      </nav>
      <main className="body" ref={body}>
        <Glide>
          {connection === 'disconnected' ? <Disconnected /> : <PageNotice />}
          {view === 'Now' && <NowView thinkThrough={state} onOpenThink={() => setView('Think')} />}
          {view === 'Think' && <ThinkThroughPanel controller={thinkThrough} hasSession={!!live} />}
          {view === 'Record' && <RecordView />}
          {view === 'Settings' && <SettingsView appearance={appearance} onAppearance={onAppearance} onClose={() => setView('Now')} />}
        </Glide>
      </main>
    </>
  );
}

function PageLabel() {
  const { page, session: store } = useSidepanelRuntime();
  const status = useStore(page.status);
  const session = useStore(store);
  if (status.kind !== 'watching') return <span className="page-label" />;
  const watching = session?.status === 'active';
  return <span className="page-label"><i className={`dot ${watching ? 'is-live' : 'is-none'}`} />{watching ? `With ${status.label}` : status.label}</span>;
}

function PageNotice() {
  const { page } = useSidepanelRuntime();
  const status = useStore(page.status);
  if (status.kind === 'reload') {
    return (
      <aside className="notice">
        <p>This {status.label} page was open before Cognis started. Reload it once to connect.</p>
        <button type="button" className="button" onClick={() => page.reload()}>Reload page</button>
      </aside>
    );
  }
  if (status.kind === 'elsewhere') {
    return (
      <aside className="notice">
        <p>Cognis works beside a chat.</p>
        <div className="actions">
          <button type="button" className="button" onClick={() => page.open('https://chatgpt.com/')}>Open ChatGPT</button>
          <button type="button" className="button" onClick={() => page.open('https://claude.ai/')}>Open Claude</button>
        </div>
      </aside>
    );
  }
  return null;
}

function Disconnected() {
  const container = useSidepanelRuntime();
  return (
    <aside className="notice">
      <p>Cognis lost its connection. Your chat is not affected. If trying again does not help, close and reopen this panel.</p>
      <button type="button" className="button" onClick={() => void syncContainer(container)}>Try again</button>
    </aside>
  );
}
