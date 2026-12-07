/**
 * ComposerWriter — appends user-approved text to a provider's prompt composer.
 *
 * What & why: Think-through's "Add to my prompt" (ADR-025) needs to put text the
 * user chose into the ChatGPT/Claude composer. This is the single place that
 * knows how, extracted from the retired ghost-text overlay's `insertText` technique.
 *
 * Hard rules (ADR-025 §2, §6):
 *   - APPEND ONLY. It never replaces or selects existing user text.
 *   - It NEVER submits. It does not touch the submit button, dispatch Enter, or
 *     call form.submit(); the user presses Send themselves.
 *   - It NEVER logs the text it is given, and returns only a result code.
 *   - Whether a provider may use it at all is decided by the caller's per-provider
 *     gate (live-browser verification + terms review). This class is mechanism only.
 *
 * `document.execCommand('insertText')` is deprecated but functional in Chromium and
 * keeps the browser's undo stack, so Ctrl+Z reverts an insertion. If it is rejected
 * the caller falls back to Copy.
 */

export type ComposerWriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'empty_text' | 'composer_not_found' | 'insert_rejected' };

export interface ComposerWriterOptions {
  /** Inserted between existing composer text and the new text. */
  readonly separator?: string;
  /** Injectable for tests; defaults to the global document. */
  readonly doc?: Document;
}

const DEFAULT_SEPARATOR = '\n';

export class ComposerWriter {
  private readonly doc: Document;
  private readonly separator: string;

  constructor(options: ComposerWriterOptions = {}) {
    this.doc = options.doc ?? document;
    this.separator = options.separator ?? DEFAULT_SEPARATOR;
  }

  public appendAtEnd(composerSelector: string, text: string): ComposerWriteResult {
    if (text.trim().length === 0) {
      return { ok: false, reason: 'empty_text' };
    }
    const node = this.doc.querySelector(composerSelector) as HTMLElement | null;
    if (!node) {
      return { ok: false, reason: 'composer_not_found' };
    }

    return 'value' in node
      ? this.appendToTextControl(node as HTMLInputElement | HTMLTextAreaElement, text)
      : this.appendToEditable(node, text);
  }

  private appendToTextControl(el: HTMLInputElement | HTMLTextAreaElement, text: string): ComposerWriteResult {
    const existing = el.value || '';
    const next = existing.length === 0 || existing.endsWith('\n') ? existing + text : existing + this.separator + text;
    // Use the native setter so React-controlled inputs observe the change.
    const proto = Object.getPrototypeOf(el) as object;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, next);
    else el.value = next;
    const EventCtor = this.doc.defaultView?.Event ?? Event;
    el.dispatchEvent(new EventCtor('input', { bubbles: true }));
    return el.value === next ? { ok: true } : { ok: false, reason: 'insert_rejected' };
  }

  private appendToEditable(node: HTMLElement, text: string): ComposerWriteResult {
    const view = this.doc.defaultView;
    const selection = view?.getSelection();
    if (!selection) {
      return { ok: false, reason: 'insert_rejected' };
    }

    node.focus();
    const range = this.doc.createRange();
    range.selectNodeContents(node);
    range.collapse(false); // caret at the very end; nothing is selected
    selection.removeAllRanges();
    selection.addRange(range);

    const existing = node.innerText ?? node.textContent ?? '';
    const prefix = existing.trim().length === 0 || existing.endsWith('\n') ? '' : this.separator;
    const accepted = this.doc.execCommand?.('insertText', false, prefix + text) ?? false;
    return accepted ? { ok: true } : { ok: false, reason: 'insert_rejected' };
  }
}
