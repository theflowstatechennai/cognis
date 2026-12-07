/**
 * Think-through privacy selftest (ADR-025 §6, invariants 1-6).
 *
 * Drives the REAL path end to end: content-script engine -> bridge -> background
 * (event store + projections) -> bridge -> side-panel React hook, then the user types
 * a sentinel answer, submits it, copies it, and confirms "Add to my prompt". It then
 * asserts the sentinel appears NOWHERE except in the two places the user explicitly
 * sends it (the clipboard call and the insert command):
 *   - not in any event on any bus, not in any message crossing the IPC bridge,
 *   - not in any persisted event DTO or read model,
 *   - not in console output, localStorage / sessionStorage, or the settings store.
 * Also checks the payload contracts and mapper allowlist statically.
 *
 *   npx tsx src/tests/privacy/ThinkThroughPrivacy.selftest.ts
 */
import { dom, newContainer } from '../helpers/installJsdomGlobals';
import * as fs from 'fs';
import * as path from 'path';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';

import { EventBus } from '../../core/event-bus/EventBus';
import { ExtensionEventBridge } from '../../core/event-bus/ExtensionEventBridge';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { CognitiveEvents, SessionEvents, ThinkThroughEvents, EventType } from '../../core/event-bus/registry';
import { toSessionId } from '../../core/types/session.types';
import { EventStoreSubscriber } from '../../storage/indexeddb/EventStoreSubscriber';
import { DefaultPersistenceMapper } from '../../storage/indexeddb/PersistenceMapper';
import { ProjectionManager } from '../../storage/projections/ProjectionManager';
import { ThinkThroughSessionProjectionBuilder } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import { GapProfileProjectionBuilder } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { ThinkThroughEngine } from '../../engines/thinkthrough/ThinkThroughEngine';
import { BusThinkThroughService } from '../../sidepanel/runtime/ThinkThroughService';
import { KeyValueThinkThroughSettings } from '../../sidepanel/runtime/ThinkThroughSettings';
import { InMemoryKeyValueStore } from '../../shared/KeyValueStore';
import { SidepanelRuntimeProvider } from '../../sidepanel/runtime/RuntimeContext';
import { useThinkThrough } from '../../sidepanel/features/think-through/useThinkThrough';
import { FakeChromeNetwork } from '../helpers/FakeChromeNetwork';

class Checker {
  passed = 0; failed = 0; readonly failures: string[] = [];
  ok(c: boolean, label: string): void { if (c) this.passed++; else { this.failed++; this.failures.push(label); } }
}

const ORIGINAL = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
const SENTINEL = 'SENTINEL-ANSWER-7f3a91';
const root = path.resolve(__dirname, '..', '..');

