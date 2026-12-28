import { spell } from '../../ui/time';
import { StateSpan, STATE_WORDS, KnownState } from './states';

const KNOWN: readonly KnownState[] = ['stretch', 'coasting', 'overload'];

/** The session drawn as one strip of time, coloured by estimated state. */
export function StateRibbon({ spans }: { spans: readonly StateSpan[] }) {
  if (spans.length === 0) return null;
  const from = spans[0].from;
  const total = Math.max(1, spans[spans.length - 1].to - from);
  const totals = KNOWN
    .map((state) => ({ state, ms: spans.filter((s) => s.state === state).reduce((sum, s) => sum + s.to - s.from, 0) }))
    .filter((t) => t.ms > 0);
  return (
    <figure className="ribbon">
      <svg viewBox="0 0 1000 14" preserveAspectRatio="none" role="img"
        aria-label={totals.length ? totals.map((t) => `${STATE_WORDS[t.state].name} ${spell(t.ms)}`).join(', ') : 'No state estimated yet'}>
        {spans.map((s) => (
          <rect key={s.from} className={`fill-${s.state}`} x={((s.from - from) / total) * 1000} width={((s.to - s.from) / total) * 1000} height="14" />
        ))}
      </svg>
      {totals.length > 0 && (
        <figcaption>
          {totals.map((t) => <span key={t.state}><i className={`dot fill-${t.state}`} />{STATE_WORDS[t.state].name} {spell(t.ms)}</span>)}
        </figcaption>
      )}
    </figure>
  );
}
