/// <reference types="chrome" />
import { EventBusContract } from './types';
import { EventType } from './registry';
import { DomainEvent } from './contracts';

/** Identifies the browser extension process context. */
export type ExtensionContext = 'content-script' | 'background' | 'side-panel';

/** The envelope used to wrap DomainEvents over Chrome IPC. */
export interface BridgeEnvelope {
  originContext: ExtensionContext;
  event: DomainEvent<any>;
}

export type BridgeStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface ExtensionEventBridgeOptions {
  /** Background only: which event types tabs need. Default: all bridged types. */
  readonly forwardToTabs?: (type: EventType) => boolean;
  /** Background only: which event types side panels need. Default: all. */
  readonly forwardToPanels?: (type: EventType) => boolean;
  /** Side panel only: the link to the background went down or came back. */
  readonly onStatusChange?: (status: BridgeStatus) => void;
}

const RECONNECT_MIN_MS = 100;
const RECONNECT_MAX_MS = 5_000;
const MAX_UNSENT = 200;

/**
 * Extension Event Bridge
 *
 * Coordinates the routing of events across isolated browser extension contexts
 * (Content Script <-> Background Service Worker <-> Side Panel).
 *
 * Implements the architecture defined in the EventBus Implementation Plan, ensuring
 * that the core EventBus remains free of platform-specific IPC logic.
 */
export class ExtensionEventBridge {
  private readonly localContext: ExtensionContext;
  private readonly localBus: EventBusContract;
  private readonly subscribedEventTypes: EventType[];
  
  // To prevent infinite forwarding loops and echoing, we track recently bridged event IDs.
  private readonly recentlyBridgedIds = new Set<string>();
  private readonly MAX_TRACKED_IDS = 1000;

  // For persistent connections (Side Panel -> Background)
  private port: chrome.runtime.Port | null = null;
  private connectedPorts = new Set<chrome.runtime.Port>();
  private reconnectDelayMs = RECONNECT_MIN_MS;
  /** Panel events published while the port is down; sent as soon as it is back. */
  private readonly unsent: BridgeEnvelope[] = [];

  /** Inbound messages held back until the background is ready for them (cold start). */
  private held: Array<() => void> | null = null;

  constructor(
    localContext: ExtensionContext,
    localBus: EventBusContract,
    eventsToBridge: EventType[],
    private readonly options: ExtensionEventBridgeOptions = {}
  ) {
    this.localContext = localContext;
    this.localBus = localBus;
    this.subscribedEventTypes = eventsToBridge;
  }

  /**
   * Initializes the bridge, setting up local subscriptions and IPC listeners.
   */
  public initialize(): void {
    // 1. Subscribe to local bus to bridge events OUT
    for (const type of this.subscribedEventTypes) {
      this.localBus.subscribe(type, (event) => this.bridgeOut(event));
    }

    // 2. Listen for events coming IN from other contexts
    if (this.localContext === 'content-script') {
      chrome.runtime.onMessage.addListener(this.handleIncomingMessage.bind(this));
    } else if (this.localContext === 'background') {
      chrome.runtime.onMessage.addListener(this.handleIncomingMessage.bind(this));
      
      // Accept persistent port connections from Side Panels
      chrome.runtime.onConnect.addListener((port) => {
        if (port.name === 'cognis-event-bridge') {
          this.connectedPorts.add(port);
          port.onMessage.addListener(this.handleIncomingMessage.bind(this));
          port.onDisconnect.addListener(() => {
            this.connectedPorts.delete(port);
          });
        }
      });
    } else if (this.localContext === 'side-panel') {
      this.connectPort();
    }
  }

  /**
   * Forwards a locally published event to other extension contexts.
   */
  private bridgeOut(event: DomainEvent<any>): void {
    // Loop prevention: If we already bridged this event, do not echo it out again.
    if (this.recentlyBridgedIds.has(event.id)) {
      return;
    }
    
    this.trackEventId(event.id);

    const outboundEvent: DomainEvent<any> = {
      ...event,
      origin: event.origin ?? 'local',
    };

    const envelope: BridgeEnvelope = {
      originContext: this.localContext,
      event: outboundEvent,
    };

    try {
      if (this.localContext === 'content-script') {
        chrome.runtime.sendMessage(envelope).catch(() => {});
      } else if (this.localContext === 'side-panel') {
        this.sendFromPanel(envelope);
      } else if (this.localContext === 'background') {
        this.broadcast(envelope);
      }
    } catch (error) {
      console.warn(`[ExtensionEventBridge] Failed to bridge event ${event.type}:`, error);
    }
  }

