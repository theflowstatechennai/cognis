/**
 * Onboarding gate selftest: only completing onboarding counts as onboarded. Ending a
 * session first (for example by closing a chat tab) must not, and must not make the
 * user's real answers look out of date.
 *
 *   npx tsx src/tests/background/OnboardingGate.selftest.ts
 */
import { SessionProfileUpdater } from '../../background/adaptation/SessionProfileUpdater';
import { IdentityQueryHandler } from '../../background/handlers/IdentityQueryHandler';
import { IdentityProfileWriter } from '../../engines/identity/IdentityProfileWriter';
import { EventBus } from '../../core/event-bus/EventBus';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { IdentityEvents, SessionEvents } from '../../core/event-bus/registry';
import { ONBOARDING_SESSION_ID } from '../../core/event-bus/contracts';
import { toSessionId, toTimestamp } from '../../core/types/session.types';

let failed = 0, passed = 0;
function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else { failed++; console.error(`FAIL ${label} (expected ${e}, got ${a})`); }
}
const settle = () => new Promise((r) => setTimeout(r, 10));

async function run(): Promise<void> {
  const profiles = new Map<string, any>();
  const profileRepo: any = {
    get: async (id: string) => profiles.get(id),
    update: async (id: string, fn: (m: any) => any) => { profiles.set(id, fn(profiles.get(id))); },
  };
  const models: Record<string, any> = {
    'session-v1_s1': { hasTypingActivity: true },
    'gap-profile-v1_s1': { gaps: { audience: { detectedCount: 1 } } },
  };
  const bus = new EventBus({ report: (e) => { throw e; } });
  new SessionProfileUpdater(profileRepo, { get: async (id: string) => models[id] } as any, bus, { report: (e) => { throw e; } }).start();
  new IdentityProfileWriter(profileRepo).start(bus);

  let listener: any;
  (globalThis as any).chrome = { runtime: { onMessage: { addListener: (l: any) => { listener = l; }, removeListener: () => {} } } };
  new IdentityQueryHandler(profileRepo).register();
  const query = () => new Promise<any>((resolve) => listener({ type: 'QUERY_IDENTITY_PROFILE' }, {}, resolve));

  const submittedAt = Date.now() - 1000;
  bus.publish(SessionEvents.ENDED, createDomainEvent(SessionEvents.ENDED, toSessionId('s1'), 'test', { reason: 'navigation' }));
  await settle();
  eq(profiles.has('default-user'), true, 'ending a session still records the profile');
  eq(await query(), { hasOnboarded: false, onboarding: null }, 'ending a session does not count as onboarding');

  // Sent before the session finished folding, handled after it.
  const answers = { answer1: 'Engineer', answer2: 'Direct', answer3: 'Clarity' };
  bus.publish(IdentityEvents.ONBOARDING_COMPLETED, createDomainEvent(
    IdentityEvents.ONBOARDING_COMPLETED, ONBOARDING_SESSION_ID, 'test', answers, { clock: () => toTimestamp(submittedAt) }
  ));
  await settle();
  eq(await query(), { hasOnboarded: true, onboarding: answers }, 'the answers are saved even if a session ended meanwhile');
  eq(Object.keys(profiles.get('default-user').gapHistory), ['audience'], 'gap history is kept');
}

run().then(() => {
  console.info(`[OnboardingGate self-test] passed=${passed} failed=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => { console.error(err); process.exit(1); });
