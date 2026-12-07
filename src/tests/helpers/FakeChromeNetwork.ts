/**
 * FakeChromeNetwork — in-process stand-in for the extension IPC used by
 * `ExtensionEventBridge`, so bridge behaviour can be tested without a browser.
 *
 * What & why: `ExtensionEventBridge` talks to a global `chrome`. The three real
 * contexts (content script, background, side panel) cannot share one global in
 * a test, so this fake tracks a "current context" and routes calls the way
 * Chrome does:
 *   - content/side-panel `runtime.sendMessage` -> background `onMessage` listeners
 *   - side-panel `runtime.connect` -> background `onConnect` (+ a port pair)
 *   - background `tabs.query` / `tabs.sendMessage` -> content-script listeners
 * Delivery is synchronous, which keeps assertions simple. It models routing
 * only; it does not model suspension, timeouts or port disconnects.
 *
 * Usage: `net.install()`, then run each bridge's `initialize()` and each
 * `publish()` inside `net.as('<context>', () => ...)`.
 */

export type FakeContext = 'content-script' | 'background' | 'side-panel';

type Listener = (message: any, senderOrPort?: any) => void;

interface FakePort {
  name: string;
  postMessage(message: unknown): void;
  onMessage: { addListener(l: Listener): void };
  onDisconnect: { addListener(l: () => void): void };
}

export class FakeChromeNetwork {
  public current: FakeContext = 'background';
  /** Tabs the background will broadcast to. */
  public tabs: Array<{ id: number }> = [{ id: 1 }];
  /** Every message observed in transit, for assertions: `{ from, to, type }`. */
  public readonly traffic: Array<{ from: string; to: string; type: string }> = [];
  /** Raw messages in transit, so tests can scan them for forbidden content. */
  public readonly messages: unknown[] = [];

  private readonly runtimeListeners: Record<FakeContext, Listener[]> = {
    'content-script': [],
    background: [],
    'side-panel': [],
  };
  private readonly connectListeners: Array<(port: FakePort) => void> = [];

  public as<T>(ctx: FakeContext, fn: () => T): T {
    const prev = this.current;
    this.current = ctx;
    try {
      return fn();
    } finally {
      this.current = prev;
    }
  }

  private record(from: string, to: string, message: any): void {
    this.traffic.push({ from, to, type: message?.event?.type ?? message?.type ?? 'unknown' });
    this.messages.push(message);
  }

  public install(): void {
    const net = this;
    (globalThis as any).chrome = {
      runtime: {
        onMessage: {
          addListener: (l: Listener) => net.runtimeListeners[net.current].push(l),
        },
        onConnect: {
          addListener: (l: (port: FakePort) => void) => net.connectListeners.push(l),
        },
        sendMessage: (message: unknown) => {
          const from = net.current;
          net.record(from, 'background', message);
          const sender = from === 'content-script' ? { tab: { id: net.tabs[0]?.id } } : {};
          for (const l of net.runtimeListeners.background) {
            net.as('background', () => l(message, sender));
          }
          return Promise.resolve();
        },
        connect: (info: { name: string }): FakePort => {
          const panelListeners: Listener[] = [];
          const bgListeners: Listener[] = [];
          const panelPort: FakePort = {
            name: info.name,
            postMessage: (m) => {
              net.record('side-panel', 'background', m);
              bgListeners.forEach((l) => net.as('background', () => l(m, bgPort)));
            },
            onMessage: { addListener: (l) => panelListeners.push(l) },
            onDisconnect: { addListener: () => {} },
          };
          const bgPort: FakePort = {
            name: info.name,
            postMessage: (m) => {
              net.record('background', 'side-panel', m);
              panelListeners.forEach((l) => net.as('side-panel', () => l(m, panelPort)));
            },
            onMessage: { addListener: (l) => bgListeners.push(l) },
            onDisconnect: { addListener: () => {} },
          };
          net.connectListeners.forEach((l) => net.as('background', () => l(bgPort)));
          return panelPort;
        },
      },
      tabs: {
        query: (_q: unknown, cb: (tabs: Array<{ id: number }>) => void) => cb(net.tabs),
        sendMessage: (tabId: number, message: unknown) => {
          net.record('background', `tab:${tabId}`, message);
          for (const l of net.runtimeListeners['content-script']) {
            net.as('content-script', () => l(message, {}));
          }
          return Promise.resolve();
        },
      },
    };
  }
}
