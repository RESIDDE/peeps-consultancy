import { TESTABLE_STAGES, type AptitudeStatus } from "@/lib/aptitude";
import { OPEN_VACANCY_STATUSES } from "@/lib/pipeline";

/** What to call the link to an application's test, or null when there is no test to show. */
export function testLink(a: {
  stage: string;
  vacancyStatus: string;
  test: { status: AptitudeStatus; score: number | null; passed: boolean | null } | null;
}): { label: string; due: boolean } | null {
  switch (a.test?.status) {
    case "graded":
      return { label: `Test result: ${a.test.score}%`, due: false };
    case "submitted":
      return { label: "Get your test marked", due: true };
    case "in_progress":
      return { label: "Continue test", due: true };
    default:
      return TESTABLE_STAGES.includes(a.stage) && OPEN_VACANCY_STATUSES.includes(a.vacancyStatus)
        ? { label: "Take aptitude test", due: true }
        : null;
  }
}
