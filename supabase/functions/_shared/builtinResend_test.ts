import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isResendCandidate, isRetryableBuiltinError, MAX_RESEND_TRIES, RESEND_MARK } from "./builtinResend.ts";

const retry = { message: "Hello", fileUrl: null, filename: "Invoice.pdf", singleMessage: true };

Deno.test("server-side failures are resent, wrong numbers and limits are not", () => {
  assertEquals(isRetryableBuiltinError("ENOSPC: no space left on device, write"), true);
  assertEquals(isRetryableBuiltinError("Ezzy ERP WhatsApp is not connected. Open Settings → WhatsApp"), true);
  assertEquals(isRetryableBuiltinError("Ezzy ERP WhatsApp server is not answering. It may be restarting (server error 502)"), true);
  assertEquals(isRetryableBuiltinError("Could not download file (503)"), true);
  assertEquals(isRetryableBuiltinError("Invalid phone number"), false);
  assertEquals(isRetryableBuiltinError("Daily send limit (500) reached. Sending resumes tomorrow"), false);
  assertEquals(isRetryableBuiltinError(""), false);
});

Deno.test("a failed bill is resent at most MAX_RESEND_TRIES times, and only with what to send kept", () => {
  const failed = { status: "failed", error_message: "ENOSPC: no space left on device, write" };
  assertEquals(isResendCandidate({ ...failed, provider_response: { retry } }), true);
  assertEquals(isResendCandidate({ ...failed, provider_response: { retry, resend_tries: MAX_RESEND_TRIES } }), false);
  assertEquals(isResendCandidate({ ...failed, provider_response: {} }), false);
  assertEquals(isResendCandidate({ status: "failed", error_message: "Invalid phone number", provider_response: { retry } }), false);
});

Deno.test("a bill handed to the gateway is left alone for 30 minutes", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  const pending = (minutesAgo: number) => ({
    status: "pending",
    error_message: RESEND_MARK,
    provider_response: { retry, resend_handed_at: new Date(now - minutesAgo * 60_000).toISOString() },
  });
  assertEquals(isResendCandidate(pending(5), now), false);
  assertEquals(isResendCandidate(pending(45), now), true);
});