async function main(): Promise<void> {
  const c = new Checker();

  // ---- browser-ish globals for React ----------------------------------------

  // ---- capture console -------------------------------------------------------
  const logged: string[] = [];
  for (const k of ['log', 'warn', 'error', 'info', 'debug'] as const) {
    (console as any)[k] = (...a: unknown[]) => { try { logged.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); } catch { logged.push(String(a)); } };
  }

  // ---- three contexts wired like the real composition roots -------------------
  const net = new FakeChromeNetwork();
  net.install();
  const silent = { report: () => {} };
  const contentBus = new EventBus(silent);
  const bgBus = new EventBus(silent);
  const panelBus = new EventBus(silent);

  const T = ThinkThroughEvents;
  const contentList: EventType[] = [CognitiveEvents.GAP_DETECTED, T.SUGGESTED, T.WITHHELD, T.DISMISSED];
  const bgList: EventType[] = Object.values(T) as EventType[];
  const panelList: EventType[] = Object.values(T) as EventType[];
  const bridges = [
    ['background', new ExtensionEventBridge('background', bgBus, bgList)],
    ['content-script', new ExtensionEventBridge('content-script', contentBus, contentList)],
    ['side-panel', new ExtensionEventBridge('side-panel', panelBus, panelList)],
  ] as const;
  for (const [ctx, b] of bridges) net.as(ctx, () => b.initialize());

  // ---- background: store + projections ----------------------------------------
  const stored: unknown[] = [];
  new EventStoreSubscriber(bgBus, { append: async (e: unknown) => { stored.push(e); } } as any, { report: () => {} }).subscribeToAll();
  const models = new Map<string, unknown>();
  const readRepo = { get: async (id: string) => models.get(id), put: async (m: any) => { models.set(m.projectionId, JSON.parse(JSON.stringify(m))); } } as any;
  new ProjectionManager(
    [new ThinkThroughSessionProjectionBuilder(readRepo), new GapProfileProjectionBuilder(readRepo)],
    bgBus, {} as any, { report: () => {} } as any
  ).startLiveSubscriptions();

  // ---- spy on every event on every bus ------------------------------------------
  const seenEvents: unknown[] = [];
  for (const bus of [contentBus, bgBus, panelBus]) {
    for (const type of Object.values(T)) bus.subscribe(type as EventType, (e) => seenEvents.push(e));
  }

  // ---- content: the real engine ---------------------------------------------------
  new ThinkThroughEngine(contentBus).start();

  // ---- panel: real React hook inside the real runtime provider ----------------------
  const clipboard: string[] = [];
  const inserted: string[] = [];
  const settingsStore = new InMemoryKeyValueStore();
  const composer = {
    copy: async (text: string) => { clipboard.push(text); return true; },
    getInsertTarget: async () => ({ provider: 'chatgpt' as const, label: 'ChatGPT', enabled: true, unavailableReason: null }),
    insert: async (text: string) => { inserted.push(text); return { ok: true as const }; },
  };
  const container: any = {
    sessionService: {}, identityService: {}, insightGateway: {},
    eventBus: panelBus,
    thinkThroughService: new BusThinkThroughService(panelBus),
    thinkThroughGateway: { getSessionModel: async () => null },
    composerGateway: composer,
    thinkThroughSettings: new KeyValueThinkThroughSettings(settingsStore),
    runtimeState: { activeSession: null, isStreaming: false, platform: 'ChatGPT', connectionStatus: 'connected', identityStatus: 'onboarded' },
  };
  let ctl: ReturnType<typeof useThinkThrough> | null = null;
  const Harness = () => { ctl = useThinkThrough('priv-s1'); return null; };
  const rootEl = createRoot(newContainer());
  await act(async () => { rootEl.render(createElement(SidepanelRuntimeProvider, { container, children: createElement(Harness) })); });

  const session = toSessionId('priv-s1');
  const emitContent = (type: any, payload: any) =>
    net.as('content-script', () => contentBus.publish(type, createDomainEvent(type, session, 'test', payload) as any));
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  // 1) a gap + pause in the page: the engine suggests; it travels to the panel
  emitContent(SessionEvents.STARTED, { platform: 'ChatGPT' });
  emitContent(CognitiveEvents.GAP_DETECTED, { gapType: 'audience', confidence: 0.9 });
  emitContent('pause.detected', { durationMs: 1500, textLength: 80 });
  await settle();
  c.ok((ctl as any).state.cards.length === 1, 'the suggestion reached the panel through the real bridge and engine');
  const card = (ctl as any).state.cards[0];
  c.ok(card.question.length > 0 && card.label === 'Audience', 'the panel resolved the question text from the bundled bank by id');

  // 2) the user types the sentinel answer and submits; then Copy; then Add to my prompt (preview + confirm)
  await act(async () => { (ctl as any).setAnswer(card.interventionId, `Product managers at ${SENTINEL}`); });
  await act(async () => { (ctl as any).submitAnswer(card.interventionId); });
  await settle();
  await act(async () => { await (ctl as any).copy(card.interventionId); });
  await act(async () => { (ctl as any).requestInsert(card.interventionId); });
  c.ok((ctl as any).state.insertPreview?.text.includes(SENTINEL) === true, 'the confirm step shows exactly the text that would be added');
  c.ok(inserted.length === 0, 'nothing is inserted until the user confirms');
  await act(async () => { await (ctl as any).confirmInsert(); });
  await act(async () => { (ctl as any).rate(card.interventionId, true); });
  await settle();

  // 3) the sentinel went only where the user sent it
  c.ok(clipboard.length === 1 && clipboard[0].includes(SENTINEL), 'Copy delivered the text to the clipboard (explicit user action)');
  c.ok(inserted.length === 1 && inserted[0].includes(SENTINEL), 'Add to my prompt delivered the text to the composer (explicit user action)');

  const has = (v: unknown) => JSON.stringify(v).includes(SENTINEL);
  c.ok(!seenEvents.some(has), 'no thinkthrough event on any bus carries the answer');
  c.ok(!net.messages.some(has), 'no message crossing the IPC bridge carries the answer');
  c.ok(!stored.some(has), 'no persisted event carries the answer');
  c.ok(![...models.values()].some(has), 'no read model carries the answer');
  c.ok(!logged.some((l) => l.includes(SENTINEL)), 'no console output (log/info/warn/error/debug) contains the answer');
  c.ok(!JSON.stringify({ ...dom.window.localStorage }).includes(SENTINEL), 'localStorage does not contain the answer');
  c.ok(!JSON.stringify({ ...dom.window.sessionStorage }).includes(SENTINEL), 'sessionStorage does not contain the answer');
  c.ok(!JSON.stringify(await Promise.all(['cognis.thinkthrough.study', 'cognis.thinkthrough.blocks', 'cognis.thinkthrough.badgeEnabled'].map((k) => settingsStore.get(k)))).includes(SENTINEL), 'the settings store does not contain the answer');

  // 4) the lifecycle did reach storage and projection (so the absence above is meaningful)
  const types = (stored as any[]).map((e) => e.type);
  for (const t of ['thinkthrough.suggested', 'thinkthrough.answered', 'thinkthrough.added_to_prompt', 'thinkthrough.rated']) {
    c.ok(types.includes(t), `the background persisted ${t}`);
  }
  const answered = (stored as any[]).find((e) => e.type === 'thinkthrough.answered');
  c.ok(Object.keys(answered.payload).sort().join() === 'answerLengthBucket,gapType,interventionId', 'the persisted answered event holds only ids and a length bucket');
  const model: any = models.get('thinkthrough-session-v1_priv-s1');
  c.ok(model?.counters.answered === 1 && model.counters.addedInsertOk === 1 && model.counters.addedClipboardOk === 1, 'the projection recorded answered, insert and clipboard');

  // 5) unmounting drops the answers
  await act(async () => { rootEl.unmount(); });

  // ---- static contract checks -----------------------------------------------------
  const mapper = new DefaultPersistenceMapper() as any;
  for (const type of Object.values(T)) {
    const allow: string[] | undefined = mapper.allowedFields[type];
    c.ok(Array.isArray(allow), `mapper has an allowlist for ${type}`);
    const sanitized = mapper.sanitize({ id: 'x', type, sessionId: 's', timestamp: 1, source: 't', payload: { interventionId: 'i', gapType: 'audience', questionId: 'a.1', reason: 'r', answerText: SENTINEL, text: SENTINEL, stem: SENTINEL } });
    c.ok(!has(sanitized), `mapper drops text-bearing fields from ${type}`);
  }
  const contracts = fs.readFileSync(path.join(root, 'core/event-bus/contracts.ts'), 'utf8');
  const block = contracts.slice(contracts.indexOf('Think-through Event Payloads'), contracts.indexOf('// Response Event Payloads'));
  const stringFields = [...block.matchAll(/readonly\s+(\w+)\s*:\s*string\s*;/g)].map((m) => m[1]);
  const ALLOWED_STRING_FIELDS = ['interventionId', 'questionId', 'mechanism', 'stratum'];
  c.ok(stringFields.length > 0 && stringFields.every((f) => ALLOWED_STRING_FIELDS.includes(f)), `thinkthrough payloads have no free-text string field (found: ${stringFields.join(',')})`);
  for (const [file, label] of [['content/content-script.ts', 'content script'], ['background/index.ts', 'background'], ['sidepanel/runtime/bootstrap.ts', 'side panel']] as const) {
    c.ok(fs.readFileSync(path.join(root, file), 'utf8').includes('ThinkThroughEvents'), `${label} bridge list includes the Think-through events`);
  }
  c.ok(fs.readFileSync(path.join(root, 'storage/indexeddb/EventStoreSubscriber.ts'), 'utf8').includes('ThinkThroughEvents'), 'the event store subscribes to the Think-through namespace');
  const interceptor = fs.readFileSync(path.join(root, 'platforms/observers/SubmitInterceptor.ts'), 'utf8');
  c.ok(!/console\.\w+\([^)]*rawText/.test(interceptor), 'SubmitInterceptor no longer logs the raw prompt text');

  Object.assign(console, ORIGINAL);
  if (c.failed > 0) {
    console.error(`[ThinkThroughPrivacy.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ThinkThroughPrivacy.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((e) => { Object.assign(console, ORIGINAL); console.error(e); process.exit(1); });
