import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Session } from "@supabase/supabase-js";

vi.mock("@/integrations/supabase/client", () => {
  const tableResults = new Map<string, unknown>();
  const chain = (table: string) => {
    const state: Record<string, unknown> = {
      select: vi.fn(() => state),
      eq: vi.fn(() => state),
      maybeSingle: vi.fn(() => Promise.resolve({ data: tableResults.get(table) ?? null })),
    };
    return state;
  };
  return {
    supabase: {
      auth: {
        signOut: vi.fn().mockResolvedValue({ error: null }),
        updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      },
      functions: {
        invoke: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }),
      },
      from: vi.fn((table: string) => chain(table)),
    },
    __setTableResult: (table: string, data: unknown) => tableResults.set(table, data),
    __clearTableResults: () => tableResults.clear(),
  };
});

import { supabase } from "@/integrations/supabase/client";
import {
  completeGoogleAuthSession,
  dashboardPathForRole,
  extractOAuthErrorFromLocation,
  generateGoogleNonce,
} from "../googleAuth";

const mockClient = (await import("@/integrations/supabase/client")) as unknown as {
  __setTableResult: (table: string, data: unknown) => void;
  __clearTableResults: () => void;
};

const fakeSession = {
  access_token: "tok-initial",
  user: { id: "user-123", email: "user@example.com" },
} as unknown as Session;

describe("googleAuth service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.__clearTableResults();
    vi.mocked(supabase.auth.getSession).mockResolvedValue({
      data: { session: fakeSession },
      error: null,
    });
    vi.mocked(supabase.functions.invoke).mockResolvedValue({
      data: { ok: true },
      error: null,
    });
  });

  it("generateGoogleNonce produces a 64-hex raw nonce and matching SHA-256 digest", async () => {
    const { rawNonce, hashedNonce } = await generateGoogleNonce();
    expect(rawNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(hashedNonce).toMatch(/^[0-9a-f]{64}$/);
    expect(hashedNonce).not.toBe(rawNonce);
  });

  it("extractOAuthErrorFromLocation reads errors from both query string (PKCE) and hash (implicit)", () => {
    expect(
      extractOAuthErrorFromLocation("?error=access_denied&error_description=User+cancelled", "")
    ).toEqual({ error: "access_denied", description: "User cancelled" });

    expect(
      extractOAuthErrorFromLocation("", "#error=access_denied&error_description=Hash+error")
    ).toEqual({ error: "access_denied", description: "Hash error" });

    expect(extractOAuthErrorFromLocation("?role=parent", "#access_token=abc")).toBeNull();
  });

  it("dashboardPathForRole routes all 5 roles including teacher", () => {
    expect(dashboardPathForRole("parent")).toBe("/dashboard/parent");
    expect(dashboardPathForRole("school")).toBe("/dashboard/school");
    expect(dashboardPathForRole("teacher")).toBe("/dashboard/teacher");
    expect(dashboardPathForRole("admin")).toBe("/admin");
    expect(dashboardPathForRole("student")).toBe("/dashboard/student");
  });

  it("signs out and returns incompatible when an admin tries Google login on the parent portal", async () => {
    mockClient.__setTableResult("user_roles", { role: "admin" });

    const res = await completeGoogleAuthSession({
      session: fakeSession,
      targetRole: "parent",
    });

    expect(supabase.auth.signOut).toHaveBeenCalled();
    expect(res).toMatchObject({ status: "incompatible", backPath: "/parent-login" });
  });

  it("flips email_verified via provision-user when a pre-existing unverified parent signs in with Google", async () => {
    mockClient.__setTableResult("user_roles", { role: "parent" });
    mockClient.__setTableResult("profiles", { email_verified: false });

    const res = await completeGoogleAuthSession({
      session: fakeSession,
      targetRole: "parent",
    });

    expect(supabase.functions.invoke).toHaveBeenCalledWith("provision-user", {
      headers: { Authorization: "Bearer tok-initial" },
      body: { role: "parent" },
    });
    expect(res).toEqual({ status: "redirect", path: "/dashboard/parent" });
  });

  it("routes a returning school without school_name directly to /onboarding/school", async () => {
    mockClient.__setTableResult("user_roles", { role: "school" });
    mockClient.__setTableResult("profiles", { email_verified: true });
    mockClient.__setTableResult("schools", { school_name: null });

    const res = await completeGoogleAuthSession({
      session: fakeSession,
      targetRole: "school",
    });

    expect(res).toEqual({ status: "redirect", path: "/onboarding/school" });
  });

  it("provisions a new school user and routes to /onboarding/school", async () => {
    mockClient.__setTableResult("user_roles", null);

    const res = await completeGoogleAuthSession({
      session: fakeSession,
      targetRole: "school",
      schoolName: "Bright Future Academy",
    });

    expect(supabase.auth.updateUser).toHaveBeenCalledWith({
      data: { role: "school", school_name: "Bright Future Academy" },
    });
    expect(supabase.functions.invoke).toHaveBeenCalledWith("provision-user", {
      headers: { Authorization: "Bearer tok-initial" },
      body: { role: "school", school_name: "Bright Future Academy" },
    });
    expect(res).toEqual({ status: "redirect", path: "/onboarding/school" });
  });

  it("signs out and returns setup_required when new user has no valid targetRole", async () => {
    mockClient.__setTableResult("user_roles", null);

    const res = await completeGoogleAuthSession({
      session: fakeSession,
      targetRole: null,
    });

    expect(supabase.auth.signOut).toHaveBeenCalled();
    expect(res.status).toBe("setup_required");
  });
});
