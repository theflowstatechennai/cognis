/** What each flag from the wording rules asks the reader to do. Flags that need no action are left out. */
const CHECKS: ReadonlyArray<readonly [flag: string, check: string]> = [
  ['unclosed_markdown', 'It looks cut off. The end may be missing.'],
  ['admits_limitation', 'It says it is missing information. Can you supply it?'],
  ['assumption_heavy', 'It leans on several assumptions. Which one would change the answer if it were wrong?'],
  ['shallow_directive', 'It tells you what to do without showing why. Can you say why it is right?'],
  ['incomplete_response', 'It hedges in several places. Which of those matter to you?'],
];

export function answerChecks(flags: readonly string[]): string[] {
  return CHECKS.filter(([flag]) => flags.includes(flag)).map(([, check]) => check);
}
