import { EventBusContract } from '../../core/event-bus/types';
import { DomainEvent, SessionEndedPayload } from '../../core/event-bus/contracts';
import { createDomainEvent } from '../../core/event-bus/createDomainEvent';
import { SessionEvents } from '../../core/event-bus/registry';
import { toSessionId } from '../../core/types/session.types';
import { BackgroundQueries } from '../../core/ipc/messages';
import {
  foldSession,
  SESSION_CONSUMED_EVENTS,
  SessionReadModel,
} from '../../storage/projections/builders/SessionProjectionBuilder';
import { Store } from './Store';

const SOURCE = 'sidepanel.session';
const MAX_SEEN = 500;

/**
 * The session the panel shows, and the four things the user can do to it.
 *
 * It loads the stored session once, then applies live events with the same function the
 * background uses to store them, so the panel is live without asking again and can never
 * disagree with what was saved.
 */
export class SessionStore extends Store<SessionReadModel | null> {
  /** The bridge sends session events back as confirmation; each counts once. */
  private readonly seen = new Set<string>();

  constructor(private readonly eventBus: EventBusContract, private readonly queries: BackgroundQueries) {
    super(null);
    for (const type of SESSION_CONSUMED_EVENTS) {
      eventBus.subscribe(type, (event: DomainEvent<any>) => this.apply(event));
    }
  }

  public async load(): Promise<void> {
    const { session } = await this.queries.query({ type: 'QUERY_ACTIVE_SESSION' });
    const shown = this.get();
    // Keep a finished session on screen until the user has read it.
    if (session || shown?.status !== 'ended') this.set(session);
  }

  public start(taskId: string): void {
    const current = this.get();
    if (current && current.status !== 'ended') this.end();
    this.publish(SessionEvents.STARTED, crypto.randomUUID(), { platform: current?.platform ?? 'side-panel', taskId });
  }

  public end(): void {
    this.command(SessionEvents.ENDED, { reason: 'explicit' });
  }

  public pause(): void {
    this.command(SessionEvents.PAUSED, { reason: 'explicit' });
  }

  public resume(): void {
    const pausedAt = this.get()?.pausedAt;
    this.command(SessionEvents.RESUMED, { pauseDurationMs: pausedAt ? Date.now() - pausedAt : 0 });
  }

  /** Puts a finished session away. */
  public close(): void {
    if (this.get()?.status === 'ended') this.set(null);
  }

  private command(type: 'session.ended' | 'session.paused' | 'session.resumed', payload: object): void {
    const session = this.get();
    if (session && session.status !== 'ended') this.publish(type, session.sessionId, payload);
  }

  private publish(type: any, sessionId: string, payload: any): void {
    this.eventBus.publish(type, createDomainEvent(type, toSessionId(sessionId), SOURCE, payload) as any);
  }

  private apply(event: DomainEvent<any>): void {
    if (this.seen.has(event.id)) return;
    this.seen.add(event.id);
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value!);

    const current = this.get();
    if (event.type === SessionEvents.STARTED) {
      // A page opening its own session must not push aside one the user named.
      const keep = current && current.status !== 'ended' && current.taskId && !event.payload.taskId;
      if (!keep && current?.sessionId !== event.sessionId) this.set(foldSession(undefined, event)!);
      return;
    }

    if (current?.sessionId === event.sessionId) {
      const next = foldSession(current, event)!;
      const vanished = event.type === SessionEvents.ENDED && !next.taskId
        && (event.payload as SessionEndedPayload).reason !== 'explicit';
      this.set(vanished ? null : next);
    } else if (!current && event.type !== SessionEvents.ENDED) {
      void this.load().catch(() => {}); // activity in a session this panel has not heard of
    }
  }
}
