import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mocks.invoke(...args) } },
}));

import { COHORT_TABLES, fetchCohortTopics, fetchQuestionCount } from "../cohortTables";

describe("fetchCohortTopics", () => {
  beforeEach(() => mocks.invoke.mockReset());

  it("asks the utilities function for the subjects and topics of the cohort", async () => {
    mocks.invoke.mockResolvedValue({ data: { metadata: { Mathematics: ["Algebra", "Fractions"] } }, error: null });

    await expect(fetchCohortTopics("year_6")).resolves.toEqual({ Mathematics: ["Algebra", "Fractions"] });
    expect(mocks.invoke).toHaveBeenCalledWith("quiz-utilities", {
      body: { classYear: "year_6", action: "get-metadata" },
    });
  });

  it("asks for the list only: the question names no count", async () => {
    mocks.invoke.mockResolvedValue({ data: { metadata: {} }, error: null });

    await fetchCohortTopics("year_9");
    const body = mocks.invoke.mock.calls[0][1].body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["action", "classYear"]);
    expect(JSON.stringify(body)).not.toMatch(/count/i);
  });

  it("gives back what the function listed, and nothing of its own", async () => {
    mocks.invoke.mockResolvedValue({
      data: { metadata: { "English Language": ["Grammar"], Mathematics: ["Algebra", "Fractions"] }, extra: 1234 },
      error: null,
    });

    await expect(fetchCohortTopics("year_9")).resolves.toEqual({
      "English Language": ["Grammar"],
      Mathematics: ["Algebra", "Fractions"],
    });
  });

  it("a class year that is not year 6 is year 9, as everywhere in the app", async () => {
    mocks.invoke.mockResolvedValue({ data: { metadata: {} }, error: null });

    await fetchCohortTopics(null);
    expect((mocks.invoke.mock.calls[0][1].body as Record<string, unknown>).classYear).toBe("year_9");
  });

  it("rejects when the function fails", async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error("FunctionsHttpError") });

    await expect(fetchCohortTopics("year_9")).rejects.toThrow("FunctionsHttpError");
  });

  it("an answer with no list is an empty object", async () => {
    mocks.invoke.mockResolvedValue({ data: {}, error: null });

    await expect(fetchCohortTopics("year_9")).resolves.toEqual({});
  });
});

describe("fetchQuestionCount", () => {
  beforeEach(() => mocks.invoke.mockReset());

  it("asks for the count with the limit, and gives the number back", async () => {
    mocks.invoke.mockResolvedValue({ data: { count: 10 }, error: null });

    await expect(
      fetchQuestionCount({ classYear: "year_9", subject: "Mathematics", topics: ["Algebra"], limit: 10 }),
    ).resolves.toBe(10);
    expect(mocks.invoke).toHaveBeenCalledWith("quiz-utilities", {
      body: {
        classYear: "year_9",
        action: "get-question-count",
        subject: "Mathematics",
        topics: ["Algebra"],
        limit: 10,
      },
    });
  });

  it("rejects when the function fails", async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error("FunctionsHttpError") });

    await expect(
      fetchQuestionCount({ classYear: "year_9", subject: "Mathematics", topics: [], limit: 60 }),
    ).rejects.toThrow("FunctionsHttpError");
  });

  it("an answer without a number is zero", async () => {
    mocks.invoke.mockResolvedValue({ data: {}, error: null });

    await expect(
      fetchQuestionCount({ classYear: "year_6", subject: "Mathematics", topics: [], limit: 50 }),
    ).resolves.toBe(0);
  });
});

describe("the cohort tables", () => {
  it("name the question tables and the subject flag, and no count view", () => {
    const keys = Object.values(COHORT_TABLES).map((cohort) => Object.keys(cohort).sort());
    expect(keys).toEqual([
      ["options", "questions", "subjectFlag"],
      ["options", "questions", "subjectFlag"],
    ]);
    expect(JSON.stringify(COHORT_TABLES)).not.toMatch(/count/i);
  });
});
