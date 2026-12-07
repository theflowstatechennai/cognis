/**
 * Installs a jsdom window as the global DOM for React tests.
 *
 * IMPORT THIS FIRST in a test file (before `react` / `react-dom`). React DOM decides
 * at module load whether it is in a browser (`canUseDOM`); if `window` does not
 * exist yet it silently disables its `input` event handling, and controlled inputs
 * stop reacting to typing. ES imports run in order, so a first-line side-effect
 * import is enough.
 */
import { JSDOM } from 'jsdom';

export const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://sidepanel.test/' });

Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
});
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/** A fresh, empty mount point in the shared document. */
export function newContainer(): HTMLElement {
  const el = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(el);
  return el as unknown as HTMLElement;
}
