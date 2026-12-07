/**
 * ThinkThroughPanel UI selftest (ADR-025).
 *
 * Renders the real panel (hook + components) in jsdom and clicks through it. This
 * proves the wiring and the interaction rules: answers need text, "Add to my prompt"
 * is disabled when the provider gate is closed, insertion needs a preview and a
 * second deliberate click, Cancel inserts nothing, and the hide toggle records an
 * override. It does NOT prove layout or behaviour in a real browser.
 *   npx tsx src/sidepanel/features/think-through/ThinkThroughPanel.selftest.ts
 */
import { dom, newContainer } from '../../../tests/helpers/installJsdomGlobals';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { EventBus } from '../../../core/event-bus/EventBus';
import { createDomainEvent } from '../../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../../core/types/session.types';
import { SidepanelRuntimeProvider } from '../../runtime/RuntimeContext';
import { BusThinkThroughService } from '../../runtime/ThinkThroughService';
import { KeyValueThinkThroughSettings } from '../../runtime/ThinkThroughSettings';
import { InMemoryKeyValueStore } from '../../../shared/KeyValueStore';
import { useThinkThrough } from './useThinkThrough';
import { ThinkThroughPanel } from './ThinkThroughPanel';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  ok(c: boolean, label: string): void { if (c) this.passed++; else { this.failed++; this.failures.push(label); } }
}

async function scenario(insertEnabled: boolean) {
  const mount = newContainer();

  const bus = new EventBus({ report: () => {} });
  const published: Array<{ type: string; payload: any }> = [];
  for (const t of ['thinkthrough.viewed', 'thinkthrough.answered', 'thinkthrough.skipped', 'thinkthrough.dismissed', 'thinkthrough.added_to_prompt', 'thinkthrough.rated', 'thinkthrough.condition_overridden'] as const) {
    bus.subscribe(t, (e) => published.push({ type: t, payload: e.payload }));
  }
  const clipboard: string[] = [];
  const inserted: string[] = [];
  const container: any = {
    sessionService: {}, identityService: {}, insightGateway: {}, eventBus: bus,
    thinkThroughService: new BusThinkThroughService(bus),
    thinkThroughGateway: { getSessionModel: async () => null },
    composerGateway: {
      copy: async (t: string) => { clipboard.push(t); return true; },
      getInsertTarget: async () => insertEnabled
        ? { provider: 'chatgpt', label: 'ChatGPT', enabled: true, unavailableReason: null }
        : { provider: 'chatgpt', label: 'ChatGPT', enabled: false, unavailableReason: 'Adding text directly to ChatGPT is not enabled yet. Use Copy and paste it yourself.' },
      insert: async (t: string) => { inserted.push(t); return { ok: true }; },
    },
    thinkThroughSettings: new KeyValueThinkThroughSettings(new InMemoryKeyValueStore()),
    runtimeState: { activeSession: null, isStreaming: false, platform: 'ChatGPT', connectionStatus: 'connected', identityStatus: 'onboarded' },
  };
  const Harness = () => {
    const ctl = useThinkThrough('ui-s1');
    return createElement(ThinkThroughPanel, { controller: ctl, hasSession: true });
  };
  const root = createRoot(mount);
  await act(async () => { root.render(createElement(SidepanelRuntimeProvider, { container, children: createElement(Harness) })); });

  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const buttons = () => [...mount.querySelectorAll('button')] as HTMLButtonElement[];
  const button = (text: string) => buttons().find((b) => (b.textContent ?? '').trim().startsWith(text));
  const click = async (b: HTMLElement | undefined) => { await act(async () => { b?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); }); await settle(); };
  const type = async (el: HTMLTextAreaElement, value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
  };
  const suggest = async (id: string, gapType: string, questionId: string) => {
    await act(async () => {
      bus.publish('thinkthrough.suggested', createDomainEvent('thinkthrough.suggested', toSessionId('ui-s1'), 'test', { interventionId: id, gapType, questionId } as any) as any);
    });
  };
  return { doc: mount, bus, published, clipboard, inserted, root, button, buttons, click, type, suggest, settle, text: () => mount.textContent ?? '' };
}

