/**
 * ComposerWriter selftest.
 *
 * jsdom has no `document.execCommand`, so these tests stub it to model the
 * browser's insertText-at-caret. They prove the contract (append-only, never
 * submits, never logs, clear failure codes). They do NOT prove behaviour in the
 * real ChatGPT/Claude composers; that needs the live-browser matrix
 * (docs/proposals/think-through-p0-findings.md F4).
 *   npx tsx src/platforms/composer/ComposerWriter.selftest.ts
 */
import { JSDOM } from 'jsdom';
import { ComposerWriter } from './ComposerWriter';

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];
  eq(actual: unknown, expected: unknown, label: string): void {
    if (actual === expected) this.passed++;
    else { this.failed++; this.failures.push(`${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`); }
  }
}

function makeDom(html: string, execImpl?: (cmd: string, ui: boolean, v: string) => boolean) {
  const dom = new JSDOM(html, { pretendToBeVisual: true });
  const doc = dom.window.document;
  const state = { submitClicks: 0, execCalls: [] as string[] };
  doc.querySelector('#send')?.addEventListener('click', () => { state.submitClicks++; });
  (doc as any).execCommand = (cmd: string, ui: boolean, v: string) => {
    state.execCalls.push(cmd);
    if (execImpl) return execImpl(cmd, ui, v);
    // Model "insert at caret" for a collapsed selection at the end of a contenteditable.
    const el = doc.activeElement as HTMLElement | null;
    if (!el || cmd !== 'insertText') return false;
    el.textContent = (el.textContent ?? '') + v;
    return true;
  };
  return { doc, state };
}

const ORIGINAL_CONSOLE = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };

async function main(): Promise<void> {
  const c = new Checker();
  const SENTINEL = 'SENTINEL-COMPOSER-4c1d';
  const logged: string[] = [];
  for (const k of ['log', 'warn', 'error', 'info', 'debug'] as const) {
    (console as any)[k] = (...a: unknown[]) => logged.push(a.map(String).join(' '));
  }

  const editable = '<div id="c" contenteditable="true"></div><button id="send">Send</button>';

  // empty contenteditable
  let { doc, state } = makeDom(editable);
  let w = new ComposerWriter({ doc });
  let r = w.appendAtEnd('#c', `Audience: ${SENTINEL}`);
  c.eq(r.ok, true, 'inserts into empty contenteditable');
  c.eq(doc.querySelector('#c')!.textContent, `Audience: ${SENTINEL}`, 'empty composer gets the text with no leading separator');

  // existing text is preserved and a separator is used
  ({ doc, state } = makeDom(editable));
  doc.querySelector('#c')!.textContent = 'My original prompt';
  w = new ComposerWriter({ doc });
  r = w.appendAtEnd('#c', 'Added context');
  c.eq(r.ok, true, 'appends to non-empty contenteditable');
  c.eq(doc.querySelector('#c')!.textContent, 'My original prompt\nAdded context', 'existing text preserved, separator inserted, order kept');

  // never submits
  c.eq(state.submitClicks, 0, 'never clicks the submit button');
  c.eq(state.execCalls.every((x) => x === 'insertText'), true, 'only insertText is ever executed');

  // textarea path
  ({ doc, state } = makeDom('<textarea id="t"></textarea><button id="send">Send</button>'));
  (doc.querySelector('#t') as HTMLTextAreaElement).value = 'Start';
  let inputEvents = 0;
  doc.querySelector('#t')!.addEventListener('input', () => { inputEvents++; });
  w = new ComposerWriter({ doc, separator: ' | ' });
  r = w.appendAtEnd('#t', 'More');
  c.eq(r.ok, true, 'appends to textarea');
  c.eq((doc.querySelector('#t') as HTMLTextAreaElement).value, 'Start | More', 'textarea keeps existing value and custom separator');
  c.eq(inputEvents, 1, 'textarea path fires one input event for framework state sync');
  c.eq(state.submitClicks, 0, 'textarea path never submits');

  // failure codes
  ({ doc } = makeDom(editable));
  w = new ComposerWriter({ doc });
  c.eq((w.appendAtEnd('#missing', 'x') as any).reason, 'composer_not_found', 'missing composer is reported');
  c.eq((w.appendAtEnd('#c', '   ') as any).reason, 'empty_text', 'blank text is refused');
  ({ doc, state } = makeDom(editable, () => false));
  w = new ComposerWriter({ doc });
  c.eq((w.appendAtEnd('#c', 'x') as any).reason, 'insert_rejected', 'a rejected insertText is reported, not hidden');
  c.eq(state.submitClicks, 0, 'a failed insert never falls through to submit');

  // privacy: the text is never logged
  c.eq(logged.some((l) => l.includes(SENTINEL)), false, 'composer text never reaches the console');

  Object.assign(console, ORIGINAL_CONSOLE);
  if (c.failed > 0) {
    console.error(`[ComposerWriter.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ComposerWriter.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((err) => { Object.assign(console, ORIGINAL_CONSOLE); console.error(err); process.exit(1); });
