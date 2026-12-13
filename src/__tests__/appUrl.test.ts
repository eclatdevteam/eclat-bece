import { describe, it, expect } from "vitest";
import {
  DEFAULT_APP_URL,
  KNOWN_APP_ORIGINS,
  normalizeOrigin,
  resolveAppUrl,
} from "../../supabase/functions/_shared/appUrl.ts";

// Phase S1, finding H1: the host of the link in the password-reset e-mail.
// It used to come from the request body, then from any Origin header.

const ALLOWED = ["https://eclatapp.com.ng", "https://www.eclatapp.xyz", "http://localhost:8080"];
const FALLBACK = "https://eclatapp.com.ng";

describe("resolveAppUrl", () => {
  it("uses an origin that is ours", () => {
    expect(resolveAppUrl("https://www.eclatapp.xyz", ALLOWED, FALLBACK)).toBe(
      "https://www.eclatapp.xyz",
    );
    expect(resolveAppUrl("http://localhost:8080", ALLOWED, FALLBACK)).toBe(
      "http://localhost:8080",
    );
  });

  it("falls back when there is no Origin", () => {
    expect(resolveAppUrl(null, ALLOWED, FALLBACK)).toBe(FALLBACK);
    expect(resolveAppUrl("", ALLOWED, FALLBACK)).toBe(FALLBACK);
    expect(resolveAppUrl("   ", ALLOWED, FALLBACK)).toBe(FALLBACK);
  });

  it("falls back for an origin that is not ours", () => {
    expect(resolveAppUrl("https://attacker.example", ALLOWED, FALLBACK)).toBe(FALLBACK);
  });

  it("does not accept a look-alike of an origin that is ours", () => {
    const lookAlikes = [
      "https://www.eclatapp.xyz.attacker.example",
      "https://attacker.www.eclatapp.xyz",
      "https://xwww.eclatapp.xyz",
      "https://www.eclatapp.xyz@attacker.example",
      "https://www.eclatapp.xyz:8443",
      "http://www.eclatapp.xyz",
      "https://www.eclatapp.xyz/attacker",
      "HTTPS://WWW.ECLATAPP.XYZ",
    ];
    for (const origin of lookAlikes) {
      expect(resolveAppUrl(origin, ALLOWED, FALLBACK), origin).toBe(FALLBACK);
    }
  });

  it("ignores padding and trailing slashes around an allowed origin, and returns it clean", () => {
    expect(resolveAppUrl("https://www.eclatapp.xyz/", ALLOWED, FALLBACK)).toBe(
      "https://www.eclatapp.xyz",
    );
    expect(resolveAppUrl("https://www.eclatapp.xyz///", ALLOWED, FALLBACK)).toBe(
      "https://www.eclatapp.xyz",
    );
    expect(resolveAppUrl("  https://www.eclatapp.xyz/  ", ALLOWED, FALLBACK)).toBe(
      "https://www.eclatapp.xyz",
    );
  });

  it("does not depend on how the allowed list is written", () => {
    const messy = [" https://www.eclatapp.xyz/ ", "https://eclatapp.com.ng//"];
    expect(resolveAppUrl("https://www.eclatapp.xyz", messy, FALLBACK)).toBe(
      "https://www.eclatapp.xyz",
    );
    expect(resolveAppUrl("https://eclatapp.com.ng", messy, FALLBACK)).toBe(
      "https://eclatapp.com.ng",
    );
  });

  it("trims the fallback", () => {
    expect(resolveAppUrl(null, ALLOWED, "https://eclatapp.com.ng/")).toBe(FALLBACK);
  });

  it("uses the default when the fallback is missing or not an http(s) URL", () => {
    for (const fallback of ["", "   ", "eclatapp.com.ng", "javascript:alert(1)", "ftp://eclatapp.com.ng"]) {
      expect(resolveAppUrl(null, ALLOWED, fallback), fallback).toBe(DEFAULT_APP_URL);
    }
  });
});

describe("normalizeOrigin", () => {
  it("trims and removes trailing slashes", () => {
    expect(normalizeOrigin("  https://a.example//  ")).toBe("https://a.example");
  });
});

describe("KNOWN_APP_ORIGINS", () => {
  it("is the Auth Redirect URLs list, each origin once", () => {
    expect([...KNOWN_APP_ORIGINS].sort()).toEqual(
      [
        "http://localhost:5173",
        "http://localhost:8080",
        "https://eclatapp.com.ng",
        "https://www.eclatapp.com.ng",
        "https://eclatapp.xyz",
        "https://www.eclatapp.xyz",
      ].sort(),
    );
    expect(new Set(KNOWN_APP_ORIGINS).size).toBe(KNOWN_APP_ORIGINS.length);
  });

  it("is https everywhere except on localhost, and has no path", () => {
    for (const origin of KNOWN_APP_ORIGINS) {
      const url = new URL(origin);
      expect(["https:", "http:"].includes(url.protocol), origin).toBe(true);
      if (url.protocol === "http:") {
        expect(url.hostname, origin).toBe("localhost");
      }
      expect(url.pathname, origin).toBe("/");
      expect(normalizeOrigin(origin), origin).toBe(origin);
    }
  });
});
