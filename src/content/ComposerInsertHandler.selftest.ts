/**
 * ComposerInsertHandler selftest (ADR-025 §2.5, privacy invariant 4).
 * Proves the gating, sender checks, append-only/no-submit behaviour and that the
 * text is never logged or echoed. It does NOT prove behaviour in the real provider
 * composers; that needs the live-browser matrix.
 *   npx tsx src/content/ComposerInsertHandler.selftest.ts
 */
import { JSDOM } from 'jsdom';
import { handleInsertMessage, THINKTHROUGH_INSERT, InsertHandlerDeps } from './ComposerInsertHandler';
import { ComposerWriter } from '../platforms/composer/ComposerWriter';
import { SelectorRegistry } from '../platforms/selectors/registry';
import { isDirectInsertionEnabled, getComposerInsertionGates } from '../core/config/composer-insertion-gates-loader';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
  }
}
const ORIGINAL = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };

function page(url: string) {
  const dom = new JSDOM('<main><div id="prompt-textarea" contenteditable="true">draft</div><button data-testid="send-button">Send</button></main>', { url });
  const doc = dom.window.document;
  let submits = 0;
  doc.querySelector('button')!.addEventListener('click', () => { submits++; });
  (doc as any).execCommand = (cmd: string, _u: boolean, v: string) => {
    if (cmd !== 'insertText') return false;
    const el = doc.activeElement as HTMLElement | null;
    if (!el) return false;
    el.textContent = (el.textContent ?? '') + v;
    return true;
  };
  return { doc, url, submits: () => submits };
}

async function main(): Promise<void> {
  const c = new Checker();
  const SENTINEL = 'SENTINEL-INSERT-9a2e';
  const logged: string[] = [];
  for (const k of ['log', 'warn', 'error', 'info', 'debug'] as const) {
    (console as any)[k] = (...a: unknown[]) => logged.push(a.map(String).join(' '));
  }
  const ext = 'ext-id-1';
  const msg = { type: THINKTHROUGH_INSERT, text: `Audience: ${SENTINEL}` };
  const mk = (p: ReturnType<typeof page>, enabled: boolean): InsertHandlerDeps => ({
    extensionId: ext,
    getUrl: () => p.url,
    resolveConfig: (u) => SelectorRegistry.resolve(u),
    isEnabled: () => enabled,
    writer: new ComposerWriter({ doc: p.doc }),
  });

  // not our message -> ignored so other listeners can handle it
  {
    const p = page('https://chatgpt.com/');
    c.eq(handleInsertMessage({ type: 'OTHER' }, { id: ext }, mk(p, true)), undefined, 'unrelated messages are ignored');
    c.eq(handleInsertMessage({ type: THINKTHROUGH_INSERT, text: 5 }, { id: ext }, mk(p, true)), undefined, 'a malformed insert message is ignored');
  }
  // gate closed -> nothing is written
  {
    const p = page('https://chatgpt.com/');
    const r = handleInsertMessage(msg, { id: ext }, mk(p, false));
    c.eq(r?.reason, 'disabled', 'a closed provider gate refuses the insert');
    c.eq(p.doc.querySelector('#prompt-textarea')!.textContent, 'draft', 'a refused insert leaves the composer untouched');
  }
  // gate open -> appended, never submitted
  {
    const p = page('https://chatgpt.com/');
    const r = handleInsertMessage(msg, { id: ext }, mk(p, true));
    c.eq(r?.ok, true, 'an open gate inserts');
    c.eq(p.doc.querySelector('#prompt-textarea')!.textContent, `draft\nAudience: ${SENTINEL}`, 'text is appended after the existing draft');
    c.eq(p.submits(), 0, 'the prompt is never submitted');
    c.eq(JSON.stringify(r).includes(SENTINEL), false, 'the response never echoes the text');
  }
  // sender checks
  {
    const p = page('https://chatgpt.com/');
    c.eq(handleInsertMessage(msg, { id: 'someone-else' }, mk(p, true))?.reason, 'invalid_sender', 'a foreign extension is refused');
    c.eq(handleInsertMessage(msg, { id: ext, tab: {} }, mk(p, true))?.reason, 'invalid_sender', 'a message from a content script (has a tab) is refused');
    c.eq(p.doc.querySelector('#prompt-textarea')!.textContent, 'draft', 'refused senders never touch the composer');
  }
  // unsupported page
  {
    const p = page('https://example.com/');
    c.eq(handleInsertMessage(msg, { id: ext }, mk(p, true))?.reason, 'unsupported_page', 'an unsupported page is refused');
  }
  // missing composer / rejection codes pass through
  {
    const p = page('https://claude.ai/');
    p.doc.querySelector('#prompt-textarea')!.remove();
    c.eq(handleInsertMessage(msg, { id: ext }, mk(p, true))?.reason, 'composer_not_found', 'a missing composer is reported');
  }
  // shipped gates are closed for every provider
  {
    const gates = getComposerInsertionGates();
    c.eq(Object.keys(gates.providers).sort().join(','), 'chatgpt,claude', 'gates exist for ChatGPT and Claude only');
    c.eq(isDirectInsertionEnabled('chatgpt'), false, 'shipped config: ChatGPT insertion is disabled');
    c.eq(isDirectInsertionEnabled('claude'), false, 'shipped config: Claude insertion is disabled');
    c.eq(isDirectInsertionEnabled('gemini'), false, 'unknown providers are disabled');
    const half = { version: '1.0.0', providers: { chatgpt: { liveVerified: true, termsReviewed: false, evidence: 'x' } } };
    c.eq(isDirectInsertionEnabled('chatgpt', half), false, 'one gate alone does not enable insertion');
    const both = { version: '1.0.0', providers: { chatgpt: { liveVerified: true, termsReviewed: true, evidence: 'x' } } };
    c.eq(isDirectInsertionEnabled('chatgpt', both), true, 'both gates enable insertion');
  }

  c.eq(logged.some((l) => l.includes(SENTINEL)), false, 'the inserted text never reaches the console');
  Object.assign(console, ORIGINAL);
  if (c.failed > 0) {
    console.error(`[ComposerInsertHandler.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ComposerInsertHandler.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}
main().catch((e) => { Object.assign(console, ORIGINAL); console.error(e); process.exit(1); });
