import './panel.css';
import type { SidepanelContainer } from './runtime/container';
import { SidepanelRuntimeProvider } from './runtime/RuntimeContext';
import { Shell } from './ui/Shell';

/** The whole panel. The extension and the web preview render exactly this. */
export function App({ container }: { container: SidepanelContainer }) {
  return <SidepanelRuntimeProvider container={container}><Shell /></SidepanelRuntimeProvider>;
}
