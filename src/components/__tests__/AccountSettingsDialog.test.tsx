// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@/integrations/supabase/client", () => {
  const state = {
    studentRow: { parent_id: null as string | null, school_id: "sch-1" as string | null },
    studentError: null as unknown,
    updateError: null as unknown,
    lastUpdatePayload: null as Record<string, unknown> | null,
  };

  const fromMock = vi.fn((table: string) => {
    const builder: Record<string, unknown> = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      single: vi.fn(() =>
        Promise.resolve({ data: state.studentRow, error: state.studentError })
      ),
      update: vi.fn((payload: Record<string, unknown>) => {
        state.lastUpdatePayload = payload;
        return {
          eq: vi.fn(() => Promise.resolve({ error: state.updateError })),
        };
      }),
    };
    void table;
    return builder;
  });

  return {
    supabase: {
      auth: {
        getUser: vi.fn(),
      },
      from: fromMock,
      rpc: vi.fn(),
    },
    __mockState: state,
  };
});

import { supabase } from "@/integrations/supabase/client";
import { AccountSettingsDialog } from "../AccountSettingsDialog";

const mockModule = (await import("@/integrations/supabase/client")) as unknown as {
  __mockState: {
    studentRow: { parent_id: string | null; school_id: string | null };
    studentError: unknown;
    updateError: unknown;
    lastUpdatePayload: Record<string, unknown> | null;
  };
};

const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;
const rpcMock = supabase.rpc as unknown as ReturnType<typeof vi.fn>;
const fromMock = supabase.from as unknown as ReturnType<typeof vi.fn>;

describe("AccountSettingsDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModule.__mockState.studentRow = { parent_id: null, school_id: "sch-1" };
    mockModule.__mockState.studentError = null;
    mockModule.__mockState.updateError = null;
    mockModule.__mockState.lastUpdatePayload = null;
    getUserMock.mockResolvedValue({ data: { user: { id: "u-stu-1" } } });
  });

  it("renders school name from get_school_names RPC without querying schools table directly", async () => {
    rpcMock.mockImplementation((fnName: string) => {
      if (fnName === "get_school_names") {
        return Promise.resolve({
          data: [{ id: "sch-1", school_name: "Éclat Model Academy" }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(<AccountSettingsDialog open={true} onOpenChange={vi.fn()} />);

    expect(
      await screen.findByText(/Connected to Éclat Model Academy/i)
    ).toBeInTheDocument();

    expect(rpcMock).toHaveBeenCalledWith("get_school_names", {
      p_school_id: "sch-1",
    });
    const queriedTables = fromMock.mock.calls.map((c: unknown[]) => c[0]);
    expect(queriedTables).not.toContain("schools");
  });

  it("renders unlinked school prompt when student has no school_id", async () => {
    mockModule.__mockState.studentRow = { parent_id: "par-1", school_id: null };

    render(<AccountSettingsDialog open={true} onOpenChange={vi.fn()} />);

    expect(
      await screen.findByText(/Not linked to a school yet/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Connected to parent account/i)).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalledWith("get_school_names", expect.anything());
  });

  it("connects a parent account via lookup_parent_by_code RPC", async () => {
    mockModule.__mockState.studentRow = { parent_id: null, school_id: null };
    rpcMock.mockImplementation((fnName: string) => {
      if (fnName === "lookup_parent_by_code") {
        return {
          maybeSingle: () =>
            Promise.resolve({
              data: { parent_id: "par-777" },
              error: null,
            }),
        };
      }
      return Promise.resolve({ data: [], error: null });
    });

    const user = userEvent.setup();
    render(<AccountSettingsDialog open={true} onOpenChange={vi.fn()} />);

    const input = await screen.findByPlaceholderText(/Enter parent code/i);
    await user.type(input, "par777");
    await user.click(screen.getByRole("button", { name: /Connect/i }));

    await waitFor(() => {
      expect(mockModule.__mockState.lastUpdatePayload).toEqual({
        parent_id: "par-777",
      });
    });

    expect(rpcMock).toHaveBeenCalledWith("lookup_parent_by_code", {
      p_code: "PAR777",
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Success" })
    );
  });
});
