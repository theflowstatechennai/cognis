/**
 * EventStoreSubscriber
 * 
 * Bridges the synchronous EventBus to the asynchronous Event Store.
 * 
 * Architectural Responsibilities:
 * - Subscribes to every domain event defined in the registry, and thins out the ones that
 *   arrive many times a second (ADR-028).
 * - Forwards events to the EventRepository for persistence.
 * - Handles persistence asynchronously (fire-and-forget) to ensure
 *   the <5ms EventBus dispatch latency budget is maintained.
 * - Isolates IndexedDB errors from the EventBus (a storage failure
 *   must never crash a domain engine or halt event routing).
 */

import { EventBusContract, ErrorReporter as BusErrorReporter } from '../../core/event-bus/types';
import { DomainEvent } from '../../core/event-bus/contracts';
import { EventStoreContract } from '../types';
import {
  SessionEvents,
  PromptEvents,
  CognitiveEvents,
  GhostTextEvents,
  ThinkThroughEvents,
  ResponseEvents,
  InsightEvents,
  HardwareEvents,
  EventType
} from '../../core/event-bus/registry';
import { DefaultPersistenceMapper, PersistenceEventV1DTO } from './PersistenceMapper';

/**
 * Interface for delegating error logging, keeping the subscriber
 * decoupled from specific logging or telemetry implementations.
 */
export interface ErrorReporter {
  report(error: Error, context?: Record<string, unknown>): void;
}

/** `prompt.typed` arrives up to ten times a second. One in this many ms is enough history. */
const TYPED_INTERVAL_MS = 10_000;

export class EventStoreSubscriber {
  private readonly lastTypedAt = new Map<string, number>();

  constructor(
    private readonly eventBus: EventBusContract,
    private readonly eventRepository: EventStoreContract,
    private readonly errorReporter: ErrorReporter,
    private readonly mapper: DefaultPersistenceMapper = new DefaultPersistenceMapper()
  ) { }

  /**
   * Initializes subscriptions to all known domain events.
   * This guarantees that the system's "memory" records everything.
   */
  public subscribeToAll(): void {
    const allNamespaces = [
      SessionEvents,
      PromptEvents,
      CognitiveEvents,
      GhostTextEvents,
      ThinkThroughEvents,
      ResponseEvents,
      InsightEvents,
      HardwareEvents
    ];

    for (const namespace of allNamespaces) {
      for (const eventType of Object.values(namespace)) {
        this.eventBus.subscribe(eventType as EventType, this.handleEvent);
      }
    }
  }

  /**
   * Handles incoming events from the EventBus.
   * 
   * NOTE: This method is intentionally an arrow function so `this` is bound,
   * but it does NOT return a Promise to the EventBus. The persistence happens
   * asynchronously in the background. This is a critical architectural invariant.
   */
  private handleEvent = (event: DomainEvent<any>): void => {
    if (!this.isWorthStoring(event)) return;

    // Persistence Mapping (Sanitization) - ADR-019
    // Strip transport-only fields before appending to the EventStore.
    const persistenceDto: PersistenceEventV1DTO = this.mapper.sanitize(event);

    // Fire-and-forget: append returns a Promise, but we don't await it here.
    // The EventBus synchronous dispatch loop returns immediately.
    this.eventRepository.append(persistenceDto).catch((error) => {
      // Isolate failures: Storage errors are reported but do not crash the bus.
      this.errorReporter.report(
        error instanceof Error ? error : new Error(String(error)),
        {
          eventId: event.id,
          eventType: event.type,
          sessionId: event.sessionId
        }
      );
    });
  };

  /**
   * A chunk is one frame of a streaming answer; without its text (ADR-019) it says nothing
   * that `response.completed` does not. Engines and projections still see every event live.
   */
  private isWorthStoring(event: DomainEvent<any>): boolean {
    if (event.type === ResponseEvents.CHUNK) return false;
    if (event.type === SessionEvents.ENDED) this.lastTypedAt.delete(event.sessionId);
    if (event.type !== PromptEvents.TYPED) return true;
    const last = this.lastTypedAt.get(event.sessionId);
    if (last !== undefined && event.timestamp - last < TYPED_INTERVAL_MS) return false;
    this.lastTypedAt.set(event.sessionId, event.timestamp);
    return true;
  }
}
