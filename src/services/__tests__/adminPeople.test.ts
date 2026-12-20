import { describe, it, expect, vi, beforeEach } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import {
    fetchPeopleCounts,
    fetchStudentsExport,
    fetchQuizResultsExport,
    fetchFlagPeople,
} from "../adminPeople";

// The screens call these instead of reading profiles, students, parents and schools:
// through the tables that needs canManageUsers, which an admin may not hold.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn() },
}));

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

beforeEach(() => {
    rpc.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("fetchPeopleCounts", () => {
    it("reads the three counts from the function", async () => {
        rpc.mockResolvedValueOnce({ data: [{ student_count: 21, parent_count: 16, school_count: 2 }], error: null });
        await expect(fetchPeopleCounts()).resolves.toEqual({ students: 21, parents: 16, schools: 2 });
        expect(rpc).toHaveBeenCalledWith("get_admin_people_counts");
    });

    it("gives zeros when the function answers no row", async () => {
        rpc.mockResolvedValueOnce({ data: [], error: null });
        await expect(fetchPeopleCounts()).resolves.toEqual({ students: 0, parents: 0, schools: 0 });
    });

    it("passes a refusal on, so the page shows its error", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "Only admins can read these counts" } });
        await expect(fetchPeopleCounts()).rejects.toMatchObject({ code: "42501" });
    });
});

describe("the reports exports", () => {
    it("the students export is the function's answer, and nothing when there is none", async () => {
        rpc.mockResolvedValueOnce({
            data: [{ student_id: "s-1", full_name: "Ada", email: "ada@example.test", class_year: "year_6", onboarding_completed: true, created_at: "2026-12-01T10:00:00Z" }],
            error: null,
        });
        const rows = await fetchStudentsExport();
        expect(rows).toHaveLength(1);
        expect(rows[0].full_name).toBe("Ada");
        rpc.mockResolvedValueOnce({ data: null, error: null });
        await expect(fetchStudentsExport()).resolves.toEqual([]);
        expect(rpc).toHaveBeenLastCalledWith("get_admin_students_export");
    });

    it("the quiz results export is the function's answer", async () => {
        rpc.mockResolvedValueOnce({
            data: [{ id: "r-1", subject: "Mathematics", score: 80, total_questions: 5, correct_answers: 4, completed_at: "2026-12-02T08:00:00Z", class_year: "year_6", student_name: "Ada" }],
            error: null,
        });
        const rows = await fetchQuizResultsExport();
        expect(rows[0]).toMatchObject({ id: "r-1", student_name: "Ada", score: 80 });
        expect(rpc).toHaveBeenCalledWith("get_admin_quiz_results_export");
    });

    it("a refusal, an admin without the analytics flag, is passed on", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "The analytics permission is needed for this export" } });
        await expect(fetchQuizResultsExport()).rejects.toMatchObject({ code: "42501" });
    });
});

describe("fetchFlagPeople", () => {
    it("asks for the flags of the page and keys the people by flag", async () => {
        rpc.mockResolvedValueOnce({
            data: [
                { flag_id: "f-1", student_name: "Ada", student_email: "ada@example.test", resolver_name: null },
                { flag_id: "f-2", student_name: null, student_email: null, resolver_name: "An admin" },
            ],
            error: null,
        });
        const people = await fetchFlagPeople(["f-1", "f-2"]);
        expect(rpc).toHaveBeenCalledWith("get_admin_flag_people", { p_flag_ids: ["f-1", "f-2"] });
        expect(people["f-1"]).toEqual({ studentName: "Ada", studentEmail: "ada@example.test", resolverName: null });
        expect(people["f-2"]).toEqual({ studentName: "", studentEmail: "", resolverName: "An admin" });
    });

    it("does not call the database for an empty page", async () => {
        await expect(fetchFlagPeople([])).resolves.toEqual({});
        expect(rpc).not.toHaveBeenCalled();
    });

    it("logs a failed call and gives an empty map, so the page still renders", async () => {
        rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "The flag reports permission is needed for this" } });
        await expect(fetchFlagPeople(["f-1"])).resolves.toEqual({});
        expect(console.error).toHaveBeenCalled();
    });
});
