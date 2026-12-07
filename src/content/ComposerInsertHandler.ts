/// <reference types="chrome" />
/**
 * ComposerInsertHandler — content-script side of "Add to my prompt" (ADR-025 §2.5)
 *
 * What & why: the side panel asks the active tab's content script to append text
 * the user chose to the provider's composer. This is a transient COMMAND, not a
 * domain event, so it never touches the EventBus, the event store or a projection.
 *
 * Safeguards, in order:
 *   1. Only messages from this extension's own pages (not another content script).
 *   2. The provider gate (live-browser verified AND terms reviewed) must be open for
 *      this page's provider, checked here as well as in the panel.
 *   3. The page must be a supported provider with a known composer selector.
 *   4. Append only. It never replaces text, never submits, never logs the text, and
 *      the response carries only a result code, never the text.
 */
import type { PlatformConfig } from '../platforms/selectors/interfaces';
import type { ComposerWriteResult } from '../platforms/composer/ComposerWriter';

export const THINKTHROUGH_INSERT = 'THINKTHROUGH_INSERT' as const;

export interface ThinkThroughInsertRequest {
  readonly type: typeof THINKTHROUGH_INSERT;
  readonly text: string;
}

export type InsertFailureReason =
  | 'invalid_sender'
  | 'disabled'
  | 'unsupported_page'
  | 'empty_text'
  | 'composer_not_found'
  | 'insert_rejected';

export interface ThinkThroughInsertResponse {
  readonly ok: boolean;
  readonly reason?: InsertFailureReason;
}

export interface InsertHandlerDeps {
  readonly extensionId: string;
  readonly getUrl: () => string;
  readonly resolveConfig: (url: string) => PlatformConfig | null;
  readonly isEnabled: (providerId: string) => boolean;
  readonly writer: { appendAtEnd(selector: string, text: string): ComposerWriteResult };
}

interface SenderLike {
  readonly id?: string;
  readonly tab?: unknown;
}

function isInsertRequest(message: unknown): message is ThinkThroughInsertRequest {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as ThinkThroughInsertRequest).type === THINKTHROUGH_INSERT &&
    typeof (message as ThinkThroughInsertRequest).text === 'string'
  );
}

/** Pure handler. Returns undefined when the message is not ours. */
export function handleInsertMessage(
  message: unknown,
  sender: SenderLike,
  deps: InsertHandlerDeps
): ThinkThroughInsertResponse | undefined {
  if (!isInsertRequest(message)) {
    return undefined;
  }
  if (sender.id !== deps.extensionId || sender.tab !== undefined) {
    return { ok: false, reason: 'invalid_sender' };
  }
  const config = deps.resolveConfig(deps.getUrl());
  if (!config) {
    return { ok: false, reason: 'unsupported_page' };
  }
  if (!deps.isEnabled(config.id)) {
    return { ok: false, reason: 'disabled' };
  }
  const result = deps.writer.appendAtEnd(config.selectors.promptInput, message.text);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason };
}

export function registerComposerInsertHandler(deps: InsertHandlerDeps): void {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const response = handleInsertMessage(message, sender, deps);
    if (response === undefined) {
      return undefined;
    }
    sendResponse(response);
    return false;
  });
}
