# Think-through: evaluation plan (DRAFT)

**Status:** proposed with ADR-025. **Principle:** an answer is not an outcome. More answers do not show that Think-through works. They may only show that the cards are easy to click. This plan is built so that no single usage metric can be read as success.

## 1. What exists as a baseline, and what does not

- **No numeric baseline for the old ghost-text experience is recorded anywhere in `docs/`.** The M11/M12 audits describe the measurement design, not results. M12 was blocked because the data was insufficient.
- The user's own IndexedDB holds `ghosttext.*` rows. A one-off descriptive export (displayed / accepted / dismissed counts per gap type) can be taken before P1 removes the Export Telemetry button. It is a historical reference only, labelled **not comparable** to Think-through, for three reasons: a different surface, a different denominator (an overlay was always in view; a card may never be seen), and different signals.
- **The real baseline is a control condition** (§4), because nothing else measures what happens without the intervention.

## 2. Questions the evaluation must answer

| # | Question | Why it is not answered by usage counts |
|---|---|---|
| Q1 | Do users see the questions? | A closed or hidden panel makes every downstream rate meaningless. |
| Q2 | Do they engage with the questions that they see, and is that engagement considered or reflexive? | Quick answers and quick skips are both cheap. |
| Q3 | Do users judge the questions useful? | Usage is not usefulness. |
| Q4 | Does the work change what users send, or the result they get? | This is the actual claim of the product. |
| Q5 | Does the feature cost anything? (interruption, abandonment, overhead) | An effective feature can still be a net loss. |

## 3. Measures

**Funnel (all event-derived, no text). Denominator for rates is *viewed*, never *suggested*.**

| Measure | Definition | Events |
|---|---|---|
| Exposure | suggested / viewed / never viewed | `suggested`, `viewed` |
| View rate | viewed ÷ suggested | |
| Answer rate | answered ÷ viewed | `answered` |
| Skip rate | skipped ÷ viewed | `skipped` |
| Not-relevant rate | dismissed(not_relevant) ÷ viewed | `dismissed` |
| Expiry rate | dismissed(expired \| superseded) ÷ suggested | |
| Carry-over rate | added_to_prompt(ok) ÷ answered, split insert / clipboard | `added_to_prompt` |
| Dwell | time from viewed to resolve, bucketed | timestamps |

**Reading the funnel safely.** Report the answer, skip and not-relevant rates together, never one alone. A very high answer rate with very short dwell and a short length bucket is read as low engagement, not success. Answer rate and skip rate are never combined into a score.

**Usefulness**

- Optional one-tap `thinkthrough.rated` (helpful / not) on a resolved card. It is optional, shown on at most a fraction of cards, and reported with its response rate, since non-responders are not neutral.
- Per-gap-type breakdown: a question type that is always skipped may be a poor question, not a bad idea.

**Task outcome proxies (weak by design; say so in every report)**

- Gap persistence: does `gap.detected` for a given gap type recur in later prompts of the same task? Fewer recurrences after answering is a *candidate* signal. It can also mean the user learned to avoid the heuristic's trigger words.
- Revision depth and prompt length at send, compared between conditions.
- Response-quality scores (`response.analysis.completed`: structure, reasoning, completeness). These are heuristic estimates, not measurements of understanding.
- The north-star metric (|Q_unassisted − Q_enriched| → 0) is **not computed anywhere in the code**, so V1 cannot claim to move it.

**Cost / counter-metrics (watch these in every report)**

- Prompts abandoned (`prompt.cancelled`), time-to-send, sessions where the user turned the badge off or never opened the panel, and the per-session count of cards shown.
- Badge exposure: cards viewed within X seconds of a badge update versus without a badge.

## 4. Design: assigned condition, actual exposure and user control

User control and randomisation are reconciled by **recording three different things and never merging them**:

| Concept | Meaning | Recorded as |
|---|---|---|
| **Assigned condition** | What randomisation decided for the session: `on`, `off`, or `none` (not in the study) | `thinkthrough.condition_assigned` |
| **User override** | A deliberate user action that changes visibility during the session (`enabled` / `disabled`), with its time | `thinkthrough.condition_overridden` |
| **Actual exposure** | What the user could and did see: `suggested` / `viewed` events, and for withheld opportunities `withheld` | `thinkthrough.suggested`, `viewed`, `withheld` |

### 4.1 Rules

