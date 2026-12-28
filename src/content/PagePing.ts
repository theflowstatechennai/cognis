/// <reference types="chrome" />

/** Asked by the side panel: is Cognis running in this tab? No answer means it is not. */
export const PAGE_PING = 'COGNIS_PAGE_PING';

export interface PagePingResponse {
  readonly running: true;
  readonly sessionId: string | null;
}

export function answerPagePing(getSessionId: () => string | null): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || (message as { type?: string } | null)?.type !== PAGE_PING) return undefined;
    sendResponse({ running: true, sessionId: getSessionId() } satisfies PagePingResponse);
    return undefined;
  });
}
