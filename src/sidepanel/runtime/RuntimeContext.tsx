import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { SidepanelContainer } from './container';

const SidepanelRuntimeContext = createContext<SidepanelContainer | null>(null);

export function SidepanelRuntimeProvider({ container, children }: { container: SidepanelContainer; children?: ReactNode }) {
  return <SidepanelRuntimeContext.Provider value={container}>{children}</SidepanelRuntimeContext.Provider>;
}

export function useSidepanelRuntime(): SidepanelContainer {
  const container = useContext(SidepanelRuntimeContext);
  if (!container) throw new Error('[Cognis] useSidepanelRuntime() needs a <SidepanelRuntimeProvider> above it.');
  return container;
}
