/// <reference types="chrome" />
import { ReadModelRepository } from '../../storage/repositories/ReadModelRepository';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';
import {
  QueryThinkThroughSessionRequest,
  QueryThinkThroughSessionResponse,
} from '../../core/ipc/messages';

/**
 * ThinkThroughQueryHandler (ADR-025)
 *
 * Serves the Think-through read model to the side panel. The panel never reads
 * IndexedDB itself (Constitution v1.2, Presentation law). The model holds ids,
 * enums and counters only, so a response can never contain question or answer text.
 */
export class ThinkThroughQueryHandler {
  private static readonly PREFIX = 'thinkthrough-session-v1_';

  constructor(private readonly readModelRepo: ReadModelRepository) {}

  public register(): () => void {
    const listener = (
      message: unknown,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: QueryThinkThroughSessionResponse) => void
    ): boolean | undefined => {
      if (!this.isRequest(message)) {
        return undefined;
      }
      this.handle(message.sessionId)
        .then(sendResponse)
        .catch((error) => {
          console.error('[ThinkThroughQueryHandler] Unexpected error:', error);
          sendResponse({ model: null, error: error instanceof Error ? error.message : 'Unknown error' });
        });
      return true;
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }

  /** Exposed for tests and for the badge controller. */
  public async handle(sessionId: string): Promise<QueryThinkThroughSessionResponse> {
    const model = await this.readModelRepo.get<ThinkThroughSessionReadModel>(
      `${ThinkThroughQueryHandler.PREFIX}${sessionId}`
    );
    return { model: model ?? null };
  }

  private isRequest(message: unknown): message is QueryThinkThroughSessionRequest {
    return (
      typeof message === 'object' &&
      message !== null &&
      (message as QueryThinkThroughSessionRequest).type === 'QUERY_THINKTHROUGH_SESSION' &&
      typeof (message as QueryThinkThroughSessionRequest).sessionId === 'string'
    );
  }
}
