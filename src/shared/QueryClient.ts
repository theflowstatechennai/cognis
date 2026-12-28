/// <reference types="chrome" />
import { BackgroundQueries, BackgroundQueryMap } from '../core/ipc/messages';

const QUERY_TIMEOUT_MS = 5_000;

/** Asks the background worker over Chrome messaging. Rejects if it is unreachable or fails. */
export class ChromeQueryClient implements BackgroundQueries {
  public query<K extends keyof BackgroundQueryMap>(
    request: BackgroundQueryMap[K][0] & { readonly type: K }
  ): Promise<BackgroundQueryMap[K][1]> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${request.type} timed out`)), QUERY_TIMEOUT_MS);
      chrome.runtime.sendMessage(request, (response?: BackgroundQueryMap[K][1]) => {
        clearTimeout(timer);
        const failure = chrome.runtime.lastError?.message ?? response?.error;
        if (failure || !response) reject(new Error(`${request.type}: ${failure ?? 'no answer'}`));
        else resolve(response);
      });
    });
  }
}
