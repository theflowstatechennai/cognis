import { useEffect, useState } from 'react';
import { PANEL_STORAGE_KEYS } from '../../../shared/KeyValueStore';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';

export type Appearance = 'system' | 'light' | 'dark';

/** `chosen`: the user picked it just now, so the colours may fade across. A stored choice applies at once. */
export function useAppearance(): { appearance: Appearance; chosen: boolean; choose: (next: Appearance) => void } {
  const { settings } = useSidepanelRuntime();
  const [appearance, setAppearance] = useState<Appearance>('system');
  const [chosen, setChosen] = useState(false);
  useEffect(() => {
    let changed = false;
    const stop = settings.watch<Appearance>(PANEL_STORAGE_KEYS.appearance, (v) => { changed = true; setAppearance(v ?? 'system'); });
    void settings.get<Appearance>(PANEL_STORAGE_KEYS.appearance).then((v) => { if (!changed && v) setAppearance(v); });
    return stop;
  }, [settings]);
  return { appearance, chosen, choose: (next) => { setChosen(true); setAppearance(next); void settings.set(PANEL_STORAGE_KEYS.appearance, next); } };
}
