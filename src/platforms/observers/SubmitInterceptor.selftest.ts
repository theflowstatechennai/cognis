/**
 * SubmitInterceptor selftest (ADR-026): the user's send never depends on Cognis.
 *
 * Drives the real interceptor against a small fake chat page whose own Enter/click
 * handling empties the composer when it sends, the way ChatGPT and Claude do.
 *
 *   npx tsx src/platforms/observers/SubmitInterceptor.selftest.ts
 */
import { dom } from '../../tests/helpers/installJsdomGlobals';
import { EventBus } from '../../core/event-bus/EventBus';
import { PromptEvents } from '../../core/event-bus/registry';
import { toSessionId } from '../../core/types/session.types';
import { PromptEnricher } from '../interfaces/PromptEnricher';
import { SubmitInterceptor } from './SubmitInterceptor';

Object.assign(globalThis, {
  AbortController: dom.window.AbortController,
  Event: dom.window.Event,
  KeyboardEvent: dom.window.KeyboardEvent,
});
console.log = () => {};

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a === e) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${e}, got ${a})`); }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WRAPPED = (t: string) => `CONTEXT\n${t}`;

interface PageOptions {
  readonly button?: 'usable' | 'disabled' | 'missing';
  /** The page ignores Enter, as ChatGPT does while a reply is streaming. */
  readonly ignoresEnter?: boolean;
  /** The page turns Enter into a click on its own send button. */
  readonly enterClicksButton?: boolean;
}

function setup(enricher: PromptEnricher | undefined, page: PageOptions = {}) {
  const { button = 'usable', ignoresEnter = false, enterClicksButton = false } = page;
  const doc = dom.window.document;
  doc.body.innerHTML = `<textarea id="box"></textarea>${button === 'missing' ? '' : `<button id="send" ${button === 'disabled' ? 'disabled' : ''}>Send</button>`}`;
  const box = doc.querySelector('#box') as unknown as HTMLTextAreaElement;
  const siteSent: string[] = [];
  const siteSend = () => { if (box.value) { siteSent.push(box.value); box.value = ''; } };
  const send = () => doc.querySelector('#send') as unknown as HTMLButtonElement | null;
  send()?.addEventListener('click', siteSend);
  box.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key !== 'Enter' || ignoresEnter) return;
    if (enterClicksButton) send()?.click(); else siteSend();
  });

  const bus = new EventBus({ report: () => {} });
  const recorded: any[] = [];
  bus.subscribe(PromptEvents.SENT, (e) => recorded.push(e.payload));
  const interceptor = new SubmitInterceptor(bus, {
    id: 'test', version: '1', urlPattern: /.*/,
    selectors: { promptInput: '#box', submitButton: '#send', responseContainer: 'body', responseBlock: '.r', streamingIndicator: '.s' },
  } as any, toSessionId('s1'), enricher);
  interceptor.connect();

  const pressEnter = (): boolean => {
    const e = new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    box.dispatchEvent(e as unknown as Event);
    return e.defaultPrevented;
  };
  return { box, siteSent, recorded, pressEnter, send, interceptor };
}

const enricherWith = (enabled: boolean, onEnrich: () => void = () => {}): PromptEnricher => ({
  isEnabled: () => enabled,
  enrich: async (t) => { onEnrich(); return WRAPPED(t); },
});

async function run(): Promise<Checker> {
  const c = new Checker();

  // Off (the default): nothing is blocked or changed; the send is recorded once.
  for (const [name, enricher] of [['no enricher', undefined], ['enrichment off', enricherWith(false)]] as const) {
    const p = setup(enricher);
    p.box.value = 'hello world';
    c.eq(p.pressEnter(), false, `${name}: Enter is not blocked`);
    c.eq(p.siteSent, ['hello world'], `${name}: the site sends exactly what was typed`);
    await sleep(80);
    c.eq(p.recorded.map((r) => [r.textLength, r.wordCount, r.wasEnriched]), [[11, 2, false]], `${name}: recorded once, not enriched`);
    p.interceptor.destroy();
  }

  // One Enter that the site turns into a click is one send.
  {
    const p = setup(undefined, { enterClicksButton: true });
    p.box.value = 'hello';
    p.pressEnter();
    await sleep(80);
    c.eq([p.siteSent.length, p.recorded.length], [1, 1], 'Enter that triggers a click is recorded once');
    p.interceptor.destroy();
  }

  // On: the wrapped prompt goes out, once, even if Enter is hit again while it is being written.
  {
    const p = setup(enricherWith(true));
    p.box.value = 'hello';
    c.eq(p.pressEnter(), true, 'on: Enter is held back while the prompt is wrapped');
    c.eq(p.pressEnter(), true, 'on: a second Enter is held back too');
    await sleep(120);
    c.eq(p.siteSent, [WRAPPED('hello')], 'on: the wrapped prompt is sent exactly once');
    c.eq(p.recorded.map((r) => r.wasEnriched), [true], 'on: recorded once, as enriched');
    p.interceptor.destroy();
  }

  // On, but no usable send button: Enter still works and the text is left alone.
  for (const button of ['missing', 'disabled'] as const) {
    const p = setup(enricherWith(true), { button });
    p.box.value = 'hello';
    c.eq(p.pressEnter(), false, `button ${button}: Enter is not blocked`);
    await sleep(50);
    c.eq(p.siteSent, ['hello'], `button ${button}: the site sends the original text`);
    c.eq(p.recorded.map((r) => r.wasEnriched), [false], `button ${button}: recorded once the composer emptied`);
    p.interceptor.destroy();
  }

  // The page ignores Enter (reply streaming): no send happened, so none is recorded.
  {
    const p = setup(enricherWith(true), { button: 'missing', ignoresEnter: true });
    p.box.value = 'hello';
    p.pressEnter();
    await sleep(1600);
    c.eq([p.box.value, p.recorded.length], ['hello', 0], 'an ignored Enter leaves the text and records nothing');
    p.interceptor.destroy();
  }

  // The button disappears after Enter was held back: the original text is restored and sent.
  {
    const p: ReturnType<typeof setup> = setup(enricherWith(true, () => p.send()?.remove()));
    p.box.value = 'hello';
    p.pressEnter();
    await sleep(1250);
    c.eq(p.siteSent, ['hello'], 'button vanished: the original prompt is still sent');
    c.eq(p.recorded.map((r) => r.wasEnriched), [false], 'button vanished: recorded as not enriched');
    p.interceptor.destroy();
  }

  // Enrichment throws: the original prompt is sent.
  {
    const quiet = console.error; console.error = () => {};
    const p = setup({ isEnabled: () => true, enrich: async () => { throw new Error('boom'); } });
    p.box.value = 'hello';
    p.pressEnter();
    await sleep(120);
    console.error = quiet;
    c.eq([p.siteSent, p.recorded.map((r) => r.wasEnriched)], [['hello'], [false]], 'enrichment failure sends the original prompt');
    p.interceptor.destroy();
  }

  return c;
}

run().then((c) => {
  console.info(`[SubmitInterceptor self-test] passed=${c.passed} failed=${c.failed}`);
  if (c.failed > 0) console.error('Failures:\n - ' + c.failures.join('\n - '));
  process.exit(c.failed > 0 ? 1 : 0);
}).catch((err) => { console.error(err); process.exit(1); });
