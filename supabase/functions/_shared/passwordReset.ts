// Guards for send-password-reset (phase S1, finding H1).
//
// The function is public and mails a link for any address it is asked about. So
// everything it puts into that mail is checked here first, and before it sends it
// counts what it has sent recently, kept in public.password_reset_request_log.
//
// Pure functions only: they are unit tested from the app's test suite
// (src/__tests__/passwordReset.test.ts).

export type ResetRole = "admin" | "student" | "parent" | "school" | "general";

const RESET_ROLES: readonly ResetRole[] = [
  "admin",
  "student",
  "parent",
  "school",
  "general",
];

/**
 * The role named in the request, or "general" for anything else.
 *
 * The role is written into the link inside the e-mail, so it has to be one of
 * ours: any other text could add markup to the mail (finding M11).
 */
export function parseResetRole(value: unknown): ResetRole {
  return RESET_ROLES.find((role) => role === value) ?? "general";
}

export const PASSWORD_RESET_LIMITS = {
  /** Mails per e-mail address in the window. */
  perEmail: 3,
  perEmailWindowMs: 15 * 60 * 1000,
  /** Mails per client IP in the window. */
  perIp: 20,
  perIpWindowMs: 60 * 60 * 1000,
  /** Rows older than this are deleted as the function goes. */
  retentionMs: 24 * 60 * 60 * 1000,
} as const;

/**
 * Whether a request is over the limit and must be skipped.
 *
 * A count of null means "unknown": the log could not be read. It is not treated
 * as over the limit. A fault in the log must not keep a user from a reset.
 */
export function isPasswordResetThrottled(
  emailRequests: number | null,
  ipRequests: number | null,
  limits = PASSWORD_RESET_LIMITS,
): boolean {
  if (emailRequests !== null && emailRequests >= limits.perEmail) return true;
  return ipRequests !== null && ipRequests >= limits.perIp;
}

/** The start of a window of `windowMs` ending at `now`, in the form the log is compared in. */
export function windowStart(windowMs: number, now = Date.now()): string {
  return new Date(now - windowMs).toISOString();
}

/** SHA-256 hex digest. An address is stored in the log only in this form. */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * The caller's IP, or null when the platform sent none.
 *
 * Only headers the gateway sets itself are read. x-forwarded-for is deliberately
 * not one of them: on this platform it reaches the function exactly as the client
 * sent it, with no address added (checked against the edge logs on 2026-12-13),
 * so a caller could change it on every request. x-real-ip is overwritten with the
 * real address, and a forged cf-connecting-ip is refused by Cloudflare.
 */
export function clientIp(
  getHeader: (name: string) => string | null,
): string | null {
  return (
    getHeader("x-real-ip")?.trim() ||
    getHeader("cf-connecting-ip")?.trim() ||
    null
  );
}
