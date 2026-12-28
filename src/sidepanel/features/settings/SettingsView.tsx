import { useEffect, useState } from 'react';
import type { OnboardingCompletedPayload } from '../../../core/event-bus/contracts';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { useStore } from '../../runtime/Store';
import { Switch } from '../../ui/Switch';
import { ABOUT_FIELDS, AboutField } from '../onboarding/AboutField';
import type { Appearance } from './useAppearance';
import { Glide } from '../../ui/Glide';

const BLANK: OnboardingCompletedPayload = { answer1: '', answer2: '', answer3: '' };

export function SettingsView({ appearance, onAppearance, onClose }: {
  appearance: Appearance; onAppearance: (next: Appearance) => void; onClose: () => void;
}) {
  const { enrichmentSettings, thinkThroughSettings } = useSidepanelRuntime();
  const [enrich, setEnrich] = useSetting(false, () => enrichmentSettings.getEnabled(), (v) => enrichmentSettings.setEnabled(v));
  const [badge, setBadge] = useSetting(true, () => thinkThroughSettings.getBadgeEnabled(), (v) => thinkThroughSettings.setBadgeEnabled(v));
  const [study, setStudy] = useSetting(
    false, async () => (await thinkThroughSettings.getStudyEnrollment()).optedIn, (v) => thinkThroughSettings.setStudyEnrollment(v)
  );

  return (
    <Glide className="stack">
      <section className="picker-head">
        <h1>Settings</h1>
        <button type="button" className="text-button" onClick={onClose}>Done</button>
      </section>

      <section>
        <h2>Prompts</h2>
        <Switch label="Add context to my prompts" checked={enrich} onChange={setEnrich}
          hint="When you press send, Cognis puts a few lines in front of your text: what you are working on, what you told it about yourself, and what may be missing. Off, your prompts go out exactly as you wrote them." />
      </section>

      <AboutYou />

      <section>
        <h2>Questions</h2>
        <Switch label="Count on the toolbar icon" checked={badge} onChange={setBadge}
          hint="Shows how many questions are waiting while this panel is closed." />
        <Switch label="Help test whether questions work" checked={study} onChange={setStudy}
          hint="Each new session is randomly set to ask questions or not, so the two can be compared. You can still turn questions on or off yourself." />
      </section>

      <section>
        <h2>Appearance</h2>
        <div className="choices" role="radiogroup" aria-label="Appearance">
          {(['system', 'light', 'dark'] as const).map((option) => (
            <button key={option} type="button" role="radio" aria-checked={appearance === option} onClick={() => onAppearance(option)}>
              {{ system: 'Match device', light: 'Light', dark: 'Dark' }[option]}
            </button>
          ))}
        </div>
      </section>

      <YourData />
    </Glide>
  );
}

function useSetting(initial: boolean, read: () => Promise<boolean>, write: (v: boolean) => Promise<void>): [boolean, (v: boolean) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    let alive = true;
    void read().then((v) => { if (alive) setValue(v); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [value, (next) => { setValue(next); void write(next); }];
}

function AboutYou() {
  const { identity: store } = useSidepanelRuntime();
  const { answers } = useStore(store);
  const [draft, setDraft] = useState(answers ?? BLANK);
  const [saved, setSaved] = useState(false);
  const changed = JSON.stringify(draft) !== JSON.stringify(answers ?? BLANK);
  return (
    <section>
      <h2>About you</h2>
      <p className="note">Used only when Cognis adds context to your prompts. Leave anything blank.</p>
      <form className="about" onSubmit={(e) => { e.preventDefault(); store.save(draft); setSaved(true); }}>
        {ABOUT_FIELDS.map((field) => (
          <AboutField key={field.key} field={field} value={draft[field.key]}
            onChange={(v) => { setSaved(false); setDraft({ ...draft, [field.key]: v }); }} />
        ))}
        <div className="actions">
          <button type="submit" className="button" disabled={!changed}>Save</button>
          <span className="note" role="status">{saved && !changed && <span className="fade">Saved.</span>}</span>
        </div>
      </form>
    </section>
  );
}

function YourData() {
  const { queries, session, identity } = useSidepanelRuntime();
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState('');

  const save = async () => {
    try {
      const { data } = await queries.query({ type: 'DATA_EXPORT' });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = Object.assign(document.createElement('a'), { href: url, download: `cognis-${new Date().toISOString().slice(0, 10)}.json` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setStatus('Saved to your downloads.');
    } catch {
      setStatus('That did not work. Nothing was changed. Try again.');
    }
  };
  const erase = async () => {
    setConfirming(false);
    try {
      await queries.query({ type: 'DATA_CLEAR' });
      session.set(null);
      await identity.reset();
    } catch {
      setStatus('That did not work. Your data may not have been deleted. Try again.');
    }
  };

  return (
    <section>
      <h2>Your data</h2>
      <p>Everything stays on this device. Cognis keeps counts, times and which questions came up. It never keeps your prompts, the answers you get, or what you write in Think. Raw activity is deleted after 90 days.</p>
      {confirming ? (
        <div className="confirm" role="alertdialog" aria-label="Delete everything?">
          <p>Delete your whole record and what you told Cognis about yourself? This cannot be undone.</p>
          <div className="actions">
            <button type="button" className="button is-danger" onClick={() => void erase()}>Delete everything</button>
            <button type="button" className="button" autoFocus onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button" onClick={() => void save()}>Save a copy</button>
          <button type="button" className="button" onClick={() => { setStatus(''); setConfirming(true); }}>Delete everything</button>
        </div>
      )}
      <p className="note" role="status">{status && <span key={status} className="fade">{status}</span>}</p>
    </section>
  );
}
