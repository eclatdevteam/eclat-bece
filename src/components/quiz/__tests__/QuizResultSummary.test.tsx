// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QuizResultSummary } from "../QuizResultSummary";

// The points ledger under the result imports the auth hook, which loads the Supabase
// client. That module builds a real client as it loads, which needs the project's
// address: set in .env on a developer's machine and absent on CI. So it is replaced,
// as in the other component tests. Nothing in these tests calls it.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: vi.fn(), getSession: vi.fn(), onAuthStateChange: vi.fn() } },
}));

const noop = () => {};
const base = {
  score: 2,
  totalQuestions: 3,
  answers: [true, true, false],
  duelOutcome: null,
  gamificationOutcome: null,
  isDailyChallenge: false,
  isDuel: false,
  isAssignment: true,
  dailyChallengeCountdown: "",
  onInspectQuestion: vi.fn(),
  onNavigatePractice: noop,
  onNavigateArena: noop,
  onRetrySameQuestions: noop,
  onPracticeNewQuestions: noop,
  onBackToDashboard: noop,
};

describe("QuizResultSummary time taken on an assignment", () => {
  it("shows how long the child took against the time allowed", () => {
    render(<QuizResultSummary {...base} assignmentDuration={20} timeTaken={18} />);

    expect(screen.getByText("20 Min Limit")).toBeInTheDocument();
    expect(screen.getByTestId("time-taken")).toHaveTextContent("Took 18 min of 20 min allowed");
  });

  it("says by how much the child went past the limit", () => {
    render(<QuizResultSummary {...base} assignmentDuration={20} timeTaken={26} />);

    expect(screen.getByTestId("time-taken")).toHaveTextContent("Took 26 min, 6 min over the 20 allowed");
  });

  it("shows nothing when no time was recorded, as for an older assignment", () => {
    render(<QuizResultSummary {...base} assignmentDuration={20} timeTaken={null} />);

    expect(screen.getByText("20 Min Limit")).toBeInTheDocument();
    expect(screen.queryByTestId("time-taken")).not.toBeInTheDocument();
  });
});
