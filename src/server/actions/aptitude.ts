"use server";

import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { applications, aptitudeTests, candidates, vacancies, type AptitudeTest } from "@/db/schema";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { APTITUDE_MINUTES, categoryResults, cleanAnswers, isOverdue, PASS_MARK, TESTABLE_STAGES } from "@/lib/aptitude";
import { assertRole, AuthzError, STAFF } from "@/lib/permissions";
import { OPEN_VACANCY_STATUSES } from "@/lib/pipeline";
import { logActivity } from "../activity";
import { CvError, latestCv, markTest, writeQuestions } from "../aptitude";
import { bool, str } from "../forms";
import { recordSubmissionQuietly } from "../intake";
import { aiConfigured, aiModel } from "../openrouter";
import { nudgeVacancyStatus } from "../vacancy-status";

/** An AI call that has run this long has died with its request, so another may take over. */
const STALE_MS = 5 * 60 * 1000;
const claimIsFree = () => or(isNull(aptitudeTests.claimedAt), lt(aptitudeTests.claimedAt, new Date(Date.now() - STALE_MS)));

function refresh() {
  revalidatePath("/portal", "layout");
  revalidatePath("/console", "layout");
}

function toFailure(e: unknown): ActionState {
  if (e instanceof AuthzError || e instanceof CvError) return fail(e.message);
  if (e && typeof e === "object" && "digest" in e) throw e;
  console.error("[aptitude]", e);
  return fail("Something went wrong. Please try again.");
}

/** The signed-in candidate's application, with its vacancy and any test. */
async function myApplication(applicationId: string) {
  const session = await assertRole(["candidate"]);
  const [row] = await db
    .select({ application: applications, candidate: candidates, vacancy: vacancies, test: aptitudeTests })
    .from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .leftJoin(aptitudeTests, eq(aptitudeTests.applicationId, applications.id))
    .where(and(eq(applications.id, applicationId), eq(candidates.userId, session.user.id)));
  if (!row) throw new AuthzError("Application not found.");
  return { ...row, session };
}

/** Read the CV and write the test. The clock doesn't start until the candidate begins. */
export async function prepareTest(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { application, candidate, vacancy, test, session } = await myApplication(str(fd, "applicationId"));
    if (test && test.status !== "preparing") return ok();
    if (!bool(fd, "aiConsent")) return fail("Tick the box to agree before we prepare your test.");
    if (!TESTABLE_STAGES.includes(application.stage) || !OPEN_VACANCY_STATUSES.includes(vacancy.status)) {
      return fail("This application no longer needs a test.");
    }
    if (!aiConfigured()) return fail("Tests aren't available right now. Please try again later.");
    if (!(await latestCv(candidate.id))) return fail("Upload your CV first.");

    const now = new Date();
    const [claimed] = await db
      .insert(aptitudeTests)
      .values({ applicationId: application.id, candidateId: candidate.id, claimedAt: now, aiConsentAt: now })
      .onConflictDoUpdate({
        target: aptitudeTests.applicationId,
        set: { claimedAt: now, aiConsentAt: now },
        setWhere: and(eq(aptitudeTests.status, "preparing"), claimIsFree()),
      })
      .returning({ id: aptitudeTests.id });
    if (!claimed) return fail("Your test is already being prepared. Refresh this page in a minute.");

    try {
      const questions = await writeQuestions(candidate, vacancy);
      await db
        .update(aptitudeTests)
        .set({ status: "ready", questions, model: aiModel(), claimedAt: null })
        .where(and(eq(aptitudeTests.id, claimed.id), eq(aptitudeTests.status, "preparing")));
    } catch (e) {
      await db.delete(aptitudeTests).where(and(eq(aptitudeTests.id, claimed.id), eq(aptitudeTests.status, "preparing")));
      if (e instanceof CvError) return fail(e.message);
      console.error("[aptitude] writing failed", e);
      return fail("We couldn't prepare your test just now. Please try again in a few minutes.");
    }
    await logActivity(session.user.id, "application", application.id, "test_prepared", `${candidate.pepId} → ${vacancy.ref}`);
    refresh();
    return ok("Your test is ready.");
  } catch (e) {
    return toFailure(e);
  }
}

export async function beginTest(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { test } = await myApplication(str(fd, "applicationId"));
    if (!test) return fail("Prepare your test first.");
    const now = Date.now();
    await db
      .update(aptitudeTests)
      .set({ status: "in_progress", startedAt: new Date(now), expiresAt: new Date(now + APTITUDE_MINUTES * 60_000) })
      .where(and(eq(aptitudeTests.id, test.id), eq(aptitudeTests.status, "ready")));
    refresh();
    return ok();
  } catch (e) {
    return toFailure(e);
  }
}

/** Autosave. Returns whether it was kept, and never refreshes the page under the candidate. */
export async function saveTestAnswers(applicationId: string, answers: unknown): Promise<boolean> {
  try {
    const { test } = await myApplication(String(applicationId));
    if (!test || test.status !== "in_progress" || isOverdue(test.expiresAt)) return false;
    const kept = await db
      .update(aptitudeTests)
      .set({ answers: cleanAnswers(test.questions, answers) })
      .where(and(eq(aptitudeTests.id, test.id), eq(aptitudeTests.status, "in_progress")))
      .returning({ id: aptitudeTests.id });
    return kept.length > 0;
  } catch (e) {
    console.error("[aptitude] autosave failed", e);
    return false;
  }
}

