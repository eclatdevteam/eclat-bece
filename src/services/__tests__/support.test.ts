import { describe, it, expect, vi, beforeEach } from "vitest";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { sendSupportRequest } from "../support";

// The page sends a message and nothing else: who is sending is read from the sign-in, in the function.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { functions: { invoke: vi.fn() } },
}));

const invoke = vi.mocked(supabase.functions.invoke as unknown as (...args: unknown[]) => Promise<unknown>);

beforeEach(() => {
    invoke.mockReset();
});

describe("sendSupportRequest", () => {
    it("sends the message, and no id of anybody", async () => {
        invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
        await expect(sendSupportRequest("I cannot open the report of my child")).resolves.toBeUndefined();
        expect(invoke).toHaveBeenCalledTimes(1);
        expect(invoke).toHaveBeenCalledWith("send-support-email", { body: { message: "I cannot open the report of my child" } });
        expect(JSON.stringify(invoke.mock.calls[0])).not.toContain("user_id");
    });

    it("gives the function's own sentence when it refuses", async () => {
        const sentence = "You have sent 3 support messages in the last hour. Please try again later.";
        invoke.mockResolvedValueOnce({
            data: null,
            error: new FunctionsHttpError(new Response(JSON.stringify({ error: sentence }), { status: 429 })),
        });
        await expect(sendSupportRequest("A message")).rejects.toThrow(sentence);
    });

    it("gives the library's sentence when the refusal has no body it can read", async () => {
        invoke.mockResolvedValueOnce({
            data: null,
            error: new FunctionsHttpError(new Response("bad gateway", { status: 502 })),
        });
        await expect(sendSupportRequest("A message")).rejects.toThrow("non-2xx status code");
    });

    it("gives a sentence of its own when there is nothing to read", async () => {
        invoke.mockResolvedValueOnce({ data: null, error: "offline" });
        await expect(sendSupportRequest("A message")).rejects.toThrow("Failed to send support request. Please try again.");
    });
});
