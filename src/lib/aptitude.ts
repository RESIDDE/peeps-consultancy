/**
 * The aptitude test: its shape, its rules and its arithmetic. Pure, so it is tested
 * directly and safe to import from client components.
 *
 * The AI writes the questions and marks the written answers. Everything that decides an
 * outcome (the multiple-choice marking, the weighting, the pass mark) happens here.
 */

export const APTITUDE_MINUTES = 45;
export const PASS_MARK = 60;
/** Allowance after the clock runs out, for the final submit to travel. */
export const GRACE_SECONDS = 30;
export const MAX_ANSWER_CHARS = 2500;

/**
 * The categories a candidate is graded on. Each question belongs to one. The names follow
 * the PEEPs interview rubric in `taxonomy.ts`, so a test reads across to the interview.
 */
export const SECTIONS = [
  { key: "reasoning", label: "Reasoning", kind: "choice", count: 4, weight: 15, note: "Numbers, logic and reading carefully" },
  { key: "role", label: "Job knowledge", kind: "choice", count: 4, weight: 25, note: "What the job needs you to know" },
  { key: "cv", label: "Experience", kind: "written", count: 2, weight: 20, note: "Work you describe in your CV" },
  { key: "scenario", label: "Problem solving", kind: "written", count: 1, weight: 8, note: "Working through a problem from the job" },
  { key: "communication", label: "Communication", kind: "written", count: 1, weight: 8, note: "Getting a message across clearly" },
  { key: "leadership", label: "Leadership", kind: "written", count: 1, weight: 8, note: "Taking ownership and helping others do well" },
  { key: "teamwork", label: "Teamwork", kind: "written", count: 1, weight: 8, note: "Working with other people" },
  { key: "professionalism", label: "Professionalism", kind: "written", count: 1, weight: 8, note: "Honesty, reliability and conduct" },
] as const;
type Section = (typeof SECTIONS)[number];
export type SectionKey = Section["key"];
export type WrittenSectionKey = Extract<Section, { kind: "written" }>["key"];
export const QUESTION_COUNT = SECTIONS.reduce((n, s) => n + s.count, 0);

/**
 * preparing: the AI is writing it. ready: written, clock not started.
 * submitted: handed in, awaiting marks. graded: finished.
 */
export type AptitudeStatus = "preparing" | "ready" | "in_progress" | "submitted" | "graded";

export interface ChoiceQuestion {
  id: string;
  section: SectionKey;
  kind: "choice";
  prompt: string;
  options: string[];
  correct: number;
  explanation: string;
}
export interface WrittenQuestion {
  id: string;
  section: SectionKey;
  kind: "written";
  prompt: string;
  /** What a strong answer contains. For the marker and staff, never the candidate. */
  lookFor: string;
}
export type AptitudeQuestion = ChoiceQuestion | WrittenQuestion;

/** Question id to answer: an option index as a string, or the written text. */
export type AptitudeAnswers = Record<string, string>;

export interface AptitudeReport {
  /** Percentage per category, for the categories this test had questions in. */
  sections: Partial<Record<SectionKey, number>>;
  /** Marks out of 10 for each written answer, with the reason. */
  written: Record<string, { mark: number; reason: string }>;
  summary: string;
  strengths: string[];
  concerns: string[];
  /** Points for the consultant to probe in the personal interview. */
  interviewQuestions: string[];
  /** The only prose here the candidate sees. */
  candidateFeedback: string;
}

export interface PublicQuestion {
  id: string;
  section: SectionKey;
  kind: "choice" | "written";
  prompt: string;
  options?: string[];
}

/** What the browser may see: no answer key, no marking notes. */
export function publicQuestions(questions: AptitudeQuestion[]): PublicQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    section: q.section,
    kind: q.kind,
    prompt: q.prompt,
    ...(q.kind === "choice" ? { options: q.options } : {}),
  }));
}

/** Keep only answers to real questions, in a valid form. */
export function cleanAnswers(questions: AptitudeQuestion[], raw: unknown): AptitudeAnswers {
  const out: AptitudeAnswers = {};
  if (!raw || typeof raw !== "object") return out;
  for (const q of questions) {
    const v = (raw as Record<string, unknown>)[q.id];
    if (typeof v !== "string") continue;
    if (q.kind === "choice") {
      if (/^\d$/.test(v) && Number(v) < q.options.length) out[q.id] = v;
    } else if (v.trim()) {
      out[q.id] = v.slice(0, MAX_ANSWER_CHARS);
    }
  }
  return out;
}

/** Put the options in a random order; models tend to favour one position for the answer. */
export function shuffleOptions(q: ChoiceQuestion, random: () => number = Math.random): ChoiceQuestion {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), correct: order.indexOf(q.correct) };
}

export function isCorrect(q: ChoiceQuestion, answers: AptitudeAnswers): boolean {
  return answers[q.id] === String(q.correct);
}

/**
 * Category percentages, the weighted total and whether it passes. A blank answer scores 0.
 * A category the test had no questions in is left out, and the rest share its weight.
 */
export function scoreTest(
  questions: AptitudeQuestion[],
  answers: AptitudeAnswers,
  marks: Record<string, number>,
): { sections: AptitudeReport["sections"]; score: number; passed: boolean } {
  const sections: AptitudeReport["sections"] = {};
  let total = 0;
  let weight = 0;
  for (const s of SECTIONS) {
    const qs = questions.filter((q) => q.section === s.key);
    if (qs.length === 0) continue;
    const earned = qs.reduce((sum, q) => {
      if (q.kind === "choice") return sum + (isCorrect(q, answers) ? 1 : 0);
      if (!answers[q.id]?.trim()) return sum;
      return sum + Math.min(10, Math.max(0, marks[q.id] ?? 0)) / 10;
    }, 0);
    const share = earned / qs.length;
    sections[s.key] = Math.round(share * 100);
    total += share * s.weight;
    weight += s.weight;
  }
  const score = weight ? Math.round((total / weight) * 100) : 0;
  return { sections, score, passed: score >= PASS_MARK };
}

/** A marked test's categories in order, each with its score and what it rests on. */
export function categoryResults(questions: AptitudeQuestion[], answers: AptitudeAnswers, report: AptitudeReport) {
  return SECTIONS.flatMap((s) => {
    const score = report.sections[s.key];
    if (score == null) return [];
    const qs = questions.filter((q) => q.section === s.key);
    const right = qs.filter((q) => q.kind === "choice" && isCorrect(q, answers)).length;
    const basis = s.kind === "choice" ? `${right} of ${qs.length} correct.` : qs.map((q) => report.written[q.id]?.reason).filter(Boolean).join(" ");
    return [{ key: s.key, label: s.label, score, basis }];
  });
}

export function isOverdue(expiresAt: Date | null, now = Date.now()): boolean {
  return !!expiresAt && now > expiresAt.getTime() + GRACE_SECONDS * 1000;
}

/** Stages at which the test still decides something. Past these, a consultant has moved on. */
export const TESTABLE_STAGES: readonly string[] = ["applied", "sourced"];
