import { eq } from "drizzle-orm";
import { db } from "@/db";
import { vacancies } from "@/db/schema";
import { VACANCY_STATUSES, type ApplicationStage } from "@/lib/pipeline";

const STATUS_FOR_STAGE: Partial<Record<ApplicationStage, string>> = {
  screened: "sourcing",
  interviewed: "sourcing",
  shortlisted: "shortlisting",
  client_interview: "interviewing",
  offer: "offer",
};
const VACANCY_ORDER: string[] = VACANCY_STATUSES.map((s) => s.value);

/** Vacancy status only ever moves forward automatically. */
export async function nudgeVacancyStatus(vacancyId: string, appStage: ApplicationStage) {
  const target = STATUS_FOR_STAGE[appStage];
  if (!target) return;
  const [v] = await db.select({ status: vacancies.status }).from(vacancies).where(eq(vacancies.id, vacancyId));
  if (v && VACANCY_ORDER.indexOf(target) > VACANCY_ORDER.indexOf(v.status) && !["filled", "closed"].includes(v.status)) {
    await db.update(vacancies).set({ status: target }).where(eq(vacancies.id, vacancyId));
  }
}
