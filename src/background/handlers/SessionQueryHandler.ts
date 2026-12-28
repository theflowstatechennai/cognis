import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { SessionReadModel } from '../../storage/projections/builders/SessionProjectionBuilder';
import {
  QueryActiveSessionResponse,
} from '../../core/ipc/messages';

/**
 * SessionQueryHandler
 *
 * Dedicated background-side handler for session read-model queries.
 *
 * Architectural invariant:
 * - This class owns ALL session query logic. background/index.ts must never
 *   inline query reads directly; it only delegates to this handler.
 * - This is the symmetric counterpart to SessionQueryGateway in the sidepanel.
 *   Gateway (sidepanel) ↔ Handler (background).
 * - The handler does NOT modify state. It is a pure read path.
 */
export class SessionQueryHandler {
  /** Prefix used by SessionProjectionBuilder for all session projection IDs. */
  private static readonly SESSION_PREFIX = 'session-v1_';

  constructor(private readonly readModelRepo: ReadModelRepository) {}

  /**
   * Reads all session projections and returns the most recently updated
   * session that is currently active or paused.
   *
   * An 'active' or 'paused' session is returned in preference to an 'ended'
   * one, sorted by `lastUpdated` descending so the most recent state wins
   * in cases where multiple partial sessions exist in the store.
   */
  public async handleQueryActiveSession(): Promise<QueryActiveSessionResponse> {
    const all = await this.readModelRepo.getAllByPrefix<SessionReadModel>(
      SessionQueryHandler.SESSION_PREFIX
    );

    const liveSession = all
      .filter((s) => s.status === 'active' || s.status === 'paused')
      .sort((a, b) => b.lastUpdated - a.lastUpdated)[0] ?? null;

    return { session: liveSession };
  }
}
