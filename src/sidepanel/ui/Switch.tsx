import { useId } from 'react';
import type { ReactNode } from 'react';

export function Switch({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: ReactNode; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="setting">
      <div>
        <div id={id} className="setting-name">{label}</div>
        {hint && <p className="note">{hint}</p>}
      </div>
      <button type="button" role="switch" className="switch" aria-checked={checked} aria-labelledby={id}
        disabled={disabled} onClick={() => onChange(!checked)}><span /></button>
    </div>
  );
}
