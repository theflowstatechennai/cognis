/** npx tsx src/sidepanel/runtime/SessionStore.selftest.ts */
import { EventBus } from '../../core/event-bus/EventBus';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { toSessionId } from '../../core/types/session.types';
import { Checker } from '../../tests/helpers/Checker';
import { SessionStore } from './SessionStore';

const c = new Checker('SessionStore');
const bus = new EventBus({ report: () => {} } as any);
const store = new SessionStore(bus, { query: async () => ({ session: null }) } as any);
const event = (type: any, id: string, payload: any) => createDomainEvent(type, toSessionId(id), 'test', payload) as any;
const publish = (type: any, id: string, payload: any) => { const e = event(type, id, payload); bus.publish(type, e); return e; };

publish('session.started', 'page', { platform: 'chatgpt' });
c.equal(store.get()?.sessionId, 'page', 'a session the page opened is shown');
const sent = publish('prompt.sent', 'page', { promptHash: 'h', textLength: 1, wordCount: 1, wasEnriched: false });
bus.publish('prompt.sent', sent);
c.equal(store.get()?.promptCount, 1, 'an event echoed by the bridge counts once');

store.start('coding');
const named = store.get()!;
c.equal([named.taskId, named.status], ['coding', 'active'], 'naming a task starts a session');
publish('session.started', 'other-tab', { platform: 'chatgpt' });
c.equal(store.get()?.sessionId, named.sessionId, 'a new tab does not push aside a named session');
publish('session.ended', 'other-tab', { reason: 'navigation' });
c.equal(store.get()?.status, 'active', 'nor does its closing end it');

store.pause();
c.equal([store.get()?.status, store.get()?.pauseReason], ['paused', 'explicit'], 'pause');
store.resume();
c.equal(store.get()?.status, 'active', 'resume');
store.end();
c.equal(store.get()?.status, 'ended', 'an ended session stays on screen to be read');
store.close();
c.equal(store.get(), null, 'until it is put away');

publish('session.started', 'page-2', { platform: 'chatgpt' });
publish('session.ended', 'page-2', { reason: 'navigation' });
c.equal(store.get(), null, 'an unnamed session that ends by itself just goes');
c.finish();
