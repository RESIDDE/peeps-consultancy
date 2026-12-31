/**
 * Sends transactional email through Resend's HTTP API. A plain `fetch`, so there is no SDK
 * to keep current.
 *
 * Configuration:
 * - `RESEND_API_KEY`: required to send anything.
 * - `RESEND_FROM`: the sender. Resend only sends from a domain verified in its dashboard;
 *   until peepsconsultancy.com is verified, leave this unset and the test sender is used,
 *   which Resend will only deliver to the address that owns the Resend account.
 *
 * In development the message is also written to the server log, so the sign-in flow can
 * be tested without a verified domain or an inbox.
 */
const FALLBACK_FROM = "PEEPs <onboarding@resend.dev>";

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendEmail(email: Email): Promise<void> {
  if (process.env.NODE_ENV !== "production") {
    console.info(`\n[email] to ${email.to} · ${email.subject}\n${email.text}\n`);
  }

  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    if (process.env.NODE_ENV !== "development") throw new Error("[email] Missing RESEND_API_KEY");
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.RESEND_FROM?.trim() || FALLBACK_FROM, ...email, to: [email.to] }),
  });
  // Keep addresses, codes and raw provider responses out of the logs.
  const result = await res.json().catch(() => null);
  if (!res.ok || typeof result?.id !== "string" || !result.id) {
    const reason = /^[a-z_]{1,64}$/.test(result?.name ?? "") ? result.name : "unexpected_response";
    throw new Error(`[email] Resend failed (${res.status}, ${reason})`);
  }
}

/** The sign-in code email. Plain, so it reads the same in every mail client. */
export function signInCodeEmail(to: string, code: string, minutes: number): Email {
  const text = `Your PEEPs sign-in code is ${code}.\n\nIt expires in ${minutes} minutes. If you didn't try to sign in, you can ignore this email.`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:440px;margin:0 auto;padding:32px 24px;color:#1a1a1a">
  <p style="margin:0 0 24px;font-size:15px">Your PEEPs sign-in code is:</p>
  <p style="margin:0 0 24px;font-size:34px;font-weight:600;letter-spacing:8px;font-family:ui-monospace,Menlo,monospace">${code}</p>
  <p style="margin:0;font-size:13px;color:#666">It expires in ${minutes} minutes. If you didn't try to sign in, you can ignore this email.</p>
</div>`;
  return { to, subject: `${code} is your PEEPs sign-in code`, text, html };
}
