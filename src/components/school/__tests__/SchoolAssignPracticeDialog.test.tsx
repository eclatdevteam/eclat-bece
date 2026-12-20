// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), fetchQuestionCount: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

// The dialog reads the subjects table; whatever it asks for comes back empty.
vi.mock("@/integrations/supabase/client", () => {
  const answer = (value: unknown) => {
    const query: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order"]) query[method] = () => query;
    Object.assign(query, {
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
        Promise.resolve(value).then(resolve, reject),
    });
    return query;
  };
  return {
    supabase: {
      from: vi.fn(() => answer({ data: [], error: null })),
      functions: { invoke: (...args: unknown[]) => mocks.invoke(...args) },
    },
  };
});

vi.mock("@/lib/cohortTables", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cohortTables")>();
  return { ...actual, fetchQuestionCount: (...args: unknown[]) => mocks.fetchQuestionCount(...args) };
});

// The scroll area asks the page for its size, which a test page cannot answer.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

import { SchoolAssignPracticeDialog } from "../SchoolAssignPracticeDialog";

const LIMIT_LINE = "Up to 50 questions, in steps of 5";
// What the dialog used to print, and anything like it.
const THE_OLD_NUMBER = /available for chosen|max available|\(\d+ of \d+|\d+ of \d+ available/i;
const TOPICS = ["Algebra", "Fractions"];

const renderDialog = () =>
  render(
    <SchoolAssignPracticeDialog
      open
      onOpenChange={() => {}}
      schoolId="school-1"
      students={[]}
      initialSubject="Mathematics"
      initialTopic="Algebra"
    />,
  );

describe("SchoolAssignPracticeDialog: the number of questions is the limit, never the size of the topics", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.fetchQuestionCount.mockReset();
    mocks.invoke.mockResolvedValue({ data: { metadata: { Mathematics: TOPICS } }, error: null });
    mocks.fetchQuestionCount.mockResolvedValue(50);
  });

  it("opens on its last step with a subject and a topic given, and prints the limit only", async () => {
    renderDialog();

    expect(await screen.findByText(LIMIT_LINE)).toBeInTheDocument();
    expect(screen.getByText("Number of Questions")).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(THE_OLD_NUMBER);
  });

  it("asks for the count with the limit of 50, and never shows the answer", async () => {
    const user = userEvent.setup();
    renderDialog();
    await screen.findByText(LIMIT_LINE);

    await user.click(screen.getByRole("button", { name: /Back/ }));
    await user.click(await screen.findByRole("button", { name: /Select All/ }));

    expect(mocks.fetchQuestionCount).toHaveBeenCalledWith({
      classYear: "year_9",
      subject: "Mathematics",
      topics: TOPICS,
      limit: 50,
    });

    await user.click(screen.getByRole("button", { name: /Next: Quiz Settings/ }));
    expect(await screen.findByText(LIMIT_LINE)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(THE_OLD_NUMBER);
  });

  it("when the count cannot be had, the last step still prints the limit", async () => {
    mocks.fetchQuestionCount.mockRejectedValue(new Error("FunctionsHttpError"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    renderDialog();

    expect(await screen.findByText(LIMIT_LINE)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(THE_OLD_NUMBER);
    quiet.mockRestore();
  });
});
