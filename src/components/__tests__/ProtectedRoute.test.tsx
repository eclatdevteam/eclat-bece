// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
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

  it("cancels in-flight checkAuthStatus on unmount without navigating afterwards (finding 2.3)", async () => {
    let resolveSession!: (val: { data: { session: null } }) => void;
    getSession.mockImplementation(
      () =>
        new Promise<{ data: { session: null } }>((resolve) => {
          resolveSession = resolve;
        })
    );

    window.history.replaceState({}, "", "/dashboard/parent");
    const Shell = ({ showGuard }: { showGuard: boolean }) => (
      <MemoryRouter initialEntries={["/dashboard/parent"]}>
        <Routes>
          <Route
            path="/dashboard/parent"
            element={
              showGuard ? (
                <ProtectedRoute requiredRole="parent">
                  <div>PARENT PORTAL</div>
                </ProtectedRoute>
              ) : (
                <div>UNMOUNTED GUARD</div>
              )
            }
          />
          <Route path="/parent-login" element={<div>PARENT LOGIN REDIRECT</div>} />
        </Routes>
      </MemoryRouter>
    );

    const { rerender } = render(<Shell showGuard={true} />);

    // Unmount ProtectedRoute while keeping the router mounted, then resolve stale getSession.
    rerender(<Shell showGuard={false} />);
    resolveSession({ data: { session: null } });
    await Promise.resolve();

    expect(screen.getByText("UNMOUNTED GUARD")).toBeInTheDocument();
    expect(screen.queryByText("PARENT LOGIN REDIRECT")).toBeNull();
  });

  it("ignores stale role check when requiredRole changes mid-flight (finding 2.3)", async () => {
    window.history.replaceState({}, "", "/dashboard/school");
    let resolveFirstSession!: (val: { data: { session: null } }) => void;
    getSession
      .mockImplementationOnce(
        () =>
          new Promise<{ data: { session: null } }>((resolve) => {
            resolveFirstSession = resolve;
          })
      )
      .mockResolvedValueOnce({ data: { session: { user } } });

    setTable("profiles", { email_verified: true });
    setTable("user_roles", { role: "school" });
    setTable("schools", { school_name: "Éclat High" });

    const { rerender } = render(
      <MemoryRouter initialEntries={["/dashboard/school"]}>
        <Routes>
          <Route
            path="/dashboard/school"
            element={
              <ProtectedRoute requiredRole="parent">
                <div>PORTAL CONTENT</div>
              </ProtectedRoute>
            }
          />
          <Route path="/school-login" element={<div>WRONG LOGIN REDIRECT</div>} />
        </Routes>
      </MemoryRouter>
    );

    // Switch requiredRole to "school" before the first (parent) session lookup finishes.
    rerender(
      <MemoryRouter initialEntries={["/dashboard/school"]}>
        <Routes>
          <Route
            path="/dashboard/school"
            element={
              <ProtectedRoute requiredRole="school">
                <div>PORTAL CONTENT</div>
              </ProtectedRoute>
            }
          />
          <Route path="/school-login" element={<div>WRONG LOGIN REDIRECT</div>} />
        </Routes>
      </MemoryRouter>
    );

    // Now resolve the stale first check with session: null — it must NOT redirect!
    resolveFirstSession({ data: { session: null } });

    expect(await screen.findByText("PORTAL CONTENT")).toBeInTheDocument();
    expect(screen.queryByText("WRONG LOGIN REDIRECT")).toBeNull();
  });

  it("renders /onboarding/school when a Google-provisioned school has school_name = null (no blank-screen deadlock)", async () => {
    window.history.replaceState({}, "", "/onboarding/school");
    getSession.mockResolvedValue({ data: { session: { user } } });
    setTable("profiles", { email_verified: true });
    setTable("user_roles", { role: "school" });
    setTable("schools", { school_name: null });

    render(
      <MemoryRouter initialEntries={["/onboarding/school"]}>
        <Routes>
          <Route
            path="/onboarding/school"
            element={
              <ProtectedRoute requiredRole="school">
                <div>SCHOOL ONBOARDING FORM</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("SCHOOL ONBOARDING FORM")).toBeInTheDocument();
  });

  it("redirects /dashboard/school to /onboarding/school when school_name is null", async () => {
    window.history.replaceState({}, "", "/dashboard/school");
    getSession.mockResolvedValue({ data: { session: { user } } });
    setTable("profiles", { email_verified: true });
    setTable("user_roles", { role: "school" });
    setTable("schools", { school_name: null });

    render(
      <MemoryRouter initialEntries={["/dashboard/school"]}>
        <Routes>
          <Route
            path="/dashboard/school"
            element={
              <ProtectedRoute requiredRole="school">
                <div>SCHOOL DASHBOARD</div>
              </ProtectedRoute>
            }
          />
          <Route path="/onboarding/school" element={<div>REDIRECTED TO ONBOARDING</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("REDIRECTED TO ONBOARDING")).toBeInTheDocument();
    expect(screen.queryByText("SCHOOL DASHBOARD")).toBeNull();
  });
});
