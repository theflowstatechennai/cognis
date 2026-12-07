/**
 * ExtensionEventBridge selftest — cross-context routing, persistence and projection.
 *
 * What & why: no test previously exercised the bridge, yet the Think-through
 * migration (ADR-025) depends on panel-originated events reaching the
 * background's event store and projections. This characterises the CURRENT
 * routing with a fake IPC network and real buses, store subscriber and
 * projection manager. It also pins two things the migration must not break:
 * the bridge forwards only whitelisted types, and a context never receives an
 * echo of its own event.
 *   npx tsx src/tests/core/ExtensionEventBridge.selftest.ts
 */
import { EventBus } from '../../core/event-bus/EventBus';
import { ExtensionEventBridge } from '../../core/event-bus/ExtensionEventBridge';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { CognitiveEvents, GhostTextEvents, PromptEvents, EventType } from '../../core/event-bus/registry';
import { toSessionId } from '../../core/types/session.types';
import { EventStoreSubscriber } from '../../storage/indexeddb/EventStoreSubscriber';
import { ProjectionManager } from '../../storage/projections/ProjectionManager';
import { GapProfileProjectionBuilder } from '../../storage/projections/builders/GapProfileProjectionBuilder';
import { FakeChromeNetwork } from '../helpers/FakeChromeNetwork';

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];
  ok(cond: boolean, label: string): void {
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(label); }
  }
}

const silent = { report: () => {} };
const realLog = console.log;

async function main(): Promise<void> {
  console.log = () => {}; // the bridge logs every hop
  const c = new Checker();
  const net = new FakeChromeNetwork();
  net.install();

  const contentBus = new EventBus(silent);
  const bgBus = new EventBus(silent);
  const panelBus = new EventBus(silent);

  const contentList: EventType[] = [CognitiveEvents.GAP_DETECTED, GhostTextEvents.DISPLAYED];
  const bgList: EventType[] = [
    CognitiveEvents.GAP_DETECTED, GhostTextEvents.DISPLAYED, GhostTextEvents.ACCEPTED, PromptEvents.TYPED,
  ];
  const panelList: EventType[] = [GhostTextEvents.ACCEPTED];

  const bgBridge = new ExtensionEventBridge('background', bgBus, bgList);
  const contentBridge = new ExtensionEventBridge('content-script', contentBus, contentList);
  const panelBridge = new ExtensionEventBridge('side-panel', panelBus, panelList);
  net.as('background', () => bgBridge.initialize());
  net.as('content-script', () => contentBridge.initialize());
  net.as('side-panel', () => panelBridge.initialize());

  // Background-side storage + projection, as in background/index.ts.
  const stored: any[] = [];
  const store = { append: async (e: any) => { stored.push(e); } } as any;
  new EventStoreSubscriber(bgBus, store, { report: () => {} }).subscribeToAll();
  const models = new Map<string, any>();
  const readRepo = {
    get: async (id: string) => models.get(id),
    put: async (m: any) => models.set(m.projectionId, JSON.parse(JSON.stringify(m))),
  } as any;
  new ProjectionManager([new GapProfileProjectionBuilder(readRepo)], bgBus, {} as any, { report: () => {} } as any)
    .startLiveSubscriptions();

  const seen = { bg: [] as any[], content: [] as any[], panel: [] as any[] };
  bgBus.subscribe(CognitiveEvents.GAP_DETECTED, (e) => seen.bg.push(e));
  contentBus.subscribe(CognitiveEvents.GAP_DETECTED, (e) => seen.content.push(e));
  panelBus.subscribe(CognitiveEvents.GAP_DETECTED, (e) => seen.panel.push(e));
  bgBus.subscribe(GhostTextEvents.ACCEPTED, (e) => seen.bg.push(e));
  contentBus.subscribe(GhostTextEvents.ACCEPTED, (e) => seen.content.push(e));
  panelBus.subscribe(GhostTextEvents.ACCEPTED, (e) => seen.panel.push(e));

  const session = toSessionId('bridge-s1');

  // 1) content-script -> background -> side panel; stored; projected; no echo to origin.
  const gap = createDomainEvent(CognitiveEvents.GAP_DETECTED, session, 'content', { gapType: 'audience', confidence: 0.9 } as any);
  net.as('content-script', () => contentBus.publish(CognitiveEvents.GAP_DETECTED, gap as any));
  await new Promise((r) => setTimeout(r, 0));
  c.ok(seen.bg.some((e) => e.id === gap.id && e.origin === 'remote'), 'background receives content event, stamped remote');
  c.ok(seen.panel.some((e) => e.id === gap.id), 'side panel receives content event via background broadcast');
  c.ok(seen.content.filter((e) => e.id === gap.id).length === 1, 'content script sees its own event exactly once (no echo)');
  c.ok(stored.some((e) => e.id === gap.id), 'background persists the bridged event');
  c.ok((models.get('gap-profile-v1_bridge-s1')?.gaps?.audience?.detectedCount ?? 0) === 1, 'projection updated from the bridged event');

  // 2) side panel -> background -> content; stored; no echo to panel.
  const acc = createDomainEvent(GhostTextEvents.ACCEPTED, session, 'panel', { interventionId: 'i1', gapType: 'audience', stem: 's' } as any);
  net.as('side-panel', () => panelBus.publish(GhostTextEvents.ACCEPTED, acc as any));
  await new Promise((r) => setTimeout(r, 0));
  c.ok(seen.bg.some((e) => e.id === acc.id), 'background receives panel-originated event');
  c.ok(seen.content.some((e) => e.id === acc.id), 'content script receives panel-originated event');
  c.ok(seen.panel.filter((e) => e.id === acc.id).length === 1, 'panel sees its own event exactly once (no echo)');
  c.ok(stored.some((e) => e.id === acc.id), 'panel-originated event is persisted by the background');
  c.ok((models.get('gap-profile-v1_bridge-s1')?.gaps?.audience?.acceptedCount ?? 0) === 1, 'projection updated from the panel-originated event');

  // 3) Non-whitelisted types do not cross the bridge.
  const before = net.traffic.length;
  const typed = createDomainEvent(PromptEvents.TYPED, session, 'panel', { textLength: 1, wordCount: 1, currentTextHash: 'h', revisionDepth: 0 } as any);
  net.as('side-panel', () => panelBus.publish(PromptEvents.TYPED, typed as any));
  c.ok(net.traffic.length === before, 'event type outside the panel whitelist generates no IPC traffic');
  c.ok(!stored.some((e) => e.id === typed.id), 'non-whitelisted event is not persisted by the background');

  // 4) Duplicate id is not re-bridged.
  const n1 = net.traffic.length;
  net.as('content-script', () => contentBus.publish(CognitiveEvents.GAP_DETECTED, gap as any));
  c.ok(net.traffic.length === n1, 'an already-bridged event id is not forwarded again');

  console.log = realLog;
  if (c.failed > 0) {
    console.error(`[ExtensionEventBridge.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ExtensionEventBridge.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((err) => { console.log = realLog; console.error(err); process.exit(1); });
