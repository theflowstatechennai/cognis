import { useId } from 'react';
import type { OnboardingCompletedPayload } from '../../../core/event-bus/contracts';

export interface AboutFieldInfo {
  readonly key: keyof OnboardingCompletedPayload;
  readonly question: string;
  readonly examples: readonly string[];
}

export const ABOUT_FIELDS: readonly AboutFieldInfo[] = [
  { key: 'answer1', question: 'What do you do?', examples: ['Student', 'Engineer', 'Writer', 'Researcher', 'Founder'] },
  { key: 'answer2', question: 'How do you like answers written?', examples: ['Short and direct', 'Step by step', 'With examples', 'With the trade-offs'] },
  { key: 'answer3', question: 'What do you want to get better at?', examples: ['Asking clearer questions', 'Checking answers', 'Deciding for myself', 'Explaining my reasoning'] },
];

export function AboutField({ field, value, onChange, autoFocus }: {
  field: AboutFieldInfo; value: string; onChange: (value: string) => void; autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className="about-field">
      <label htmlFor={id}>{field.question}</label>
      <input id={id} className="field" value={value} maxLength={120} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      <div className="examples">
        {field.examples.map((example) => (
          <button key={example} type="button" aria-pressed={value === example} onClick={() => onChange(value === example ? '' : example)}>{example}</button>
        ))}
      </div>
    </div>
  );
}
