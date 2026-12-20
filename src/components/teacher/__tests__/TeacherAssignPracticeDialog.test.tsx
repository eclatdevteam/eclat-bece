// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({ fetchCohortTopics: vi.fn(), fetchQuestionCount: vi.fn() }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("@/lib/cohortTables", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cohortTables")>();
  return {
    ...actual,
    fetchCohortTopics: (...args: unknown[]) => mocks.fetchCohortTopics(...args),
    fetchQuestionCount: (...args: unknown[]) => mocks.fetchQuestionCount(...args),
  };
});

// The scroll area asks the page for its size, which a test page cannot answer.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

import { TeacherAssignPracticeDialog } from "../TeacherAssignPracticeDialog";

const STUDENTS = [{ id: "student-1", name: "Pupil One", class_id: null, class_name: "JSS 3A", class_year: "year_9" }];
// What the dialog used to print, and anything like it.
const THE_OLD_NUMBER = /\d+ of \d+ available|available\)|max available/i;

const renderDialog = () =>
  render(
    <TeacherAssignPracticeDialog
      open
      onOpenChange={() => {}}
      schoolId="school-1"
      teacherId="teacher-1"
      students={STUDENTS}
      target="all"
    />,
  );

describe("TeacherAssignPracticeDialog: the number of questions is the limit, never the size of the topics", () => {
  beforeEach(() => {
    mocks.fetchCohortTopics.mockReset();
    mocks.fetchQuestionCount.mockReset();
    mocks.fetchCohortTopics.mockResolvedValue({ Mathematics: ["Algebra", "Fractions"] });
    mocks.fetchQuestionCount.mockResolvedValue(60);
  });

  it("loads the subjects and topics through the shared list, with the names the function takes", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(await screen.findByRole("button", { name: /Continue/ }));
    expect(await screen.findByRole("button", { name: /Mathematics/ })).toBeInTheDocument();

    expect(mocks.fetchCohortTopics).toHaveBeenCalledWith("year_9");
  });

  it("asks for the count with the limit of 60, and the last step prints no available number", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(await screen.findByRole("button", { name: /Continue/ }));
    await user.click(await screen.findByRole("button", { name: /Mathematics/ }));
    await user.click(await screen.findByLabelText("Algebra"));

    expect(mocks.fetchQuestionCount).toHaveBeenCalledWith({
      classYear: "year_9",
      subject: "Mathematics",
      topics: ["Algebra"],
      limit: 60,
    });

    await user.click(screen.getByRole("button", { name: /Continue/ }));
    expect(await screen.findByText("Questions", { exact: true })).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(THE_OLD_NUMBER);
  });
});
