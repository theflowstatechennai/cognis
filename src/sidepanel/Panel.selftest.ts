/**
 * The whole panel, driven by clicks, on the real background, page runtime and storage.
 * Only Chrome is missing. It does not prove layout; that needs a browser.
 *   npx tsx src/sidepanel/Panel.selftest.ts
 */
import 'fake-indexeddb/auto';
import { dom, newContainer } from '../tests/helpers/installJsdomGlobals';
import '../tests/helpers/stubAssets';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { BackgroundServices } from '../background/BackgroundServices';
import { EventBus } from '../core/event-bus/EventBus';
import { createDomainEvent } from '../core/event-bus/createDomainEvent';
import { toSessionId } from '../core/types/session.types';
import { ENRICHMENT_STORAGE_KEYS, InMemoryKeyValueStore } from '../shared/KeyValueStore';
import { CognisDatabase } from '../storage/indexeddb/CognisDatabase';
import { migrations } from '../storage/migrations';
import { Checker } from '../tests/helpers/Checker';
import { createContainer, syncContainer } from './runtime/container';
import { PageStatus } from './runtime/PageMonitor';
import { SidepanelRuntimeProvider } from './runtime/RuntimeContext';
import { Store } from './runtime/Store';
import { Shell } from './ui/Shell';

async function main(): Promise<void> {
  const c = new Checker('Panel');
  console.log = () => {};
  const print = console.info;
  const errorReporter = { report: (...e: unknown[]) => c.ok(false, `no error is reported (${e.map(String).join(' ')})`) } as any;
  const eventBus = new EventBus(errorReporter);
  const settings = new InMemoryKeyValueStore();
  const db = new CognisDatabase(migrations, 'panel-test');
  await db.open();
  const services = new BackgroundServices({ eventBus, db, settings, errorReporter });
  const page = new Store<PageStatus>({ kind: 'elsewhere' });
  const connection = new Store<any>('connected');
  const opened: string[] = [];
  let reloads = 0;
  const container = createContainer({
    eventBus, queries: services, settings, connection,
    page: { status: page, reload: () => { reloads++; }, open: (url) => opened.push(url) },
    composerGateway: { copy: async () => true, getInsertTarget: async () => ({ provider: null, label: null, enabled: false, unavailableReason: null }), insert: async () => ({ ok: false, reason: 'disabled' }) },
  });
  const mount = newContainer();
  const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const text = () => mount.textContent ?? '';
  const button = (name: string) => [...mount.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(name));
  const click = async (name: string) => {
    const b = button(name);
    c.ok(b, `there is a "${name}" button`);
    await act(async () => { b?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    await settle();
  };
  const publish = async (type: any, payload: any) => {
    const id = container.session.get()!.sessionId;
    await act(async () => { eventBus.publish(type, createDomainEvent(type, toSessionId(id), 'test', payload) as any); });
    await settle();
  };

  await act(async () => {
    createRoot(mount).render(createElement(SidepanelRuntimeProvider, { container, children: createElement(Shell) }));
    await syncContainer(container);
  });
  await settle();

  // First run
  await click('Begin');
  c.ok(text().includes('What do you do?'), 'the first question about the user');
  await click('Student');
  await click('Skip the rest');
  await settle();
  c.equal((await services.query({ type: 'QUERY_IDENTITY_PROFILE' })).onboarding?.answer1, 'Student', 'an answer given before skipping is kept');

  // Where the panel is
  c.ok(text().includes('Cognis works beside a chat'), 'away from a chat it says so');
  await click('Open Claude');
  c.equal(opened, ['https://claude.ai/'], 'and opens one');
  await act(async () => page.set({ kind: 'reload', label: 'ChatGPT' }));
  await click('Reload page');
  c.equal(reloads, 1, 'a page opened before Cognis can be reloaded');
  await act(async () => page.set({ kind: 'watching', label: 'ChatGPT' }));

  // A session
  await click('Coding');
  c.equal(container.session.get()?.taskId, 'coding', 'choosing a task starts the session');
  c.ok(text().includes('Settling in'), 'no pace is claimed before there is evidence');
  c.ok(!/focus|score|%|automatic/i.test(text()), 'nothing unmeasured is shown');
  await publish('prompt.typed', { textLength: 30, wordCount: 6, revisionDepth: 0 });
  await publish('state.changed', { previousState: 'unknown', currentState: 'overload', confidence: 0.8 });
  c.ok(text().includes('Overloaded') && text().includes('An estimate from how you type'), 'an estimated pace is shown as an estimate');
  await publish('gap.detected', { gapType: 'audience', confidence: 0.9 });
  await publish('thinkthrough.suggested', { interventionId: 'q', gapType: 'audience', questionId: 'audience.1' });
  c.ok(text().includes('A question for you'), 'a waiting question is announced');
  await publish('response.started', { promptHash: 'h' });
  c.ok(text().includes('Being written'), 'an answer in progress is noticed');

  await click('Pause');
  c.ok(text().includes('not watching the page'), 'pausing says what it does');
  await click('Resume');
  await click('Think');
  await click('Not relevant');
  c.ok(text().includes('No questions right now'), 'a dismissed question is gone');

  // Settings
  await click('Settings');
  const toggle = mount.querySelector('[role=switch]') as unknown as HTMLElement;
  c.equal(toggle.getAttribute('aria-checked'), 'false', 'adding to prompts is off to begin with');
  await act(async () => { toggle.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  c.equal(await settings.get(ENRICHMENT_STORAGE_KEYS.enabled), true, 'and the switch turns it on');
  await click('Dark');
  c.equal(mount.querySelector('.cognis')?.getAttribute('data-appearance'), 'dark', 'appearance applies at once');

  // The end, and the record
  await click('Now');
  await click('End');
  await settle();
  c.ok(text().includes('0 of 1 question') && text().includes('came up'), 'the review shows what came up');
  await click('Close');
  c.ok(text().includes('What are you working on?'), 'then the panel is ready for another');
  await click('Record');
  c.ok(text().includes('You thought through 0 of 1 question') && text().includes('Coding'), 'the session is in the record');

  await act(async () => connection.set('disconnected'));
  c.ok(text().includes('lost its connection'), 'a dead link is said out loud');
  await click('Try again');
  c.ok(!text().includes('lost its connection'), 'and can be retried');

  await click('Settings');
  await click('Delete everything');
  c.ok(text().includes('cannot be undone'), 'deleting asks first');
  await click('Keep it');
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions.length, 1, 'keeping it deletes nothing');
  await click('Delete everything');
  await click('Delete everything');
  await settle();
  c.equal((await services.query({ type: 'QUERY_THINKING_RECORD' })).sessions.length, 0, 'deleting deletes');
  c.ok(button('Begin'), 'and the panel starts from the beginning');

  console.log = print;
  c.finish();
}

main().catch((error) => { console.error(error); process.exit(1); });
