"use client";

import { useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { submitTest } from "@/server/actions/aptitude";

/** Sends answers already saved on the server for marking. */
export function MarkNow({ applicationId }: { applicationId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await submitTest(applicationId, null).catch(() => null);
          if (!res?.ok) toast.error(res?.message ?? "We couldn't reach the server. Check your connection and try again.");
        })
      }
    >
      {pending && <Loader2 className="animate-spin" />}
      {pending ? "Marking your answers…" : "Get my result"}
    </Button>
  );
}
