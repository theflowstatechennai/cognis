/// <reference types="chrome" />
import {
  QueryThinkThroughSessionRequest,
  QueryThinkThroughSessionResponse,
} from '../../core/ipc/messages';
import { ThinkThroughSessionReadModel } from '../../storage/projections/builders/ThinkThroughSessionProjectionBuilder';

const QUERY_TIMEOUT_MS = 5_000;

/** Read side of Think-through: asks the background for the session's read model (CQRS). */
export interface ThinkThroughGateway {
  getSessionModel(sessionId: string): Promise<ThinkThroughSessionReadModel | null>;
}

export class IpcThinkThroughGateway implements ThinkThroughGateway {
  public getSessionModel(sessionId: string): Promise<ThinkThroughSessionReadModel | null> {
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => resolve(null), QUERY_TIMEOUT_MS);
      const request: QueryThinkThroughSessionRequest = { type: 'QUERY_THINKTHROUGH_SESSION', sessionId };
      try {
        chrome.runtime.sendMessage(request, (response: QueryThinkThroughSessionResponse | undefined) => {
          clearTimeout(timeoutId);
          if (chrome.runtime.lastError || !response || response.error) {
            resolve(null); // Fail soft: the panel still works from live events.
            return;
          }
          resolve(response.model);
        });
      } catch {
        clearTimeout(timeoutId);
        resolve(null);
      }
    });
  }
}
