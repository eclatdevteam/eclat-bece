import { describe, it, expect } from "vitest";
import {
  PASSWORD_RESET_LIMITS,
  clientIp,
  isPasswordResetThrottled,
  parseResetRole,
  sha256Hex,
  windowStart,
} from "../../supabase/functions/_shared/passwordReset.ts";

// Phase S1: what send-password-reset checks before it mails a link.

describe("parseResetRole", () => {
  it("keeps the roles that exist", () => {
    for (const role of ["admin", "student", "parent", "school", "general"]) {
      expect(parseResetRole(role)).toBe(role);
    }
  });

  it("turns anything else into general", () => {
    // The role is written into the link inside the e-mail (finding M11)
    const hostile = [
      'recovery"><div style="position:fixed;inset:0">Call 0800 …</div><a href="',
      "admin ",
      "Admin",
      "administrator",
      "",
      null,
      undefined,
      7,
      {},
    ];
    for (const value of hostile) {
      expect(parseResetRole(value), String(value)).toBe("general");
    }
  });
});

describe("isPasswordResetThrottled", () => {
  it("is false under both limits", () => {
    expect(isPasswordResetThrottled(0, 0)).toBe(false);
    expect(isPasswordResetThrottled(PASSWORD_RESET_LIMITS.perEmail - 1, PASSWORD_RESET_LIMITS.perIp - 1)).toBe(false);
  });

  it("is true at the limit for the address", () => {
    expect(isPasswordResetThrottled(3, 0)).toBe(true);
    expect(isPasswordResetThrottled(3, null)).toBe(true);
  });

  it("is true at the limit for the IP", () => {
    expect(isPasswordResetThrottled(0, 20)).toBe(true);
    expect(isPasswordResetThrottled(null, 20)).toBe(true);
  });

  it("is false when a count is unknown", () => {
    expect(isPasswordResetThrottled(null, null)).toBe(false);
    expect(isPasswordResetThrottled(null, 19)).toBe(false);
    expect(isPasswordResetThrottled(2, null)).toBe(false);
  });

  it("has the limits the plan asks for: 3 per address in 15 minutes, 20 per IP in an hour", () => {
    expect(PASSWORD_RESET_LIMITS).toMatchObject({
      perEmail: 3,
      perEmailWindowMs: 15 * 60 * 1000,
      perIp: 20,
      perIpWindowMs: 60 * 60 * 1000,
    });
  });
});

describe("windowStart", () => {
  it("is the instant `windowMs` before `now`, in UTC ISO form", () => {
    const now = Date.UTC(2026, 11, 13, 4, 0, 0);
    expect(windowStart(15 * 60 * 1000, now)).toBe("2026-12-13T03:45:00.000Z");
    expect(windowStart(0, now)).toBe("2026-12-13T04:00:00.000Z");
  });
});

describe("sha256Hex", () => {
  it("is the SHA-256 of the text, in lower-case hex", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("gives one hash per address regardless of padding and case", async () => {
    const hash = await sha256Hex("parent@example.com");
    expect(hash).toHaveLength(64);
    expect(await sha256Hex("  PARENT@Example.com ".trim().toLowerCase())).toBe(hash);
    expect(await sha256Hex("parent@example.co")).not.toBe(hash);
  });
});

describe("clientIp", () => {
  const headersOf = (headers: Record<string, string>) => (name: string) => headers[name] ?? null;

  it("reads x-real-ip, which the gateway overwrites", () => {
    expect(clientIp(headersOf({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(headersOf({ "x-real-ip": " 203.0.113.7 ", "cf-connecting-ip": "198.51.100.9" }))).toBe(
      "203.0.113.7",
    );
  });

  it("falls back to cf-connecting-ip", () => {
    expect(clientIp(headersOf({ "cf-connecting-ip": "198.51.100.9" }))).toBe("198.51.100.9");
    expect(clientIp(headersOf({ "x-real-ip": "  ", "cf-connecting-ip": "198.51.100.9" }))).toBe(
      "198.51.100.9",
    );
  });

  it("never reads x-forwarded-for: the client chooses it", () => {
    expect(clientIp(headersOf({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBeNull();
    expect(
      clientIp(headersOf({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "203.0.113.7" })),
    ).toBe("203.0.113.7");
  });

  it("is null when the platform sent no address", () => {
    expect(clientIp(headersOf({}))).toBeNull();
  });
});
