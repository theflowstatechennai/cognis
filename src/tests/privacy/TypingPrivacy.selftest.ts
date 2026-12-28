/**
 * Typing privacy selftest (ADR-026): what is recorded while the user types cannot be
 * used to recover the text. Drives the real observer and persistence mapper.
 *
 *   npx tsx src/tests/privacy/TypingPrivacy.selftest.ts
 */
import { FakeChatGPTDOM } from '../../mock/harness/fake-chatgpt';
import { EventBus } from '../../core/event-bus/EventBus';
import { PromptEvents } from '../../core/event-bus/registry';
import { toSessionId } from '../../core/types/session.types';
import { TypingObserver } from '../../platforms/observers/TypingObserver';
import { chatgptV1 } from '../../platforms/selectors/chatgpt-v1';
import { DefaultPersistenceMapper } from '../../storage/indexeddb/PersistenceMapper';

async function run(): Promise<void> {
  const page = new FakeChatGPTDOM();
  const bus = new EventBus({ report: () => {} });
  const mapper = new DefaultPersistenceMapper();
  const seen: any[] = [];
  bus.subscribe(PromptEvents.TYPED, (e) => seen.push(e));

  const observer = new TypingObserver(bus, chatgptV1, toSessionId('s1'));
  observer.connect();
  for (const text of ['m', 'my s', 'my secret']) {
    page.promptTextarea.textContent = text;
    page.promptTextarea.dispatchEvent(new (window as any).Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
  }
  observer.destroy();

  if (seen.length !== 3) throw new Error(`expected 3 typing events, got ${seen.length}`);
  const allowed = 'revisionDepth,textLength,wordCount';
  for (const e of [...seen, ...seen.map((x) => mapper.sanitize(x))]) {
    const keys = Object.keys(e.payload).sort().join(',');
    if (keys !== allowed) throw new Error(`prompt.typed may carry only counts, got: ${keys}`);
  }
  // An old build's event must not be stored with its hash either.
  const old = mapper.sanitize({ ...seen[0], payload: { ...seen[0].payload, currentTextHash: '123' } });
  if ('currentTextHash' in old.payload) throw new Error('the mapper let a per-keystroke hash through');
  console.log('[TypingPrivacy self-test] passed');
}

run().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
