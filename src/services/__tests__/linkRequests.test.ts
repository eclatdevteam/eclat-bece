import { describe, it, expect, vi, beforeEach } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { respondToLinkRequest } from "../linkRequests";

// The bell calls this instead of writing the request, the student's parent and a notification
// itself, in three writes (plan 10, item 27).
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

beforeEach(() => {
    rpc.mockReset();
});

describe("respondToLinkRequest", () => {
    it("answers through the function, with the request's id and the answer only", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: null });
        await expect(respondToLinkRequest("request-1", true)).resolves.toBeUndefined();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith("respond_to_link_request", { p_request_id: "request-1", p_accept: true });
    });

    it("can refuse", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: null });
        await respondToLinkRequest("request-1", false);
        expect(rpc).toHaveBeenCalledWith("respond_to_link_request", { p_request_id: "request-1", p_accept: false });
    });

    it("passes a refusal on, so the bell shows its error", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: { code: "P0002", message: "Link request not found" } });
        await expect(respondToLinkRequest("request-of-somebody-else", true)).rejects.toMatchObject({ code: "P0002" });
    });
});
