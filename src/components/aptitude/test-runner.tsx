"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { MAX_ANSWER_CHARS, SECTIONS, type AptitudeAnswers, type PublicQuestion } from "@/lib/aptitude";
import { cn } from "@/lib/utils";
import { saveTestAnswers, submitTest } from "@/server/actions/aptitude";

const SAVE_AFTER_MS = 1200;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function TestRunner({
  applicationId,
  questions,
  initialAnswers,
  secondsLeft,
}: {
  applicationId: string;
  questions: PublicQuestion[];
  initialAnswers: AptitudeAnswers;
  secondsLeft: number;
}) {
  const [answers, setAnswers] = useState(initialAnswers);
  const [left, setLeft] = useState(secondsLeft);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const latest = useRef(initialAnswers);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const handedIn = useRef(false);

  const save = useCallback(async () => {
    const sent = latest.current;
    const kept = await saveTestAnswers(applicationId, sent).catch(() => false);
    // A newer edit has its own save on the way, which will report for itself.
    if (latest.current === sent) setSaveState(kept ? "saved" : "failed");
  }, [applicationId]);

  const submit = useCallback(() => {
    if (handedIn.current) return;
    handedIn.current = true;
    clearTimeout(saveTimer.current);
    start(async () => {
      const res = await submitTest(applicationId, latest.current).catch(() => null);
      if (!res?.ok) {
        handedIn.current = false;
        toast.error(res?.message ?? "We couldn't reach the server. Check your connection and submit again.");
      }
    });
  }, [applicationId]);

  // Counts against a fixed end point, so a sleeping tab or a wrong device clock can't stretch it.
  const [startSeconds] = useState(secondsLeft);
  useEffect(() => {
    const end = performance.now() + startSeconds * 1000;
    const tick = setInterval(() => {
      const now = Math.max(0, Math.round((end - performance.now()) / 1000));
      setLeft(now);
      if (now === 0) {
        clearInterval(tick);
        submit();
      }
    }, 500);
    return () => clearInterval(tick);
  }, [startSeconds, submit]);

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  function answer(id: string, value: string) {
    const next = { ...latest.current, [id]: value };
    latest.current = next;
    setAnswers(next);
    setConfirming(false);
    setSaveState("saving");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, SAVE_AFTER_MS);
  }

  const blank = questions.filter((q) => !answers[q.id]?.trim()).length;
  const low = left <= 300;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (blank > 0 && !confirming) setConfirming(true);
        else submit();
      }}
      className="max-w-3xl"
    >
      <div className="sticky top-[104px] z-20 -mx-2 mb-8 flex items-center justify-between gap-4 border-b border-border bg-background px-2 py-3 text-sm">
        <span className={cn("font-mono text-lg tabular-nums", low && "font-semibold text-destructive")}>
          <span className="sr-only">Time left </span>
          {clock(left)}
        </span>
        <span className="text-muted-foreground">
          {questions.length - blank} of {questions.length} answered
        </span>
        <span role="status" className={saveState === "failed" ? "text-destructive" : "text-muted-foreground"}>
          {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : "Not saved. Check your connection."}
        </span>
      </div>
      <p role="alert" className="sr-only">
        {low && left > 0 ? "Less than five minutes left." : ""}
      </p>

      <fieldset disabled={pending} className="space-y-12">
        {SECTIONS.filter((s) => questions.some((q) => q.section === s.key)).map((s) => (
          <section key={s.key} aria-labelledby={`section-${s.key}`}>
            <h2 id={`section-${s.key}`} className="font-display text-2xl tracking-[-0.03em]">
              {s.label}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{s.note}</p>
            <ol className="mt-6 space-y-8">
              {questions
                .filter((q) => q.section === s.key)
                .map((q) => {
                  const number = questions.indexOf(q) + 1;
                  return (
                    <li key={q.id}>
                      {q.kind === "choice" ? (
                        <fieldset>
                          <legend className="whitespace-pre-line leading-relaxed">
                            <span className="mr-2 text-muted-foreground">{number}.</span>
                            {q.prompt}
                          </legend>
                          <div className="mt-4 grid gap-2">
                            {q.options!.map((o, i) => (
                              <label
                                key={i}
                                className={cn(
                                  "flex cursor-pointer items-start gap-3 rounded-[7px] border p-3.5 text-sm leading-relaxed",
                                  answers[q.id] === String(i) ? "border-primary bg-primary/10" : "border-border bg-card/60 hover:border-foreground/30",
                                )}
                              >
                                <input
                                  type="radio"
                                  name={q.id}
                                  value={i}
                                  checked={answers[q.id] === String(i)}
                                  onChange={() => answer(q.id, String(i))}
                                  className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
                                />
                                {o}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ) : (
                        <>
                          <label htmlFor={q.id} className="block whitespace-pre-line leading-relaxed">
                            <span className="mr-2 text-muted-foreground">{number}.</span>
                            {q.prompt}
                          </label>
                          <Textarea
                            id={q.id}
                            rows={7}
                            maxLength={MAX_ANSWER_CHARS}
                            value={answers[q.id] ?? ""}
                            onChange={(e) => answer(q.id, e.target.value)}
                            placeholder="About 80 to 150 words"
                            className="mt-4"
                          />
                        </>
                      )}
                    </li>
                  );
                })}
            </ol>
          </section>
        ))}
      </fieldset>

      <div className="mt-12 flex flex-wrap items-center gap-4 border-t border-border pt-6">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {pending ? "Marking your answers…" : confirming ? "Submit anyway" : "Submit my test"}
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {pending
            ? "This can take a minute. Keep this page open."
            : confirming
              ? `${blank} ${blank === 1 ? "question is" : "questions are"} blank and will score zero.`
              : "You can't change your answers after this."}
        </p>
      </div>
    </form>
  );
}
