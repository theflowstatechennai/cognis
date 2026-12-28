/**
 * Panel honesty selftest: the session views show nothing that was not measured, and the
 * enrichment switch in the settings menu works. Renders the real components.
 *
 *   npx tsx src/sidepanel/features/surface-b/components/HonestPanel.selftest.ts
 */
import { newContainer } from '../../../../tests/helpers/installJsdomGlobals';
import { createElement, act, ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { EventBus } from '../../../../core/event-bus/EventBus';
import { InMemoryKeyValueStore } from '../../../../shared/KeyValueStore';
import { SidepanelRuntimeProvider } from '../../../runtime/RuntimeContext';
import { KeyValueEnrichmentSettings } from '../../../runtime/EnrichmentSettings';
import { SessionState } from '../../session/types';
import { CurrentState } from './CurrentState';
import { Header } from './Header';
import { SessionMetrics } from './SessionMetrics';
import { SessionReview } from './SessionReview';

let failed = 0, passed = 0;
function ok(condition: boolean, label: string): void {
  if (condition) passed++; else { failed++; console.error(`FAIL ${label}`); }
}

const settings = new KeyValueEnrichmentSettings(new InMemoryKeyValueStore());
const container: any = {
  eventBus: new EventBus({ report: () => {} }), enrichmentSettings: settings,
  runtimeState: { activeSession: null, isStreaming: false, platform: 'ChatGPT', connectionStatus: 'connected', identityStatus: 'onboarded' },
};

async function render(child: ReactElement): Promise<HTMLElement> {
  const el = newContainer();
  await act(async () => { createRoot(el).render(createElement(SidepanelRuntimeProvider, { container, children: child })); });
  return el;
}

async function run(): Promise<void> {
  const session: any = { id: 's1', taskId: 't', status: SessionState.SESSION_ACTIVE, startedAt: new Date(), sessionNumber: 1 };
  const insights: any = { insights: [{ id: 'i1', summary: 'A real observation', generatedAt: 1 }] };
  const views = [
    ['metrics', createElement(SessionMetrics, { session })],
    ['active state', createElement(CurrentState, { sessionState: SessionState.SESSION_ACTIVE, isStreaming: false })],
    ['review, no insights', createElement(SessionReview, { session, insightsModel: null })],
    ['review, one insight', createElement(SessionReview, { session, insightsModel: insights })],
  ] as const;
  for (const [name, view] of views) {
    const el = await render(view);
    const text = el.textContent ?? '';
    ok(text.length > 0, `${name} renders`);
    ok(!/stretch|coasting|overload|focus|revision|trajectory|intervention|steadily|%/i.test(text), `${name} makes no unmeasured claim: ${text}`);
    ok(!el.querySelector('.metric-bar-fill'), `${name} draws no invented bar`);
  }
  ok(((await render(views[3][1])).textContent ?? '').includes('A real observation'), 'real insights are still shown');

  const header = await render(createElement(Header, { connectionStatus: 'connected', sessionState: SessionState.IDLE, isStreaming: false }));
  await act(async () => { (header.querySelector('.settings-trigger') as HTMLElement).click(); });
  const toggle = () => header.querySelector('[role="switch"]') as HTMLElement;
  ok(toggle().getAttribute('aria-checked') === 'false', 'enrichment starts off');
  await act(async () => { toggle().click(); });
  ok(toggle().getAttribute('aria-checked') === 'true' && (await settings.getEnabled()), 'one click turns it on and saves it');
  await act(async () => { toggle().click(); });
  ok(toggle().getAttribute('aria-checked') === 'false' && !(await settings.getEnabled()), 'another click turns it off');
}

run().then(() => {
  console.log(`[HonestPanel self-test] passed=${passed} failed=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => { console.error(err); process.exit(1); });
