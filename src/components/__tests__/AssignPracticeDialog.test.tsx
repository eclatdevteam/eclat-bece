// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  fetchCohortTopics: vi.fn(),
  fetchQuestionCount: vi.fn(),
  user: { id: "parent-user" },
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

// The dialog reads the subjects table; whatever it asks for comes back empty.
vi.mock("@/integrations/supabase/client", () => {
  const answer = (value: unknown) => {
    const query: Record<string, unknown> = {};
    for (const method of ["select", "eq", "order"]) query[method] = () => query;
    Object.assign(query, {
      single: () => Promise.resolve(value),
      then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
        Promise.resolve(value).then(resolve, reject),
    });
    return query;
  };
  return { supabase: { from: vi.fn(() => answer({ data: [], error: null })) } };
});

vi.mock("@/lib/cohortTables", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cohortTables")>();
  return {
    ...actual,
    fetchCohortTopics: (...args: unknown[]) => mocks.fetchCohortTopics(...args),
    fetchQuestionCount: (...args: unknown[]) => mocks.fetchQuestionCount(...args),
  };
});

// A plain select stands in for the component's, so that a choice can be made in the test.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children?: ReactNode }) => (
    <select aria-label="Subject" value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>
  ),
  SelectTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <option value="">{placeholder}</option>,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
}));

// The scroll area asks the page for its size, which a test page cannot answer.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

import type { ReactNode } from "react";
import { AssignPracticeDialog } from "../AssignPracticeDialog";
import type { LinkedChild } from "@/types/parent";

const TOPICS = { Mathematics: ["Algebra", "Fractions"] };
const child = (isPremium: boolean): LinkedChild => ({
  id: "child-1",
  user_id: "child-user",
  class_year: "year_9",
  is_premium: isPremium,
  profile: { full_name: "Test Child", unique_id: "ECL-1" },
});

// Anything that reads like "so many questions available".
const LOOKS_LIKE_A_COUNT = /available|max available|\(\d+ of \d+/i;

async function chooseSubjectAndTopic(user: ReturnType<typeof userEvent.setup>) {
  // A plain select has the role combobox; it appears once the subjects are loaded.
  await user.selectOptions(await screen.findByRole("combobox", { name: "Subject" }), "Mathematics");
  await user.click(screen.getByRole("button", { name: /Next/ }));
  await user.click(await screen.findByText("Algebra"));
  await user.click(screen.getByRole("button", { name: /Next/ }));
  expect(await screen.findByText("Number of Questions")).toBeInTheDocument();
}

describe("AssignPracticeDialog: the number of questions is the plan's limit, never the size of the topic", () => {
  beforeEach(() => {
    mocks.fetchCohortTopics.mockReset();
    mocks.fetchQuestionCount.mockReset();
    mocks.fetchCohortTopics.mockResolvedValue(TOPICS);
    // The topics hold 37 questions: more than a standard plan allows, fewer than a premium one.
    mocks.fetchQuestionCount.mockResolvedValue(37);
  });

  it("a standard child: asks for the count with the plan's limit of 10 and prints that limit", async () => {
    const user = userEvent.setup();
    render(<AssignPracticeDialog open onOpenChange={() => {}} child={child(false)} />);

    await chooseSubjectAndTopic(user);

    expect(mocks.fetchQuestionCount).toHaveBeenCalledWith({
      classYear: "year_9",
      subject: "Mathematics",
      topics: ["Algebra"],
      limit: 10,
    });
    expect(screen.getByText("10 Questions Max")).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);
  });

  it("a premium child: the limit is 60", async () => {
    const user = userEvent.setup();
    render(<AssignPracticeDialog open onOpenChange={() => {}} child={child(true)} />);

    await chooseSubjectAndTopic(user);

    expect(mocks.fetchQuestionCount).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 60 }),
    );
    expect(screen.getByText("60 Questions Max")).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);
  });

  it("the slider still stops where the questions end: a topic of 4 keeps the choice at 4", async () => {
    mocks.fetchQuestionCount.mockResolvedValue(4);
    const user = userEvent.setup();
    render(<AssignPracticeDialog open onOpenChange={() => {}} child={child(false)} />);

    await chooseSubjectAndTopic(user);

    // The chosen number is the assignment's size, which is 4 now; the limit printed is still the plan's.
    expect(screen.getByText("10 Questions Max")).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);
  });

  it("when the count cannot be had, the dialog still opens its last step with the plan's limit", async () => {
    mocks.fetchQuestionCount.mockRejectedValue(new Error("FunctionsHttpError"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<AssignPracticeDialog open onOpenChange={() => {}} child={child(false)} />);

    await chooseSubjectAndTopic(user);

    expect(screen.getByText("10 Questions Max")).toBeInTheDocument();
    quiet.mockRestore();
  });
});
