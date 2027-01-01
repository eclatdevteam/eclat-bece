// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

// The item answers a link request through one function. It must not write a row itself,
// so here no table can even be asked for.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => mocks.rpc(...args),
    from: (...args: unknown[]) => mocks.from(...args),
  },
}));

import { NotificationItem } from "../NotificationItem";

const linkRequest = {
  id: "n-1",
  type: "link_request",
  title: "Parent Link Request",
  message: "A parent requested to link to your account.",
  read: false,
  metadata: { request_id: "request-1" },
  created_at: new Date().toISOString(),
};

function renderItem(metadata: Record<string, unknown> = { request_id: "request-1" }) {
  const onMarkAsRead = vi.fn();
  const onAction = vi.fn();
  render(
    <MemoryRouter>
      <NotificationItem
        notification={{ ...linkRequest, metadata }}
        onMarkAsRead={onMarkAsRead}
        onAction={onAction}
      />
    </MemoryRouter>
  );
  return { onMarkAsRead, onAction };
}

describe("NotificationItem, a link request", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.from.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("Accept answers through the function and writes nothing itself", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    const { onMarkAsRead, onAction } = renderItem();
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("respond_to_link_request", { p_request_id: "request-1", p_accept: true });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(onMarkAsRead).toHaveBeenCalledWith("n-1");
    expect(onAction).toHaveBeenCalled();
  });

  it("Reject answers through the same function, with no", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    const { onMarkAsRead } = renderItem();
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(mocks.rpc).toHaveBeenCalledWith("respond_to_link_request", { p_request_id: "request-1", p_accept: false });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(onMarkAsRead).toHaveBeenCalledWith("n-1");
  });

  it("A refusal is shown, and the notification stays as it was", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "This link request was already answered" } });
    const { onMarkAsRead, onAction } = renderItem();
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(mocks.from).not.toHaveBeenCalled();
    expect(onMarkAsRead).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("Without a request's id there is nothing to accept or reject", () => {
    renderItem({});
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });
});