async function main(): Promise<void> {
  const c = new Checker();
  const realLog = console.log; console.log = () => {};

  // ---- insertion gate CLOSED ----
  {
    const t = await scenario(false);
    c.ok(t.text().includes('No questions right now'), 'empty state is shown before any suggestion');
    await t.suggest('i1', 'audience', 'audience.1');
    c.ok(t.text().includes('Audience') && t.text().includes('Who is this for'), 'a suggestion renders its dimension and question from the bank');
    const done = t.button('Done')!;
    c.ok(done.disabled, 'Done is disabled until the user writes something');
    await t.type(t.doc.querySelector('textarea')!, 'Finance leads');
    c.ok(!t.button('Done')!.disabled, 'Done enables once there is an answer');
    await t.click(t.button('Done'));
    c.ok(t.published.some((p) => p.type === 'thinkthrough.answered' && p.payload.answerLengthBucket === 'short'), 'answering publishes a length bucket');
    c.ok(!JSON.stringify(t.published).includes('Finance leads'), 'no published event contains the answer text');
    const add = t.button('Add to my ChatGPT prompt')!;
    c.ok(!!add && add.disabled, 'with the gate closed, Add to my prompt is disabled');
    c.ok(t.text().includes('not enabled yet'), 'the user is told why it is unavailable and to use Copy');
    await t.click(add);
    c.ok(t.inserted.length === 0 && !t.text().includes('Confirm adding'), 'clicking a disabled Add does nothing');
    await t.click(t.button('Copy'));
    c.ok(t.clipboard.length === 1 && t.clipboard[0] === 'Audience: Finance leads', 'Copy works independently of the insertion gate');
    c.ok(t.published.some((p) => p.type === 'thinkthrough.added_to_prompt' && p.payload.method === 'clipboard' && p.payload.outcome === 'ok'), 'Copy is recorded as a clipboard action');
    await act(async () => { t.root.unmount(); });
  }

  // ---- insertion gate OPEN: preview, cancel, confirm ----
  {
    const t = await scenario(true);
    await t.suggest('i2', 'constraint', 'constraint.1');
    await t.type(t.doc.querySelector('textarea')!, 'Budget is 5k');
    await t.click(t.button('Done'));
    await t.click(t.button('Add to my ChatGPT prompt'));
    c.ok(t.text().includes('Add this to your ChatGPT prompt?') && t.text().includes('Constraints: Budget is 5k'), 'the first click shows exactly what will be added');
    c.ok(t.text().includes('You press send yourself'), 'the preview says it will not be sent');
    c.ok(t.inserted.length === 0, 'nothing is inserted by the first click');
    await t.click(t.button('Cancel'));
    c.ok(t.inserted.length === 0 && !t.text().includes('Add this to your'), 'Cancel inserts nothing and closes the preview');
    await t.click(t.button('Add to my ChatGPT prompt'));
    await t.click(t.buttons().find((b) => b.textContent === 'Add'));
    c.ok(t.inserted.length === 1 && t.inserted[0] === 'Constraints: Budget is 5k', 'the second, deliberate click inserts exactly the previewed text');
    c.ok(t.published.some((p) => p.type === 'thinkthrough.added_to_prompt' && p.payload.method === 'insert' && p.payload.outcome === 'ok'), 'the insertion is recorded');
    c.ok(t.text().includes('Review it, then send when you'), 'the user is told to review and send themselves');
    await t.click(t.button('Yes'));
    c.ok(t.published.some((p) => p.type === 'thinkthrough.rated' && p.payload.helpful === true), 'a usefulness rating is recorded');
    await act(async () => { t.root.unmount(); });
  }

  // ---- skip / not relevant / hide ----
  {
    const t = await scenario(false);
    await t.suggest('i3', 'stakes', 'stakes.1');
    await t.suggest('i4', 'temporal', 'temporal.1');
    await t.click(t.button('Skip'));
    c.ok(t.published.some((p) => p.type === 'thinkthrough.skipped' && p.payload.interventionId === 'i3'), 'Skip publishes skipped');
    await t.click(t.button('Not relevant'));
    c.ok(t.published.some((p) => p.type === 'thinkthrough.dismissed' && p.payload.reason === 'not_relevant'), 'Not relevant publishes dismissed(not_relevant)');
    c.ok(t.text().includes('No questions right now'), 'resolved cards leave the list');
    await t.click(t.button('Hide questions'));
    c.ok(t.published.some((p) => p.type === 'thinkthrough.condition_overridden' && p.payload.to === 'disabled'), 'hiding records an override (never a rewrite of the assignment)');
    await t.suggest('i5', 'audience', 'audience.2');
    c.ok(t.text().includes('hidden for this session') && !t.text().includes('Who will read'), 'while hidden, new questions are not shown');
    await act(async () => { t.root.unmount(); });
  }

  console.log = realLog;
  if (c.failed > 0) {
    console.error(`[ThinkThroughPanel.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ThinkThroughPanel.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
