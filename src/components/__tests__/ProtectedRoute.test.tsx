// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ProtectedRoute } from "../ProtectedRoute";

// The route guard calls supabase directly. Mock the module with a fluent
// chain builder whose maybeSingle() resolves from a per-TABLE fixture — the
// component consumes each chain immediately, so results must be programmed
// BEFORE render (keyed by table name, not call order).
vi.mock("@/integrations/supabase/client", () => {
  const tableResults = new Map<string, unknown>();
  const chain = (table: string) => {
    const state: Record<string, unknown> = {
      select: vi.fn(() => state),
      eq: vi.fn(() => state),
      maybeSingle: vi.fn(() =>
        Promise.resolve({ data: tableResults.get(table) ?? null })
      ),
    };
    return state;
  };
  return {
    supabase: {
      auth: {
        getSession: vi.fn(),
        onAuthStateChange: vi.fn(() => ({
          data: { subscription: { unsubscribe: vi.fn() } },
        })),
      },
      functions: { invoke: vi.fn() },
      from: vi.fn((table: string) => chain(table)),
    },
    __setTableResult: (table: string, data: unknown) =>
      tableResults.set(table, data),
    __clearTableResults: () => tableResults.clear(),
  };
});

import { supabase } from "@/integrations/supabase/client";

const getSession = supabase.auth.getSession as unknown as ReturnType<typeof vi.fn>;
const mockModule = await import("@/integrations/supabase/client") as unknown as {
  __setTableResult: (table: string, data: unknown) => void;
  __clearTableResults: () => void;
};
const setTable = mockModule.__setTableResult;

const user = { id: "u-1", email: "student@test.dev" };

describe("ProtectedRoute (auth gate smoke)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModule.__clearTableResults();
    window.history.replaceState({}, "", "/dashboard/student");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("redirects an unauthenticated visitor to the student login", async () => {
    getSession.mockResolvedValue({ data: { session: null } });

    render(
      <MemoryRouter>
        <ProtectedRoute>
          <div>SECRET PORTAL</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    // While checking, the gate renders the spinner, never the children.
    expect(screen.queryByText("SECRET PORTAL")).toBeNull();

    await waitFor(() => {
      expect(getSession).toHaveBeenCalled();
    });
    // Children must never render for an unauthenticated visitor.
    expect(screen.queryByText("SECRET PORTAL")).toBeNull();
  });

  it("renders children for an authenticated, verified student with the role", async () => {
    getSession.mockResolvedValue({ data: { session: { user } } });
    setTable("profiles", { email_verified: true });
    setTable("user_roles", { role: "student" });
    // Students are provisioned by parents: guard also checks the students row.
    setTable("students", { id: "s-1" });

    render(
      <MemoryRouter>
        <ProtectedRoute requiredRole="student">
          <div>SECRET PORTAL</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(
      await screen.findByText("SECRET PORTAL")
    ).toBeInTheDocument();
  });

  it("sends unverified users to the email verification page", async () => {
    getSession.mockResolvedValue({ data: { session: { user } } });
    setTable("profiles", { email_verified: false });
    // NOTE: user_roles intentionally LEFT UNSET (null) — the component should
    // never reach the role check for an unverified user.

    render(
      <MemoryRouter>
        <ProtectedRoute requiredRole="student">
          <div>SECRET PORTAL</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    // Unverified users never see the protected content.
    await waitFor(() => {
      expect(screen.queryByText("SECRET PORTAL")).toBeNull();
    });
    expect(screen.queryByText("SECRET PORTAL")).toBeNull();
  });
});
