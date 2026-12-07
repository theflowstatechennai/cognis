/// <reference types="chrome" />
import { isDirectInsertionEnabled } from '../../core/config/composer-insertion-gates-loader';
import {
  THINKTHROUGH_INSERT,
  ThinkThroughInsertRequest,
  ThinkThroughInsertResponse,
  InsertFailureReason,
} from '../../content/ComposerInsertHandler';

/**
 * ComposerGateway — Copy, and the provider-gated "Add to my prompt" (ADR-025 §2.5).
 *
 * - `copy` never touches a provider page and does not depend on any gate.
 * - `insert` sends a transient command to the ACTIVE tab's content script. It is
 *   only offered when the active tab is a supported provider whose gate (live
 *   verified AND terms reviewed) is open; the content script re-checks the gate.
 * - Neither method logs the text, and `insert` results carry only a code.
 */

export interface InsertTarget {
  /** Provider of the active tab, or null when the tab is not a supported chat page. */
  readonly provider: 'chatgpt' | 'claude' | null;
  /** Display name, for example "ChatGPT". */
  readonly label: string | null;
  /** True only when the provider gate is open. */
  readonly enabled: boolean;
  /** Why direct insertion is unavailable (shown to the user), if it is. */
  readonly unavailableReason: string | null;
}

export type InsertResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: InsertFailureReason | 'no_tab' | 'messaging_failed' };

export interface ComposerGateway {
  copy(text: string): Promise<boolean>;
  getInsertTarget(): Promise<InsertTarget>;
  insert(text: string): Promise<InsertResult>;
}

const PROVIDERS: ReadonlyArray<{ id: 'chatgpt' | 'claude'; label: string; host: RegExp }> = [
  { id: 'chatgpt', label: 'ChatGPT', host: /^https:\/\/chatgpt\.com(\/|$)/ },
  { id: 'claude', label: 'Claude', host: /^https:\/\/claude\.ai(\/|$)/ },
];

export function providerForUrl(url: string | undefined): { id: 'chatgpt' | 'claude'; label: string } | null {
  if (!url) return null;
  const match = PROVIDERS.find((p) => p.host.test(url));
  return match ? { id: match.id, label: match.label } : null;
}

export class ChromeComposerGateway implements ComposerGateway {
  public async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return this.legacyCopy(text);
    }
  }

  private legacyCopy(text: string): boolean {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  public async getInsertTarget(): Promise<InsertTarget> {
    const tab = await this.activeTab();
    const provider = providerForUrl(tab?.url);
    if (!provider) {
      return { provider: null, label: null, enabled: false, unavailableReason: 'Open ChatGPT or Claude in this window to add text to a prompt.' };
    }
    if (!isDirectInsertionEnabled(provider.id)) {
      return {
        provider: provider.id, label: provider.label, enabled: false,
        unavailableReason: `Adding text directly to ${provider.label} is not enabled yet. Use Copy and paste it yourself.`,
      };
    }
    return { provider: provider.id, label: provider.label, enabled: true, unavailableReason: null };
  }

  public async insert(text: string): Promise<InsertResult> {
    const target = await this.getInsertTarget();
    if (!target.enabled) {
      return { ok: false, reason: 'disabled' };
    }
    const tab = await this.activeTab();
    if (!tab?.id) {
      return { ok: false, reason: 'no_tab' };
    }
    const request: ThinkThroughInsertRequest = { type: THINKTHROUGH_INSERT, text };
    try {
      const response = (await chrome.tabs.sendMessage(tab.id, request)) as ThinkThroughInsertResponse | undefined;
      if (response?.ok) return { ok: true };
      return { ok: false, reason: response?.reason ?? 'messaging_failed' };
    } catch {
      return { ok: false, reason: 'messaging_failed' };
    }
  }

  private async activeTab(): Promise<chrome.tabs.Tab | undefined> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0];
  }
}
