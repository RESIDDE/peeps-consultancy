import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { applications, aptitudeTests, vacancies } from "@/db/schema";
import { Panel } from "@/components/peeps/blocks";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { SubmitButton } from "@/components/ui/submit-button";
import { categoryResults, isCorrect, PASS_MARK, SECTIONS, type AptitudeStatus } from "@/lib/aptitude";
import { formatDate } from "@/lib/format";
import { resetAptitudeTest } from "@/server/actions/aptitude";

const STATUS: Record<AptitudeStatus, string> = {
  preparing: "Being prepared",
  ready: "Not started",
  in_progress: "In progress",
  submitted: "Awaiting marking",
  graded: "Marked",
};

/** Everything a consultant needs before the personal interview, for each test taken. */
export async function AptitudePanel({ candidateId }: { candidateId: string }) {
  const rows = await db
    .select({ t: aptitudeTests, title: vacancies.title, ref: vacancies.ref })
    .from(aptitudeTests)
    .innerJoin(applications, eq(applications.id, aptitudeTests.applicationId))
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .where(eq(aptitudeTests.candidateId, candidateId))
    .orderBy(desc(aptitudeTests.createdAt));

  return (
    <Panel title="Aptitude tests" description={`Written and marked by AI from the CV and the job. Pass mark ${PASS_MARK}%. Use it to prepare the interview, not to replace it.`}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tests taken yet.</p>
      ) : (
        <div className="grid gap-5">
          {rows.map(({ t, title, ref }) => (
            <article key={t.id} className="rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {title} <span className="text-xs font-normal text-muted-foreground">{ref}</span>
                </p>
                <Badge variant={t.status !== "graded" ? "muted" : t.passed ? "default" : "warning"}>
                  {t.status === "graded" ? `${t.score}% · ${t.passed ? "Passed" : "Below pass mark"}` : STATUS[t.status]}
                </Badge>
              </div>
              {t.gradedAt && <p className="mt-0.5 text-xs text-muted-foreground">{formatDate(t.gradedAt)}</p>}

              {t.report && (
                <div className="mt-4 grid gap-4 text-sm">
                  <p className="leading-relaxed">{t.report.summary}</p>
                  <dl className="divide-y border-y">
                    {categoryResults(t.questions, t.answers, t.report).map((c) => (
                      <div key={c.key} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[9rem_3rem_1fr]">
                        <dt className="font-medium">{c.label}</dt>
                        <dd className="text-right font-semibold tabular-nums">{c.score}%</dd>
                        <dd className="col-span-2 text-muted-foreground sm:col-span-1">{c.basis}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Points title="Strengths" items={t.report.strengths} />
                    <Points title="Concerns" items={t.report.concerns} />
                  </div>
                  <Points title="Ask in the interview" items={t.report.interviewQuestions} />
                  <details className="border-t pt-3">
                    <summary className="cursor-pointer font-medium">Every question and answer</summary>
                    <ol className="mt-4 grid gap-5">
                      {t.questions.map((q, i) => (
                        <li key={q.id}>
                          <p className="text-xs text-muted-foreground">{SECTIONS.find((s) => s.key === q.section)?.label}</p>
                          <p className="whitespace-pre-line font-medium">
                            {i + 1}. {q.prompt}
                          </p>
                          {q.kind === "choice" ? (
                            <>
                              <p className="mt-1">
                                {isCorrect(q, t.answers) ? "Correct: " : "Wrong: "}
                                {t.answers[q.id] ? q.options[Number(t.answers[q.id])] : "left blank"}
                              </p>
                              {!isCorrect(q, t.answers) && <p className="text-muted-foreground">Right answer: {q.options[q.correct]}</p>}
                            </>
                          ) : (
                            <>
                              <p className="mt-1 whitespace-pre-line">{t.answers[q.id] ?? "Left blank"}</p>
                              <p className="mt-1 text-muted-foreground">
                                {t.report!.written[q.id]?.mark}/10. {t.report!.written[q.id]?.reason}
                              </p>
                            </>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                </div>
              )}

              <div className="mt-4 border-t pt-3">
                <Dialog
                  trigger="Allow a new test"
                  triggerVariant="ghost"
                  triggerClassName="h-7 px-2 text-xs"
                  title="Allow a new test?"
                  description="This deletes the current test, with its answers and score. The candidate can then take a new one."
                >
                  <ActionForm action={resetAptitudeTest}>
                    <input type="hidden" name="testId" value={t.id} />
                    <SubmitButton pendingText="Clearing…">Delete and allow a new test</SubmitButton>
                  </ActionForm>
                </Dialog>
              </div>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
