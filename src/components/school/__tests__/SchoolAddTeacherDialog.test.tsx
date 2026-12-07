// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/integrations/supabase/client", () => {
  const state = {
    insertResponse: {
      data: { id: "t-1" } as { id: string } | null,
      error: null as { code?: string; message: string } | null,
    },
  };

  return {
    supabase: {
      rpc: vi.fn().mockResolvedValue({ data: { available: true }, error: null }),
      from: vi.fn(() => ({
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve(state.insertResponse)),
          })),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ error: null })),
        })),
      })),
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { access_token: "tok" } },
        }),
      },
      functions: {
        invoke: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }),
      },
    },
    __mockState: state,
  };
});

import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SchoolAddTeacherDialog } from "../SchoolAddTeacherDialog";

const mockModule = (await import("@/integrations/supabase/client")) as unknown as {
  __mockState: {
    insertResponse: {
      data: { id: string } | null;
      error: { code?: string; message: string } | null;
    };
  };
};

describe("SchoolAddTeacherDialog (finding 3.1 TOCTOU guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModule.__mockState.insertResponse = {
      data: { id: "t-1" },
      error: null,
    };
  });

  it("surfaces friendly duplicate-email toast on 23505 unique_violation and skips login provisioning", async () => {
    mockModule.__mockState.insertResponse = {
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "uq_school_teachers_school_email"',
      },
    };

    const user = userEvent.setup();
    render(
      <SchoolAddTeacherDialog
        open={true}
        onOpenChange={vi.fn()}
        schoolId="sch-1"
      />
    );

    await user.type(screen.getByLabelText(/Full Name & Title/i), "Dr. Kemi Balogun");
    await user.type(screen.getByLabelText(/Login Email/i), "kemi@school.edu");
    await user.type(screen.getByLabelText(/Temporary Password/i), "Secret123!");
    await user.click(screen.getByRole("button", { name: /Register Teacher/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Another teacher at this school already uses that email address."
      );
    });

    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it("creates teacher and invokes create-teacher-account when insert succeeds", async () => {
    const onCreated = vi.fn();
    const user = userEvent.setup();
    render(
      <SchoolAddTeacherDialog
        open={true}
        onOpenChange={vi.fn()}
        schoolId="sch-1"
        onCreated={onCreated}
      />
    );

    await user.type(screen.getByLabelText(/Full Name & Title/i), "Mr. Tunde Bakare");
    await user.type(screen.getByLabelText(/Login Email/i), "tunde@school.edu");
    await user.type(screen.getByLabelText(/Temporary Password/i), "Secret123!");
    await user.click(screen.getByRole("button", { name: /Register Teacher/i }));

    await waitFor(() => {
      expect(supabase.functions.invoke).toHaveBeenCalledWith(
        "create-teacher-account",
        expect.objectContaining({
          body: expect.objectContaining({
            teacher_id: "t-1",
            email: "tunde@school.edu",
          }),
        })
      );
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
});
