import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendCodeStep } from "./otp";

const { recent, generate, send } = vi.hoisted(() => ({
  recent: vi.fn(), generate: vi.fn(), send: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  auth: { api: { createVerificationOTP: generate } }, OTP_MINUTES: 10,
}));
vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: recent }) }) }) }) },
}));

const email = "candidate@example.com";
beforeEach(() => {
  vi.stubGlobal("fetch", send);
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  recent.mockResolvedValue([]);
  generate.mockResolvedValue("123456");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("waits for Resend acceptance", async () => {
  send.mockResolvedValue(Response.json({ id: "message-id" }));
  expect(await sendCodeStep(email, "sign-in")).toMatchObject({ ok: true, value: email });
  expect(generate).toHaveBeenCalledWith({ body: { email, type: "sign-in" } });
  expect(JSON.parse(send.mock.calls[0][1].body).to).toEqual([email]);
});

it.each([403, 429, 500, 200])("rejects missing acceptance with HTTP %i", async (status) => {
  send.mockResolvedValue(Response.json({ name: "validation_error" }, { status }));
  expect((await sendCodeStep(email, "sign-in")).ok).toBe(false);
});

it("reports a network failure", async () => {
  send.mockRejectedValue(new Error("timeout"));
  expect((await sendCodeStep(email, "sign-in")).ok).toBe(false);
});

it("fails closed when production credentials are missing", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("RESEND_API_KEY", "");
  expect((await sendCodeStep(email, "sign-in")).ok).toBe(false);
  expect(send).not.toHaveBeenCalled();
});

it("allows entering an existing code without sending twice", async () => {
  recent.mockResolvedValue([{ id: "recent" }]);
  expect(await sendCodeStep(email, "sign-in")).toMatchObject({ ok: true, value: email });
  expect(generate).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
