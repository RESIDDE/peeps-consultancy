import { describe, expect, it } from "vitest";
import { categoryResults, cleanAnswers, GRACE_SECONDS, isOverdue, publicQuestions, scoreTest, SECTIONS, shuffleOptions, type AptitudeQuestion, type AptitudeReport } from "./aptitude";

const questions: AptitudeQuestion[] = SECTIONS.flatMap((s) =>
  Array.from({ length: s.count }, (_, i): AptitudeQuestion =>
    s.kind === "choice"
      ? { id: `${s.key}${i}`, section: s.key, kind: "choice", prompt: "p", options: ["a", "b", "c", "d"], correct: 2, explanation: "SECRET" }
      : { id: `${s.key}${i}`, section: s.key, kind: "written", prompt: "p", lookFor: "SECRET" },
  ),
);
const all = Object.fromEntries(questions.map((q) => [q.id, q.kind === "choice" ? "2" : "text"]));
const marks = (n: number) => Object.fromEntries(questions.map((q) => [q.id, n]));

describe("aptitude scoring", () => {
  it("weights add up to 100", () => expect(SECTIONS.reduce((n, s) => n + s.weight, 0)).toBe(100));
  it("gives full marks and zero", () => {
    expect(scoreTest(questions, all, marks(10))).toMatchObject({ score: 100, passed: true });
    expect(scoreTest(questions, {}, {})).toMatchObject({ score: 0, passed: false });
  });
  it("fails on choices alone and passes exactly at the mark", () => {
    expect(scoreTest(questions, all, marks(0))).toMatchObject({ score: 40, passed: false });
    expect(scoreTest(questions, all, { cv0: 10, cv1: 10 })).toMatchObject({ score: 60, passed: true });
  });
  it("grades each category on its own questions", () => {
    const { sections } = scoreTest(questions, all, { ...marks(5), leadership0: 9, communication0: 2 });
    expect(sections).toMatchObject({ reasoning: 100, leadership: 90, communication: 20, teamwork: 50 });
  });
  it("leaves out a category with no questions and still scores out of 100", () => {
    const older = questions.filter((q) => ["reasoning", "role", "cv", "scenario"].includes(q.section));
    const res = scoreTest(older, all, marks(10));
    expect(res.score).toBe(100);
    expect(res.sections).not.toHaveProperty("leadership");
    expect(scoreTest([], {}, {}).score).toBe(0);
  });
  it("says what each category score rests on", () => {
    const { sections } = scoreTest(questions, { ...all, role0: "1" }, marks(7));
    const report = { sections, written: { leadership0: { mark: 7, reason: "Took charge." } } } as unknown as AptitudeReport;
    const results = categoryResults(questions, { ...all, role0: "1" }, report);
    expect(results.map((r) => r.key)).toEqual(SECTIONS.map((s) => s.key));
    expect(results.find((r) => r.key === "role")).toMatchObject({ score: 75, basis: "3 of 4 correct." });
    expect(results.find((r) => r.key === "leadership")).toMatchObject({ score: 70, basis: "Took charge." });
  });
  it("ignores a mark given to a blank answer, and clamps silly marks", () => {
    expect(scoreTest(questions, {}, marks(10)).score).toBe(0);
    expect(scoreTest(questions, all, marks(900)).score).toBe(100);
  });
});

describe("aptitude safety", () => {
  it("never sends the answer key to the browser", () => {
    const json = JSON.stringify(publicQuestions(questions));
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("correct");
  });
  it("drops unknown ids, bad options and non-strings", () => {
    expect(cleanAnswers(questions, { reasoning0: "9", reasoning1: "1", nope: "x", cv0: 4, cv1: "  " })).toEqual({ reasoning1: "1" });
    expect(cleanAnswers(questions, null)).toEqual({});
  });
  it("keeps the right answer right after shuffling", () => {
    const q = { ...questions[0], options: ["a", "b", "RIGHT", "d"] } as Parameters<typeof shuffleOptions>[0];
    for (let i = 0; i < 50; i++) {
      const s = shuffleOptions(q);
      expect(s.options[s.correct]).toBe("RIGHT");
      expect([...s.options].sort()).toEqual([...q.options].sort());
    }
  });
  it("allows the grace period and no more", () => {
    const at = new Date(1_000_000);
    expect(isOverdue(at, 1_000_000 + GRACE_SECONDS * 1000)).toBe(false);
    expect(isOverdue(at, 1_000_001 + GRACE_SECONDS * 1000)).toBe(true);
  });
});
