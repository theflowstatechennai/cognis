import { DEFAULT_SAMPLING, StateSamplingConfig } from '../../core/config/state-rules-loader';
import { StateSnapshot } from './StateSnapshot';

interface Sample { readonly at: number; readonly amount: number }

/**
 * Turns raw typing events into a snapshot of recent rhythm.
 *
 * Everything here is measured over a recent window. The observer reports typing up to
 * ten times a second, so speed taken from the gap between two events would read almost
 * every finished word as hundreds of words a minute, and deletions averaged over a whole
 * session would fade to nothing however hard the user is struggling now.
 */
export class InteractionTracker {
  private startTime = 0;
  private lastEventTime = 0;
  private lastTypingTime = 0;
  private totalChars = 0;
  private lastWordCount = 0;
  private lastRevisionDepth = 0;

  private words: Sample[] = [];
  private revisions: Sample[] = [];
  private lastPause: Sample | null = null;

  private currentWpm = 0;
  private baselineWpm = 0;
  private baselineSamples = 0;
  private lastBaselineAt = 0;

  constructor(
    private readonly emaAlpha = 0.3,
    private readonly sampling: StateSamplingConfig = DEFAULT_SAMPLING
  ) {}

  /** `wordsAlreadyThere`: text that was in the box before tracking began, so it is not read as speed. */
  public reset(now: number, wordsAlreadyThere = 0): void {
    this.startTime = now;
    this.lastEventTime = now;
    this.lastTypingTime = now;
    this.totalChars = 0;
    this.lastWordCount = wordsAlreadyThere;
    this.lastRevisionDepth = 0;
    this.words = [{ at: now, amount: 0 }];
    this.revisions = [];
    this.lastPause = null;
    this.currentWpm = 0;
    this.baselineWpm = 0;
    this.baselineSamples = 0;
    this.lastBaselineAt = 0;
  }

  public trackTyping(wordCount: number, textLength: number, revisionDepth: number, now: number): void {
    if (this.startTime === 0) this.reset(now);

    this.totalChars = textLength > 0 ? textLength : this.totalChars;

    if (revisionDepth > this.lastRevisionDepth) {
      this.revisions.push({ at: now, amount: revisionDepth - this.lastRevisionDepth });
    }
    this.lastRevisionDepth = revisionDepth;

    // A new prompt (or a deletion) lowers the count; start counting again from there.
    const added = Math.max(0, wordCount - this.lastWordCount);
    this.lastWordCount = wordCount;
    if (added > 0) {
      this.words.push({ at: now, amount: added });
      this.measureSpeed(now);
    }

    this.lastTypingTime = now;
    this.lastEventTime = now;
  }

  private measureSpeed(now: number): void {
    const start = now - this.sampling.speedWindowMs;
    // Keep the last sample before the window as its starting point.
    while (this.words.length > 2 && this.words[1].at <= start) this.words.shift();

    const spanMs = Math.max(1000, now - this.words[0].at);
    const written = this.words.slice(1).reduce((sum, w) => sum + w.amount, 0);
    this.currentWpm = Math.min(200, (written / spanMs) * 60_000); // a paste is not 5,000 wpm

    if (now - this.lastBaselineAt < this.sampling.baselineIntervalMs) return;
    this.lastBaselineAt = now;
    this.baselineSamples++;
    this.baselineWpm = this.baselineSamples === 1
      ? this.currentWpm
      : this.emaAlpha * this.currentWpm + (1 - this.emaAlpha) * this.baselineWpm;
  }

  public trackPause(durationMs: number, now: number): void {
    if (this.startTime === 0) this.reset(now);
    this.lastPause = { at: now, amount: durationMs };
    this.lastEventTime = now;
  }

  public generateSnapshot(now: number): StateSnapshot {
    if (this.startTime === 0) this.reset(now);

    const elapsedSec = Math.max(1000, now - this.startTime) / 1000;
    const windowStart = now - this.sampling.revisionWindowMs;
    this.revisions = this.revisions.filter((r) => r.at > windowStart);
    const recentRevisions = this.revisions.reduce((sum, r) => sum + r.amount, 0);
    const revisionRate = recentRevisions / Math.min(elapsedSec, this.sampling.revisionWindowMs / 1000);
    const typingVelocity = this.totalChars / elapsedSec;

    return {
      wordsPerMinute: this.currentWpm,
      baselineWpm: this.baselineWpm,
      sampleCount: this.baselineSamples,
      typingVelocity,
      rollingTypingAverage: typingVelocity,
      revisionRate,
      rollingRevisionAverage: revisionRate,
      pauseDurationMs: this.lastPause && this.lastPause.at > windowStart ? this.lastPause.amount : 0,
      idleDurationMs: now - this.lastEventTime,
      interactionDensity: typingVelocity + revisionRate,
      timestamp: now
    };
  }
}
