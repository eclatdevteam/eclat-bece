// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ParentAssignmentsPage from "../ParentAssignmentsPage";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "p-1" } }) }));
vi.mock("@/hooks/useParentAccount", () => ({
  useParentAccount: () => ({ parentId: "parent-1", loading: false }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/services/quizSession", () => ({ getPracticeBank: vi.fn() }));

// What the page reads: one linked child, and the assignments each test gives it.
const { assignments } = vi.hoisted(() => ({ assignments: [] as Array<Record<string, unknown>> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "students") {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: "s-1",
                  user_id: "u-1",
                  class_year: "year_6",
                  is_premium: false,
                  profile: { full_name: "Ada", unique_id: "ADA1", username: "ada" },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "practice_assignments") {
        return {
          select: () => ({ eq: () => ({ order: async () => ({ data: assignments, error: null }) }) }),
        };
      }
      throw new Error(`not mocked: ${table}`);
    },
  },
}));

const when = "2026-12-13T09:00:00.000Z";
const completed = (changes: Record<string, unknown>) => ({
  id: "a-1",
  student_id: "s-1",
  parent_id: "parent-1",
  subject: "Mathematics",
  topics: ["Algebra"],
  num_questions: 3,
  duration: 20,
  status: "completed",
  score: 67,
  created_at: when,
  completed_at: when,
  minutes_taken: 26,
  ...changes,
});

async function openDetails() {
  const user = userEvent.setup();
  render(<ParentAssignmentsPage />);
  await user.click(await screen.findByText("Mathematics"));
  return screen.findByRole("dialog");
}

describe("ParentAssignmentsPage time taken", () => {
  beforeEach(() => {
    assignments.length = 0;
  });

  it("shows the time taken next to the time allowed in the assignment's details", async () => {
    assignments.push(completed({}));

    const dialog = await openDetails();

    expect(within(dialog).getByText("Time Taken")).toBeInTheDocument();
    expect(within(dialog).getByTestId("time-taken")).toHaveTextContent(
      "26 min, 6 min over the 20 allowed"
    );
    expect(within(dialog).getByText("20 Minutes")).toBeInTheDocument();
  });

  it("shows no time for an assignment completed before the time was recorded", async () => {
    assignments.push(completed({ minutes_taken: null }));

    const dialog = await openDetails();

    expect(within(dialog).queryByText("Time Taken")).not.toBeInTheDocument();
    expect(within(dialog).getByText("67%")).toBeInTheDocument();
  });
});
