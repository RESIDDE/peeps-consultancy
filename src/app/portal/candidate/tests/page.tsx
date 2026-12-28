import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ArrowRight } from "lucide-react";
import { db } from "@/db";
import { applications, aptitudeTests, vacancies } from "@/db/schema";
import { testLink } from "@/components/aptitude/test-state";
import { PortalPageHeader, PortalTag } from "@/components/portal/portal-kit";
import { APTITUDE_MINUTES } from "@/lib/aptitude";
import { formatDate } from "@/lib/format";
import { currentCandidate } from "@/server/portal";

export const metadata = { title: "Aptitude tests" };

export default async function TestsPage() {
  const { candidate } = await currentCandidate();
  const rows = await db
    .select({
      id: applications.id,
      stage: applications.stage,
      createdAt: applications.createdAt,
      title: vacancies.title,
      ref: vacancies.ref,
      vacancyStatus: vacancies.status,
      test: { status: aptitudeTests.status, score: aptitudeTests.score, passed: aptitudeTests.passed },
    })
    .from(applications)
    .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
    .leftJoin(aptitudeTests, eq(aptitudeTests.applicationId, applications.id))
    .where(eq(applications.candidateId, candidate.id))
    .orderBy(desc(applications.createdAt));
  const tests = rows.flatMap((r) => {
    const link = testLink(r);
    return link ? [{ ...r, link }] : [];
  });

  return (
    <>
      <PortalPageHeader
        label="Step 2 of 3: apply, test, interview"
        title="Aptitude tests"
        lede={`Each role you apply for has one ${APTITUDE_MINUTES}-minute test, written from your CV and the job. Pass it and you move on to a personal interview with PEEPs.`}
      />
      {tests.length === 0 ? (
        <div className="rounded-[7px] border border-dashed border-border p-12 text-center">
          <h2 className="font-display text-lg">No tests to take</h2>
          <p className="mx-auto mt-1 max-w-[42ch] text-sm text-muted-foreground">Apply for a role and its test will appear here.</p>
          <Link href="/portal/candidate/jobs" className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline">
            See open roles <ArrowRight className="size-3.5" />
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-[7px] border border-border bg-card/60">
          {tests.map((t) => (
            <li key={t.id} className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg">{t.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t.ref} · Applied {formatDate(t.createdAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {t.test?.status === "graded" && (
                  <PortalTag variant={t.test.passed ? "primary" : "muted"}>{t.test.passed ? "Passed" : "With a consultant"}</PortalTag>
                )}
                <Link
                  href={`/portal/candidate/tests/${t.id}`}
                  className={
                    t.link.due
                      ? "inline-flex items-center gap-2 rounded-[7px] bg-foreground px-4 py-2.5 text-sm text-background transition-opacity hover:opacity-90"
                      : "text-sm font-medium text-primary underline-offset-4 hover:underline"
                  }
                >
                  {t.link.label}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
