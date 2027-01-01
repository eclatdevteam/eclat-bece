import { describe, it, expect, vi, beforeEach } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { removeAdmin } from "../adminAccounts";

// The admin page calls this instead of deleting the admin row and the role row itself and
// writing the audit entry in a third write (plan 10, item 31).
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

beforeEach(() => {
    rpc.mockReset();
});

describe("removeAdmin", () => {
    it("removes through the function, with the administrator's id only", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: null });
        await expect(removeAdmin("admin-1")).resolves.toBeUndefined();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith("remove_admin", { p_admin_id: "admin-1" });
    });

    it("passes a refusal on, with its sentence, so the page can show it", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "The last active super administrator cannot be removed" } });
        await expect(removeAdmin("admin-1")).rejects.toMatchObject({ code: "P0001", message: "The last active super administrator cannot be removed" });
    });
});
