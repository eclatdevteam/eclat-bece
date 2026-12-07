// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@/components/ThemeToggle", () => ({
  ThemeToggle: () => null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: vi.fn(),
    },
    auth: {
      signOut: vi.fn(),
    },
  },
}));

import { supabase } from "@/integrations/supabase/client";
import EmailVerificationPage from "../EmailVerificationPage";

const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;
const signOutMock = supabase.auth.signOut as unknown as ReturnType<typeof vi.fn>;

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>;
}

function renderVerificationPage(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <Routes>
        <Route path="/verify-email" element={<EmailVerificationPage />} />
        <Route path="/parent-login" element={<div>PARENT LOGIN</div>} />
        <Route path="/school-login" element={<div>SCHOOL LOGIN</div>} />
        <Route path="/auth" element={<div>AUTH FALLBACK</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("EmailVerificationPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signOutMock.mockResolvedValue({ error: null });
  });

  it("shows Invalid Code toast and does not signOut or navigate when verification fails", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: new Error("Invalid or expired code"),
    });

    const user = userEvent.setup();
    renderVerificationPage("/verify-email?email=parent%40test.dev&role=parent&user_id=u-123");

    const input = screen.getByPlaceholderText(/Enter 6-digit code/i);
    await user.type(input, "123456");
    await user.click(screen.getByRole("button", { name: /Verify Email/i }));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Invalid Code",
          variant: "destructive",
        })
      );
    });

    expect(signOutMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("location-probe").textContent).toContain("/verify-email");
  });

  it("calls signOut and navigates to role login portal on successful verification", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });

    const user = userEvent.setup();
    renderVerificationPage("/verify-email?email=parent%40test.dev&role=parent&user_id=u-123");

    const input = screen.getByPlaceholderText(/Enter 6-digit code/i);
    await user.type(input, "654321");
    await user.click(screen.getByRole("button", { name: /Verify Email/i }));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
    });

    expect(invokeMock).toHaveBeenCalledWith("verify-email-code", {
      body: { user_id: "u-123", code: "654321" },
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Email Verified!" })
    );
    expect(await screen.findByText("PARENT LOGIN")).toBeInTheDocument();
    expect(screen.getByTestId("location-probe").textContent).toBe(
      "/parent-login?email=parent%40test.dev&verified=1"
    );
  });

  it("redirects to /auth when email or user_id query parameters are missing", async () => {
    renderVerificationPage("/verify-email?role=parent");
    expect(await screen.findByText("AUTH FALLBACK")).toBeInTheDocument();
  });
});