1. **Study participation is opt-in and explicit.** A user who has not joined the study is never randomised: every session has `assigned = none`, Think-through is simply on, and those sessions are **excluded from every causal comparison**. They are still usable for the descriptive funnel and cost metrics.
2. **Participants keep full control.** Participants can always turn Think-through on or off for the current session from the panel, and can leave the study at any time (future sessions become `none`). Control is never gated behind the assignment.
3. **The assignment is made once, by the background, at `session.started`.** It uses permuted blocks of 2 within user (so on/off sessions stay balanced), stratified by task category from the TaskPicker, and the first block's order is itself randomised. The mechanism and its version are stored with the assignment, and nothing in user behaviour can affect it.
4. **In `off` sessions the engine still runs and records `withheld`** (gap type and question id only, no text). This gives control sessions the same count of eligible opportunities, so exposure is comparable, and lets us see how often the user overrides.
5. **An override never rewrites the assignment.** The session stays `assigned = on` or `off`. The override is recorded separately with its timestamp, and exposure before and after the override is separable.

### 4.2 Analysis populations (all declared in advance)

| Population | Definition | Role |
|---|---|---|
| **Intention-to-treat (ITT)** | Sessions grouped by **assigned** condition, regardless of overrides or exposure | **Primary comparison.** It is the only analysis that preserves the randomisation. |
| **Compliance report** | Per arm: share of sessions with an override, share of `on` sessions where no card was ever `viewed`, share of `off` sessions that were switched on | Always reported next to ITT. High crossover is a finding, not a nuisance. |
| **Exposure-based (as-treated / per-protocol)** | Grouped by what was actually seen | **Secondary and exploratory, labelled observational.** Users who choose to enable or view cards differ from those who do not. This is not a randomised comparison and must not be reported as one. |
| **Clean subset** | Sessions with no override | Sensitivity check only. |

Sessions in which the user manually enabled Think-through are **never pooled with randomly assigned `on` sessions**. They count in the arm they were assigned to (ITT) and are flagged as crossover.

### 4.3 Remaining interpretation limits

- **Carry-over:** a user who learned from `on` sessions may behave differently in later `off` sessions. Session order is randomised, session index is recorded, and the plan states that effects may be diluted. A washout cannot be guaranteed.
- **Contamination by the host product:** the user also sees the chat AI's own suggestions in both arms.
- **Small samples:** the first release is a pilot. It reports exposure, funnel shape, compliance and cost descriptively, and does not claim effects.
- **Pre-specification:** the primary outcome, the minimum interesting effect, the analysis populations above and the stopping rule are written down before data collection. Any later change is recorded as a deviation.

## 5. Interpretation rules

- A rising answer rate is **not** evidence of benefit.
- A falling skip rate is **not** evidence of benefit.
- A benefit claim requires a movement in an outcome proxy, in the right direction, that holds in the on-versus-off comparison *and* does not coincide with a worse counter-metric.
- Every report states: denominator, number of users, number of sessions, and that outcome proxies are estimates.
- A result is reported on ITT first. Any exposure-based result is reported separately and labelled observational.
- Per ADR-024's lesson, the unit of analysis is the user, not the event. Many events from one user are not independent evidence.

## 6. Instrumentation requirements (feed P3/P4)

- `thinkthrough.viewed` fires only when the card is on screen **and** `document.visibilityState === 'visible'` for at least a minimum dwell (to be set in P3 and recorded in config).
- Every event carries `interventionId` for joining. No event carries text.
- The three condition events in §4 are produced by the background (assignment) and the panel (override). `withheld` is produced by the engine in `off` sessions.
- The `GapProfile` and `GlobalAnalyticalProfile` projections keep legacy and new counters in separate fields, so history is never silently mixed.
- The evaluation report is produced from a background query over the projections (never from the panel opening IndexedDB).

## 7. What this replaces

M11 (attribution and measurement) and the M12 GLMM gate (ADR-024) targeted the in-page overlay. They are retired for V1 and are **not** carried forward. Their lesson is: pre-specify the effect size, size the study first, treat the user as the unit, and do not read behavioural signals as quality.

## 8. Open items

- Minimum dwell for `viewed` is provisional at 1000 ms (`minViewDwellMs` in `think_through_questions.json`).
- No cross-session evaluation report or query exists yet. The per-session projection (`thinkthrough-session-v1`) holds the counters; the report is a separate piece of work.
- Where the study-participation flag is stored (a user setting in `chrome.storage`, mirrored in the assignment event).
- The minimum number of sessions per user before a user contributes to a paired comparison.
- Who owns analysis (the Architecture Lead assigns).
