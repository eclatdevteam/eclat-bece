// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockAuthState: { user: { id: string; email: string } | null } = {
  user: { id: "parent-user-1", email: "parent@test.dev" },
};

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockAuthState.user }),
}));

vi.mock("@/integrations/supabase/client", () => {
  const tableQueues = new Map<string, Array<{ data: unknown; error: unknown }>>();
  const chain = (table: string) => {
    const state: Record<string, unknown> = {
      select: vi.fn(() => state),
      eq: vi.fn(() => state),
      maybeSingle: vi.fn(() => {
        const queue = tableQueues.get(table) ?? [];
        const next = queue.length > 1 ? queue.shift()! : (queue[0] ?? { data: null, error: null });
        return Promise.resolve(next);
      }),
    };
    return state;
  };

  return {
    supabase: {
      from: vi.fn((table: string) => chain(table)),
      auth: {
        getSession: vi.fn(),
      },
      functions: {
        invoke: vi.fn(),
      },
    },
    __setTableQueue: (table: string, responses: Array<{ data: unknown; error: unknown }>) => {
      tableQueues.set(table, [...responses]);
    },
    __clearTableQueues: () => tableQueues.clear(),
  };
});

import { supabase } from "@/integrations/supabase/client";
import { useParentAccount } from "../useParentAccount";

const mockClientModule = (await import("@/integrations/supabase/client")) as unknown as {
  __setTableQueue: (table: string, responses: Array<{ data: unknown; error: unknown }>) => void;
  __clearTableQueues: () => void;
};

const getSessionMock = supabase.auth.getSession as unknown as ReturnType<typeof vi.fn>;
const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

describe("useParentAccount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientModule.__clearTableQueues();
    mockAuthState.user = { id: "parent-user-1", email: "parent@test.dev" };
  });

  it("resolves parentId and parentCode when parent record exists", async () => {
    mockClientModule.__setTableQueue("parents", [{ data: { id: "p-101" }, error: null }]);
    mockClientModule.__setTableQueue("profiles", [{ data: { unique_id: "PAR12345" }, error: null }]);

    const { result } = renderHook(() => useParentAccount(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.parentId).toBe("p-101");
    expect(result.current.parentCode).toBe("PAR12345");
    expect(result.current.error).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("self-heals via provision-user when parent record is initially missing", async () => {
    mockClientModule.__setTableQueue("parents", [
      { data: null, error: null },
      { data: { id: "p-provisioned" }, error: null },
    ]);
    mockClientModule.__setTableQueue("profiles", [
      { data: { unique_id: "PAR99999" }, error: null },
    ]);
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: "jwt-token" } },
    });
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });

    const { result } = renderHook(() => useParentAccount(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.parentId).toBe("p-provisioned");
    });

    expect(invokeMock).toHaveBeenCalledWith("provision-user", {
      headers: { Authorization: "Bearer jwt-token" },
    });
    expect(result.current.error).toBeNull();
  });

  it("returns error string when parent record is missing and provisioning fails", async () => {
    mockClientModule.__setTableQueue("parents", [
      { data: null, error: null },
      { data: null, error: null },
    ]);
    mockClientModule.__setTableQueue("profiles", [
      { data: { unique_id: "PAR00001" }, error: null },
    ]);
    getSessionMock.mockResolvedValue({
      data: { session: { access_token: "jwt-token" } },
    });
    invokeMock.mockResolvedValue({ data: null, error: new Error("Provision failed") });

    const { result } = renderHook(() => useParentAccount(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.parentId).toBeNull();
    expect(result.current.parentCode).toBe("PAR00001");
    expect(result.current.error).toBe("Could not locate or provision parent record.");
  });

  it("remains disabled when no authenticated user is present", () => {
    mockAuthState.user = null;
    const { result } = renderHook(() => useParentAccount(), { wrapper: createWrapper() });

    expect(result.current.parentId).toBeNull();
    expect(result.current.error).toBeNull();
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
