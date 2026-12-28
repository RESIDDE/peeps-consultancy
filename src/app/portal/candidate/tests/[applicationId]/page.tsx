import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { FileText } from "lucide-react";
import { db } from "@/db";
import { applications, aptitudeTests, vacancies } from "@/db/schema";
import { MarkNow } from "@/components/aptitude/mark-now";
import { TestRunner } from "@/components/aptitude/test-runner";
import { PortalPageHeader, PortalPanel } from "@/components/portal/portal-kit";
import { ActionForm, FormMessage } from "@/components/ui/action-form";
import { Checkbox } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { APTITUDE_MINUTES, categoryResults, isOverdue, PASS_MARK, publicQuestions, QUESTION_COUNT, SECTIONS, TESTABLE_STAGES } from "@/lib/aptitude";
import { OPEN_VACANCY_STATUSES } from "@/lib/pipeline";
import { beginTest, prepareTest } from "@/server/actions/aptitude";
import { latestCv } from "@/server/aptitude";
import { currentCandidate } from "@/server/portal";

export const metadata = { title: "Aptitude test" };

// Writing and marking wait on the AI; this limit covers the actions used on this page.
export const maxDuration = 300;

const secondsLeft = (expiresAt: Date) => Math.max(0, Math.round((expiresAt.getTime() - Date.now()) / 1000));

