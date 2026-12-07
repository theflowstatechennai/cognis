/**
 * ThinkThroughEngine selftest.
 *
 * Framework-free and fixture-injected, so behaviour is verified deterministically,
 * independent of the shipped question bank (which is also checked for integrity at
 * the end). Run: npx tsx src/engines/thinkthrough/ThinkThroughEngine.selftest.ts
 */
import { EventBus } from "../../core/event-bus/EventBus";
import { createDomainEvent } from "../../core/event-bus/createDomainEvent";
import { toSessionId, toEventId, toTimestamp } from "../../core/types/session.types";
import { GapType } from "../../core/types/gap.types";
import { ThinkThroughQuestionsConfig, getThinkThroughConfig, resolveQuestion } from "../../core/config/think-through-questions-loader";
import { ThinkThroughEngine } from "./ThinkThroughEngine";

class Checker {
  passed = 0;
  failed = 0;
  readonly failures: string[] = [];
  ok(cond: boolean, label: string): void {
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(label); }
  }
  eq(actual: unknown, expected: unknown, label: string): void {
    this.ok(actual === expected, `${label} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

const FIXTURE: ThinkThroughQuestionsConfig = {
  version: "0.0.0",
  settings: {
    pauseThresholdMs: 1200, gapRecencyMs: 8000, maxPendingQuestions: 2,
    reSuggestCooldownMs: 60_000, expireAfterMs: 120_000, maxQuestionLength: 160, minViewDwellMs: 1000,
  },
  dimensions: {
    intentionality: { label: "Goal", questions: [{ id: "intentionality.1", text: "g1" }, { id: "intentionality.2", text: "g2" }] },
    audience: { label: "Audience", questions: [{ id: "audience.1", text: "a1" }, { id: "audience.2", text: "a2" }] },
    constraint: { label: "Constraints", questions: [{ id: "constraint.1", text: "c1" }] },
    stakes: { label: "Stakes", questions: [{ id: "stakes.1", text: "s1" }] },
    assumption: { label: "Assumptions", questions: [{ id: "assumption.1", text: "as1" }] },
    mechanism: { label: "Approach", questions: [{ id: "mechanism.1", text: "m1" }] },
    temporal: { label: "Timing", questions: [{ id: "temporal.1", text: "t1" }] },
    second_order: { label: "Knock-on", questions: [{ id: "second_order.1", text: "so1" }] },
  },
};

function harness(config = FIXTURE) {
  const bus = new EventBus({ report: () => {} });
  let now = 1_000_000;
  let n = 0;
  const ids = () => toEventId(`id-${n++}`);
  const out: any[] = [];
  for (const t of ["thinkthrough.suggested", "thinkthrough.withheld", "thinkthrough.dismissed"] as const) {
    bus.subscribe(t, (e) => out.push(e));
  }
  const engine = new ThinkThroughEngine(bus, { config, clock: () => toTimestamp(now), idFactory: ids });
  engine.start();
  const sid = toSessionId("tt-s1");
  const pub = (type: any, payload: any, session = sid) =>
    bus.publish(type, createDomainEvent(type, session, "test", payload, { clock: () => toTimestamp(now), idFactory: ids }) as any);
  const h = {
    bus, engine, sid, out,
    advance: (ms: number) => { now += ms; },
    now: () => now,
    start: (session = sid) => pub("session.started", { platform: "test" }, session),
    gap: (gapType: GapType, confidence = 0.8, session = sid) => pub("gap.detected", { gapType, confidence }, session),
    pause: (ms = 1500, session = sid) => pub("pause.detected", { durationMs: ms, textLength: 50 }, session),
    pub,
    of: (type: string) => out.filter((e) => e.type === type),
  };
  return h;
}

async function main(): Promise<void> {
  const c = new Checker();

  // 1) gap + pause -> suggested, ids only
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    const s = h.of("thinkthrough.suggested");
    c.eq(s.length, 1, "a pause after a gap suggests one question");
    c.eq(s[0].payload.gapType, "audience", "targets the detected gap");
    c.eq(s[0].payload.questionId, "audience.1", "first question from the bank");
    c.eq(Object.keys(s[0].payload).sort().join(","), "gapType,interventionId,questionId", "payload carries ids only (no text field)");
  }

  // 2) no suggestion without the preconditions
  {
    const h = harness(); h.start();
    h.pause();
    c.eq(h.out.length, 0, "pause with no gap does nothing");
    h.gap("audience"); h.pause(500);
    c.eq(h.out.length, 0, "a short pause does nothing");
    h.advance(9000); h.pause();
    c.eq(h.out.length, 0, "a stale gap (beyond recency) does nothing");
    const h2 = harness(); h2.start();
    h2.gap("audience", 0.8, toSessionId("other")); h2.pause();
    c.eq(h2.out.length, 0, "a gap from another session does nothing");
  }

  // 3) no duplicate pending; cooldown; rotation
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    h.advance(1000); h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 1, "no second question while one is pending for the gap");
    const first = h.of("thinkthrough.suggested")[0];
    h.pub("thinkthrough.answered", { interventionId: first.payload.interventionId, gapType: "audience", answerLengthBucket: "short" });
    h.advance(1000); h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 1, "cooldown blocks re-offer right after an answer");
    h.advance(61_000); h.gap("audience"); h.pause();
    const s = h.of("thinkthrough.suggested");
    c.eq(s.length, 2, "after the cooldown the gap can be offered again");
    c.eq(s[1].payload.questionId, "audience.2", "the next offer rotates to a different question");
  }

  // 4) cap supersedes the oldest
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    h.advance(1000); h.gap("constraint"); h.pause();
    h.advance(1000); h.gap("stakes"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 3, "third gap is still suggested");
    const d = h.of("thinkthrough.dismissed");
    c.eq(d.length, 1, "exceeding maxPendingQuestions dismisses one");
    c.eq(d[0].payload.reason, "superseded", "the dismissal reason is superseded");
    c.eq(d[0].payload.gapType, "audience", "the oldest pending question is the one superseded");
  }

  // 5) expiry
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    h.advance(130_000); h.gap("stakes"); h.pause();
    const d = h.of("thinkthrough.dismissed");
    c.ok(d.some((e) => e.payload.reason === "expired" && e.payload.gapType === "audience"), "an unresolved question expires");
  }

  // 6) session end dismisses all pending
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    h.advance(1000); h.gap("constraint"); h.pause();
    h.pub("session.ended", { reason: "user" });
    const d = h.of("thinkthrough.dismissed").filter((e) => e.payload.reason === "session_ended");
    c.eq(d.length, 2, "session end dismisses every pending question");
  }

  // 7) conditions
  {
    const h = harness(); h.start();
    h.pub("thinkthrough.condition_assigned", { assigned: "off", mechanism: "test", stratum: "none" });
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 0, "assigned off: nothing is suggested");
    const w = h.of("thinkthrough.withheld");
    c.eq(w.length, 1, "assigned off: the eligible question is recorded as withheld");
    c.eq(w[0].payload.reason, "assigned_off", "withheld reason is assigned_off");
    c.eq(Object.keys(w[0].payload).sort().join(","), "gapType,questionId,reason", "withheld payload carries ids only");
    h.advance(1000); h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.withheld").length, 1, "withheld opportunities respect the same cooldown");
  }
  {
    const h = harness(); h.start();
    h.pub("thinkthrough.condition_assigned", { assigned: "off", mechanism: "test", stratum: "none" });
    h.pub("thinkthrough.condition_overridden", { to: "enabled" });
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 1, "assigned off + user enabled: suggested (a crossover, still recorded as assigned off)");
  }
  {
    const h = harness(); h.start();
    h.pub("thinkthrough.condition_assigned", { assigned: "on", mechanism: "test", stratum: "none" });
    h.pub("thinkthrough.condition_overridden", { to: "disabled" });
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 0, "assigned on + user disabled: not suggested");
    c.eq(h.of("thinkthrough.withheld")[0]?.payload.reason, "user_disabled", "withheld reason is user_disabled");
  }
  {
    const h = harness(); h.start();
    h.pub("thinkthrough.condition_assigned", { assigned: "off", mechanism: "test", stratum: "none" });
    h.pub("thinkthrough.condition_overridden", { to: "disabled" });
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.withheld")[0]?.payload.reason, "assigned_off", "assigned off + disabled keeps the reason assigned_off");
  }
  {
    const h = harness(); h.start();
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 1, "assigned none (not in the study): questions are shown");
    h.pub("session.started", { platform: "test" }, toSessionId("tt-s2"));
    h.pub("thinkthrough.condition_overridden", { to: "disabled" }, toSessionId("tt-s2"));
    h.pub("session.started", { platform: "test" }, toSessionId("tt-s3"));
    h.gap("stakes", 0.8, toSessionId("tt-s3")); h.pause(1500, toSessionId("tt-s3"));
    c.ok(h.of("thinkthrough.suggested").some((e) => e.payload.gapType === "stakes"), "an override does not carry into the next session");
  }

  // 8) cross-tab: another tab's suggestion prevents a duplicate
  {
    const h = harness(); h.start();
    h.pub("thinkthrough.suggested", { interventionId: "remote-1", gapType: "audience", questionId: "audience.1" });
    h.gap("audience"); h.pause();
    c.eq(h.of("thinkthrough.suggested").length, 1, "only the remote suggestion exists; no duplicate is created locally");
  }

  // 9) strongest recent gap wins
  {
    const h = harness(); h.start();
    h.gap("audience", 0.5); h.gap("constraint", 0.9); h.pause();
    c.eq(h.of("thinkthrough.suggested")[0]?.payload.gapType, "constraint", "the strongest recent gap is targeted");
  }

  // 10) latency budget (<200 ms, Constitution v1.2) and determinism
  {
    const h = harness(); h.start();
    h.gap("audience");
    const t0 = performance.now();
    h.pause();
    const dt = performance.now() - t0;
    c.ok(dt < 200, `question selection is within the 200 ms budget (took ${dt.toFixed(2)} ms)`);
    const run = () => { const x = harness(); x.start(); x.gap("audience"); x.pause(); return JSON.stringify(x.out.map((e) => [e.type, e.payload])); };
    c.eq(run(), run(), "the same inputs give the same output (deterministic)");
  }

  // 11) shipped bank integrity
  {
    const bank = getThinkThroughConfig();
    const ids = new Set<string>();
    let dup = false; let tooLong = false; let unresolved = false;
    for (const gap of Object.keys(bank.dimensions) as GapType[]) {
      for (const q of bank.dimensions[gap].questions) {
        if (ids.has(q.id)) dup = true;
        ids.add(q.id);
        if (q.text.length > bank.settings.maxQuestionLength) tooLong = true;
        if (!q.id.startsWith(`${gap}.`)) unresolved = true;
        if (resolveQuestion(q.id)?.text !== q.text) unresolved = true;
      }
    }
    c.ok(!dup, "shipped bank: question ids are unique");
    c.ok(!tooLong, "shipped bank: every question is within maxQuestionLength");
    c.ok(!unresolved, "shipped bank: ids carry their gap prefix and resolve back to their text");
    c.eq(Object.keys(bank.dimensions).length, 8, "shipped bank: all 8 gap types are present");
  }

  if (c.failed > 0) {
    console.error(`[ThinkThroughEngine.selftest] FAILED: ${c.failed} failures`);
    for (const f of c.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`[ThinkThroughEngine.selftest] PASSED: ${c.passed} checks`);
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
