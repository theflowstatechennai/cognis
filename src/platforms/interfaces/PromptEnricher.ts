export interface PromptEnricher {
  /**
   * Whether the user has switched enrichment on. Read synchronously when they press send,
   * because the host page's event can only be held back in the same tick.
   */
  isEnabled(): boolean;
  enrich(rawText: string, sessionId: string): Promise<string>;
}
