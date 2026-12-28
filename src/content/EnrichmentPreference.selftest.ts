/**
 * EnrichmentPreference selftest (ADR-026): enrichment is off unless the user turned it on.
 *
 *   npx tsx src/content/EnrichmentPreference.selftest.ts
 */
import { EventBus } from '../core/event-bus/EventBus';
import { EnrichmentEngine } from '../engines/enrichment/EnrichmentEngine';
import { ENRICHMENT_STORAGE_KEYS, InMemoryKeyValueStore } from '../shared/KeyValueStore';
import { KeyValueEnrichmentSettings } from '../sidepanel/runtime/EnrichmentSettings';
import { ContentScriptEnricher } from './ContentScriptEnricher';
import { EnrichmentPreference } from './EnrichmentPreference';

let failed = 0, passed = 0;
function eq(actual: unknown, expected: unknown, label: string): void {
  if (actual === expected) passed++;
  else { failed++; console.error(`FAIL ${label} (expected ${String(expected)}, got ${String(actual)})`); }
}

async function run(): Promise<void> {
  const store = new InMemoryKeyValueStore();
  const panel = new KeyValueEnrichmentSettings(store);
  const tab = new EnrichmentPreference(store);
  eq(tab.isEnabled(), false, 'off before storage is read');
  await tab.start();
  eq(tab.isEnabled(), false, 'off when the user never chose');
  eq(await panel.getEnabled(), false, 'the panel shows it as off');

  const bus = new EventBus({ report: () => {} });
  const engine = new EnrichmentEngine();
  const enricher = new ContentScriptEnricher(bus, engine, 1500, undefined, undefined, () => tab.isEnabled());
  eq(new ContentScriptEnricher(bus, engine, 1500).isEnabled(), false, 'an enricher with no setting wired is off');

  await panel.setEnabled(true);
  eq(tab.isEnabled(), true, 'turning it on in the panel reaches an open tab');
  eq(enricher.isEnabled(), true, 'the enricher follows the setting');
  const reopened = new EnrichmentPreference(store);
  await reopened.start();
  eq(reopened.isEnabled(), true, 'the choice survives a reload');

  await panel.setEnabled(false);
  eq(enricher.isEnabled(), false, 'turning it off reaches an open tab');
  tab.stop();
  await panel.setEnabled(true);
  eq(tab.isEnabled(), false, 'no updates after stop');

  await store.set(ENRICHMENT_STORAGE_KEYS.enabled, 'yes');
  const odd = new EnrichmentPreference(store);
  await odd.start();
  eq(odd.isEnabled(), false, 'anything but true means off');

  const warn = console.warn; console.warn = () => {};
  const broken = new EnrichmentPreference({ get: async () => { throw new Error('no storage'); }, set: async () => {}, watch: () => () => {} });
  await broken.start();
  console.warn = warn;
  eq(broken.isEnabled(), false, 'a failed read leaves it off');
}

run().then(() => {
  console.log(`[EnrichmentPreference self-test] passed=${passed} failed=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => { console.error(err); process.exit(1); });