  /**
   * Receives an event from IPC and publishes it locally.
   */
  private handleIncomingMessage(message: any, senderOrPort?: chrome.runtime.MessageSender | chrome.runtime.Port): void {
    if (!message || !message.originContext || !message.event) {
      return;
    }

    let senderTabId: number | undefined;
    if (senderOrPort && 'tab' in senderOrPort && senderOrPort.tab?.id) {
      senderTabId = senderOrPort.tab.id;
    }

    const envelope = message as BridgeEnvelope;

    // Loop prevention: Do not accept events that originated from our own context type.
    if (envelope.originContext === this.localContext) return;

    if (this.held) {
      this.held.push(() => this.receive(envelope, senderTabId));
      return;
    }
    this.receive(envelope, senderTabId);
  }

  /**
   * Holds inbound events until `releaseInbound()`. An MV3 worker is often woken BY an
   * event, before its database is open and its subscribers exist; without this the
   * event that woke it would be lost.
   */
  public holdInbound(): void {
    this.held ??= [];
  }

  public releaseInbound(): void {
    const queued = this.held ?? [];
    this.held = null;
    queued.forEach((deliver) => deliver());
  }

  private receive(envelope: BridgeEnvelope, senderTabId: number | undefined): void {

    // We drop events this context originated and already processed locally.
    // The ONLY exception is session lifecycle events (session.started, session.ended, etc.)
    // where the originating client (side-panel or content-script) awaits the authoritative
    // confirmation from the background orchestrator.
    if (this.recentlyBridgedIds.has(envelope.event.id)) {
      if (!envelope.event.type.startsWith('session.')) {
        return;
      }
    }

    this.trackEventId(envelope.event.id);

    // Stamp inbound event with transport metadata indicating it arrived from a remote context
    const inboundEvent: DomainEvent<any> = {
      ...envelope.event,
      origin: 'remote',
      isAuthoritative: true,
    };

    // Publish to local EventBus
    this.localBus.publish(inboundEvent.type, inboundEvent);

    // If we are in the background worker and an event arrives from content-script or side-panel,
    // broadcast the authoritative event to all connected sidepanels and other tabs.
    if (this.localContext === 'background') {
      this.broadcast({ originContext: 'background', event: inboundEvent }, senderTabId);
    }
  }

  /** Background only. Never echoes an event back to the tab it came from. */
  private broadcast(envelope: BridgeEnvelope, exceptTabId?: number): void {
    const type = envelope.event.type;
    if (this.options.forwardToPanels?.(type) ?? true) {
      for (const port of this.connectedPorts) {
        try { port.postMessage(envelope); } catch { this.connectedPorts.delete(port); }
      }
    }
    if (this.options.forwardToTabs?.(type) ?? true) {
      chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
          if (tab.id && tab.id !== exceptTabId) {
            chrome.tabs.sendMessage(tab.id, envelope).catch(() => {});
          }
        }
      });
    }
  }

  private sendFromPanel(envelope: BridgeEnvelope): void {
    if (this.port) {
      try {
        this.port.postMessage(envelope);
        return;
      } catch {
        this.port = null;
      }
    }
    this.unsent.push(envelope);
    if (this.unsent.length > MAX_UNSENT) this.unsent.shift();
    this.connectPort();
  }

  /**
   * Chrome stops an idle worker after about 30 seconds and closes this port with it.
   * Connecting again wakes the worker, so the panel stays live for as long as it is open.
   */
  private connectPort(): void {
    if (this.port) return;
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: 'cognis-event-bridge' });
    } catch {
      // The extension was reloaded or removed under an open panel: this page is orphaned.
      this.options.onStatusChange?.('disconnected');
      return;
    }
    this.port = port;
    port.onMessage.addListener((message: unknown) => {
      this.reconnectDelayMs = RECONNECT_MIN_MS;
      this.handleIncomingMessage(message, port);
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError; // read it, or Chrome logs it as unchecked
      if (this.port !== port) return;
      this.port = null;
      this.options.onStatusChange?.('reconnecting');
      const delay = this.reconnectDelayMs;
      this.reconnectDelayMs = Math.min(delay * 2, RECONNECT_MAX_MS);
      setTimeout(() => this.connectPort(), delay);
    });
    for (const envelope of this.unsent.splice(0)) port.postMessage(envelope);
    this.options.onStatusChange?.('connected');
  }

  private trackEventId(id: string): void {
    this.recentlyBridgedIds.add(id);
    if (this.recentlyBridgedIds.size > this.MAX_TRACKED_IDS) {
      // FIFO eviction: Javascript Sets iterate in insertion order.
      // Deleting the first key evicts the oldest element.
      const oldestId = this.recentlyBridgedIds.keys().next().value;
      if (oldestId !== undefined) {
        this.recentlyBridgedIds.delete(oldestId);
      }
    }
  }
}
