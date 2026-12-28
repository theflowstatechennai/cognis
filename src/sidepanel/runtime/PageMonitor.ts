/// <reference types="chrome" />
import { PAGE_PING, PagePingResponse } from '../../content/PagePing';
import { providerForUrl } from './ComposerGateway';
import { Store } from './Store';

/**
 * What is in the tab beside the panel:
 *  - `watching`: a supported chat with Cognis running in it
 *  - `reload`:   a supported chat opened before Cognis was installed or updated
 *  - `elsewhere`: anything else
 */
export type PageStatus =
  | { readonly kind: 'checking' | 'elsewhere' }
  | { readonly kind: 'watching' | 'reload'; readonly label: string };

export interface PageMonitor {
  readonly status: Store<PageStatus>;
  reload(): void;
  open(url: string): void;
}

export class ChromePageMonitor implements PageMonitor {
  public readonly status = new Store<PageStatus>({ kind: 'checking' });
  private check = 0;

  constructor() {
    const refresh = () => void this.refresh();
    chrome.tabs.onActivated.addListener(refresh);
    chrome.tabs.onUpdated.addListener((_id, change) => {
      if (change.status === 'complete' || change.url) refresh();
    });
    refresh();
  }

  public reload(): void {
    void this.activeTab().then((tab) => { if (tab?.id) void chrome.tabs.reload(tab.id); });
  }

  public open(url: string): void {
    void chrome.tabs.create({ url });
  }

  private async refresh(): Promise<void> {
    const check = ++this.check;
    const tab = await this.activeTab();
    const provider = providerForUrl(tab?.url);
    const next: PageStatus = provider
      ? { kind: await this.isRunning(tab?.id) ? 'watching' : 'reload', label: provider.label }
      : { kind: 'elsewhere' };
    if (check === this.check) this.status.set(next);
  }

  /** The content script starts a moment after the page reports it is complete. */
  private async isRunning(tabId: number | undefined): Promise<boolean> {
    for (let attempt = 0; tabId !== undefined && attempt < 4; attempt++) {
      try {
        const answer = (await chrome.tabs.sendMessage(tabId, { type: PAGE_PING })) as PagePingResponse | undefined;
        if (answer?.running) return true;
      } catch { /* nobody is listening in that tab */ }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return false;
  }

  private async activeTab(): Promise<chrome.tabs.Tab | undefined> {
    return (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  }
}
