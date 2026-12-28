import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import './preview.css';
import { BackgroundServices } from '../../background/BackgroundServices';
import { ContentRuntime } from '../../content/ContentRuntime';
import { ConsoleErrorReporter } from '../../core/error/ConsoleErrorReporter';
import { EventBus } from '../../core/event-bus/EventBus';
import { BridgeStatus } from '../../core/event-bus/ExtensionEventBridge';
import { App } from '../../sidepanel/app';
import { ChromeComposerGateway } from '../../sidepanel/runtime/ComposerGateway';
import { createContainer, syncContainer } from '../../sidepanel/runtime/container';
import { PageStatus } from '../../sidepanel/runtime/PageMonitor';
import { Store } from '../../sidepanel/runtime/Store';
import { CognisDatabase } from '../../storage/indexeddb/CognisDatabase';
import { migrations } from '../../storage/migrations';
import { LocalStorageKeyValueStore } from './LocalStorageKeyValueStore';
import { PracticeChat } from './PracticeChat';
import { addSampleSessions } from './sampleSessions';

/*
 * Cognis in an ordinary page: the same panel, engines, storage and page adapter as the
 * extension, sharing one event bus because there is only one context here. Only what needs
 * Chrome is replaced. Its data is kept in its own database, apart from the extension's.
 */
const errorReporter = new ConsoleErrorReporter();
const eventBus = new EventBus(errorReporter);
const settings = new LocalStorageKeyValueStore();
const db = new CognisDatabase(migrations, 'cognis_web_preview');

const WIDTHS = [320, 400, 520];
const WIDTH_KEY = 'cognis.preview.width';

function Preview({ panel }: { panel: React.ReactNode }) {
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 400);
  const [busy, setBusy] = useState(false);
  const choose = (next: number) => { localStorage.setItem(WIDTH_KEY, String(next)); setWidth(next); };
  const run = async (work: () => Promise<void>) => { setBusy(true); await work(); location.reload(); };
  return (
    <div className="preview" style={{ '--panel': `${width}px` } as React.CSSProperties}>
      <div className="preview-page">
        <div className="preview-bar">
          <span>Panel width</span>
          {WIDTHS.map((w) => <button key={w} type="button" aria-pressed={w === width} onClick={() => choose(w)}>{w}</button>)}
          <span className="preview-gap" />
          <button type="button" disabled={busy} onClick={() => void run(() => addSampleSessions(db, errorReporter))}>Add sample history</button>
          <button type="button" disabled={busy} onClick={() => void run(async () => { await services.query({ type: 'DATA_CLEAR' }); localStorage.clear(); })}>Start as a new user</button>
        </div>
        <PracticeChat />
      </div>
      <div className="preview-panel">{panel}</div>
    </div>
  );
}

await db.open();
const services = new BackgroundServices({ eventBus, db, settings, errorReporter });
const clipboard = new ChromeComposerGateway();
const container = createContainer({
  eventBus,
  queries: services,
  settings,
  connection: new Store<BridgeStatus>('connected'),
  page: {
    status: new Store<PageStatus>({ kind: 'watching', label: 'Practice chat' }),
    reload: () => location.reload(),
    open: (url) => { window.open(url, '_blank', 'noopener'); },
  },
  composerGateway: {
    copy: (text) => clipboard.copy(text),
    getInsertTarget: async () => ({ provider: null, label: null, enabled: false, unavailableReason: null }),
    insert: async () => ({ ok: false, reason: 'disabled' }),
  },
});

flushSync(() => createRoot(document.getElementById('preview')!).render(
  <StrictMode><Preview panel={<App container={container} />} /></StrictMode>
));
await syncContainer(container);
await new ContentRuntime({ eventBus, queries: services, settings, url: 'https://chatgpt.com/' }).start();
