import { useState } from 'react';
import type { OnboardingCompletedPayload } from '../../../core/event-bus/contracts';
import { useSidepanelRuntime } from '../../runtime/RuntimeContext';
import { ChromeMark } from '../../ui/Mark';
import { ABOUT_FIELDS, AboutField } from './AboutField';

/** First run: what Cognis does, then three optional questions, one at a time. */
export function Intro() {
  const { identity } = useSidepanelRuntime();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<OnboardingCompletedPayload>({ answer1: '', answer2: '', answer3: '' });

  if (step === 0) {
    return (
      <main className="intro">
        <div className="intro-plate"><ChromeMark /></div>
        <div className="intro-body">
          <h1>Keep thinking while you use AI</h1>
          <p>When you pause over a prompt, Cognis asks about what might be missing from it. You answer in your own words, then send.</p>
          <p>It works on ChatGPT and Claude, and everything stays on this device.</p>
          <div className="actions">
            <button type="button" className="button is-primary" onClick={() => setStep(1)}>Begin</button>
          </div>
        </div>
      </main>
    );
  }

  const field = ABOUT_FIELDS[step - 1];
  const last = step === ABOUT_FIELDS.length;
  const next = () => (last ? identity.save(answers) : setStep(step + 1));
  return (
    <main className="intro">
      <form className="intro-body" key={field.key} onSubmit={(e) => { e.preventDefault(); next(); }}>
        <p className="note">{step} of {ABOUT_FIELDS.length}</p>
        <AboutField field={field} value={answers[field.key]} autoFocus onChange={(v) => setAnswers({ ...answers, [field.key]: v })} />
        <p className="note">Optional. Used only if you let Cognis add context to your prompts, which is off to begin with.</p>
        <div className="actions">
          <button type="submit" className="button is-primary">{last ? 'Finish' : 'Next'}</button>
          <button type="button" className="text-button" onClick={() => identity.save(answers)}>Skip the rest</button>
        </div>
      </form>
    </main>
  );
}