export default async function TestPage({ params }: { params: Promise<{ applicationId: string }> }) {
  const { applicationId } = await params;
  const { candidate } = await currentCandidate();
  const [row] = await db
    .select({ stage: applications.stage, title: vacancies.title, ref: vacancies.ref, vacancyStatus: vacancies.status, test: aptitudeTests })
    .from(applications)
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .leftJoin(aptitudeTests, eq(aptitudeTests.applicationId, applications.id))
    .where(and(eq(applications.id, applicationId), eq(applications.candidateId, candidate.id)));
  if (!row) notFound();
  const { test } = row;

  let body: React.ReactNode;
  if (test?.status === "graded" && test.report) {
    body = (
      <div className="grid items-start gap-8 lg:grid-cols-[1.3fr_1fr]">
        <PortalPanel title={test.passed ? "You passed" : "Your test is with a consultant"}>
          <p className="font-display text-6xl tracking-[-0.05em]">{test.score}%</p>
          <p className="mt-2 text-sm text-muted-foreground">The pass mark is {PASS_MARK}%.</p>
          <p className="mt-6 max-w-[60ch] leading-relaxed">
            {test.passed
              ? "Next is a personal interview with PEEPs. A consultant will contact you to arrange a time."
              : "You were below the pass mark, but that isn't a final decision. A consultant will read your answers and decide the next step."}
          </p>
          <div className="mt-6 border-t border-border pt-6">
            <h3 className="font-medium">Feedback on your answers</h3>
            <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">{test.report.candidateFeedback}</p>
          </div>
        </PortalPanel>
        <PortalPanel title="Your score by category">
          <ul className="space-y-5">
            {categoryResults(test.questions, test.answers, test.report).map((c) => (
              <li key={c.key}>
                <div className="flex justify-between text-sm">
                  <span>{c.label}</span>
                  <span className="tabular-nums">{c.score}%</span>
                </div>
                <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${c.score}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-6 border-t border-border pt-4 text-sm text-muted-foreground">
            Marked with the help of AI. If you think something is wrong, tell your consultant and a person will check it.
          </p>
        </PortalPanel>
      </div>
    );
  } else if (test?.status === "submitted" || (test?.status === "in_progress" && isOverdue(test.expiresAt))) {
    body = (
      <PortalPanel title={test.status === "submitted" ? "Your answers are in" : "Time is up"}>
        <p className="mb-5 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
          {test.status === "submitted"
            ? "Your answers are saved, but they haven't been marked yet."
            : "The answers you gave before the deadline are saved. Send them for marking to get your result."}
        </p>
        <MarkNow applicationId={applicationId} />
      </PortalPanel>
    );
  } else if (test?.status === "in_progress" && test.expiresAt) {
    body = (
      <TestRunner
        applicationId={applicationId}
        questions={publicQuestions(test.questions)}
        initialAnswers={test.answers}
        secondsLeft={secondsLeft(test.expiresAt)}
      />
    );
  } else if (test?.status === "ready") {
    body = (
      <PortalPanel title="Your test is ready">
        <p className="mb-5 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
          You have {APTITUDE_MINUTES} minutes once you start, and the clock can&apos;t be paused. Your answers save as you go, so if your connection drops,
          come back to this page and carry on.
        </p>
        <ActionForm action={beginTest}>
          <input type="hidden" name="applicationId" value={applicationId} />
          <SubmitButton pendingText="Starting…">Start the {APTITUDE_MINUTES}-minute test</SubmitButton>
        </ActionForm>
      </PortalPanel>
    );
  } else if (!TESTABLE_STAGES.includes(row.stage) || !OPEN_VACANCY_STATUSES.includes(row.vacancyStatus)) {
    body = (
      <PortalPanel title="No test needed">
        <p className="text-sm text-muted-foreground">This application has moved past the test stage, or the role has closed.</p>
      </PortalPanel>
    );
  } else {
    const cv = await latestCv(candidate.id);
    body = (
      <div className="grid items-start gap-8 lg:grid-cols-[1.3fr_1fr]">
        <PortalPanel title="Before you start">
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
            <li>
              {QUESTION_COUNT} questions in {APTITUDE_MINUTES} minutes. You get one attempt.
            </li>
            <li>The clock starts when you press Start, not while the test is being prepared.</li>
            <li>The pass mark is {PASS_MARK}%. If you pass, PEEPs will invite you to a personal interview.</li>
            <li>Answer in your own words. The interviewer will ask you about what you write.</li>
          </ul>
          {cv ? (
            <ActionForm action={prepareTest} className="mt-6 space-y-5 border-t border-border pt-6">
              <input type="hidden" name="applicationId" value={applicationId} />
              <p className="flex items-center gap-2 text-sm">
                <FileText className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 break-words">
                  We&apos;ll use {cv.filename}.{" "}
                  <Link href="/portal/candidate/profile" className="text-primary underline-offset-4 hover:underline">
                    Upload a newer CV
                  </Link>
                </span>
              </p>
              <label className="flex items-start gap-3 text-sm leading-relaxed">
                <Checkbox name="aiConsent" required className="mt-1" />
                <span>
                  I agree that my CV and answers will be processed by a third-party AI service, which writes and marks this test. A PEEPs consultant can review
                  the result.
                </span>
              </label>
              <FormMessage />
              <SubmitButton pendingText="Reading your CV and writing your test…">Prepare my test</SubmitButton>
              <p className="text-sm text-muted-foreground">This can take a minute or two. Keep this page open.</p>
            </ActionForm>
          ) : (
            <div className="mt-6 border-t border-border pt-6">
              <p className="text-sm">Your test is based on your CV, so upload that first. PDF works best.</p>
              <Link
                href="/portal/candidate/profile"
                className="mt-4 inline-flex rounded-[7px] bg-foreground px-4 py-2.5 text-sm text-background transition-opacity hover:opacity-90"
              >
                Upload my CV
              </Link>
            </div>
          )}
        </PortalPanel>
        <PortalPanel title="What you'll be graded on">
          <ul className="divide-y divide-border">
            {SECTIONS.map((s) => (
              <li key={s.key} className="flex items-baseline justify-between gap-4 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">{s.label}</p>
                  <p className="text-sm text-muted-foreground">{s.note}</p>
                </div>
                <p className="shrink-0 text-sm text-muted-foreground">
                  {s.count} {s.kind === "choice" ? "multiple choice" : "written"}
                </p>
              </li>
            ))}
          </ul>
        </PortalPanel>
      </div>
    );
  }

  return (
    <>
      <PortalPageHeader label={`Aptitude test · ${row.ref}`} title={row.title} />
      {body}
    </>
  );
}