/** Hand in and mark. Also retries the marking of a test already handed in. */
export async function submitTest(applicationId: string, answers: unknown): Promise<ActionState> {
  try {
    const { test, session } = await myApplication(String(applicationId));
    if (!test) return fail("Test not found.");
    if (test.status === "in_progress") {
      // Past the deadline, only what was saved in time counts.
      const late = isOverdue(test.expiresAt) || answers == null;
      await db
        .update(aptitudeTests)
        .set({ status: "submitted", submittedAt: new Date(), ...(late ? {} : { answers: cleanAnswers(test.questions, answers) }) })
        .where(and(eq(aptitudeTests.id, test.id), eq(aptitudeTests.status, "in_progress")));
    } else if (test.status !== "submitted") {
      return test.status === "graded" ? ok() : fail("Start your test first.");
    }
    const res = await gradeSubmitted(test.id, session.user.id);
    refresh();
    return res;
  } catch (e) {
    return toFailure(e);
  }
}

async function gradeSubmitted(testId: string, actorId: string): Promise<ActionState> {
  const [test]: AptitudeTest[] = await db
    .update(aptitudeTests)
    .set({ claimedAt: new Date() })
    .where(and(eq(aptitudeTests.id, testId), eq(aptitudeTests.status, "submitted"), claimIsFree()))
    .returning();
  if (!test) return fail("Your answers are saved and being marked. Refresh this page in a minute.");

  const [row] = await db
    .select({ candidate: candidates, vacancy: vacancies })
    .from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .where(eq(applications.id, test.applicationId));
  const { candidate, vacancy } = row;

  let result: Awaited<ReturnType<typeof markTest>>;
  try {
    result = await markTest(candidate, vacancy, test.questions, test.answers);
  } catch (e) {
    console.error("[aptitude] marking failed", e);
    await db.update(aptitudeTests).set({ claimedAt: null }).where(eq(aptitudeTests.id, testId));
    return fail("Your answers are saved, but we couldn't mark them just now. Try again in a few minutes.");
  }

  // The result and the move to the next stage stand or fall together. A pass only moves an
  // application still at intake; a fail moves nothing, so a consultant makes that call.
  const { saved, moved } = await db.transaction(async (tx) => {
    const [saved] = await tx
      .update(aptitudeTests)
      .set({ status: "graded", score: result.score, passed: result.passed, report: result.report, gradedAt: new Date(), claimedAt: null })
      .where(and(eq(aptitudeTests.id, testId), eq(aptitudeTests.status, "submitted")))
      .returning({ id: aptitudeTests.id });
    if (!saved || !result.passed) return { saved, moved: false };
    const rows = await tx
      .update(applications)
      .set({ stage: "screened" })
      .where(and(eq(applications.id, test.applicationId), inArray(applications.stage, [...TESTABLE_STAGES])))
      .returning({ id: applications.id });
    return { saved, moved: rows.length > 0 };
  });
  if (!saved) return ok();

  // The result is committed; nothing below may turn it into an error for the candidate.
  try {
    await logActivity(actorId, "application", test.applicationId, "test_graded", `${result.score}% (${result.passed ? "passed" : "below pass mark"})`);
    await logActivity(actorId, "candidate", candidate.id, "aptitude_test", `${vacancy.ref}: ${result.score}%, ${result.passed ? "passed" : "below pass mark"}`);
    if (moved) await nudgeVacancyStatus(vacancy.id, "screened");
  } catch (e) {
    console.error("[aptitude] follow-up failed; the result is saved", e);
  }
  await recordSubmissionQuietly({
    type: "aptitude_test",
    name: `${candidate.firstName} ${candidate.lastName}`,
    email: candidate.email,
    phone: candidate.phone,
    subject: `${candidate.pepId} scored ${result.score}% for ${vacancy.title} (${vacancy.ref})`,
    message: result.report.summary,
    source: "/portal/candidate/tests",
    link: { entity: "candidate", id: candidate.id },
    actorId,
    // Either way a consultant has something to do: book the interview, or decide on a fail.
    status: "new",
    details: [
      ["PEEP ID", candidate.pepId],
      ["Vacancy", `${vacancy.title} (${vacancy.ref})`],
      ["Score", `${result.score}% (pass mark ${PASS_MARK}%)`],
      ["Result", result.passed ? "Passed" : "Below pass mark"],
      ...categoryResults(test.questions, test.answers, result.report).map((c) => [c.label, `${c.score}%`] as const),
      ["Next step", result.passed ? "Arrange the PEEPs interview." : "Review the answers and decide whether to progress."],
    ],
  });
  return ok("Your test has been marked.");
}

/** Staff: clear a test so the candidate can sit a new one, e.g. after a power cut. */
export async function resetAptitudeTest(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const session = await assertRole(STAFF);
    const [gone] = await db
      .delete(aptitudeTests)
      .where(eq(aptitudeTests.id, str(fd, "testId")))
      .returning({ applicationId: aptitudeTests.applicationId, candidateId: aptitudeTests.candidateId, score: aptitudeTests.score, passed: aptitudeTests.passed });
    if (!gone) return fail("Test not found.");
    await logActivity(session.user.id, "candidate", gone.candidateId, "test_reset", gone.score == null ? "Unmarked test cleared" : `Cleared a result of ${gone.score}%`);
    // A new test only opens at intake, so undo the move that this pass made.
    if (gone.passed) await db.update(applications).set({ stage: "applied" }).where(and(eq(applications.id, gone.applicationId), eq(applications.stage, "screened")));
    refresh();
    return ok("Test cleared. The candidate can take a new one.");
  } catch (e) {
    return toFailure(e);
  }
}
