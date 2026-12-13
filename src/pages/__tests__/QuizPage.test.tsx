// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import QuizPage from "../../pages/QuizPage";

// Mock the auth hook: the quiz page requires a signed-in student. The user
// object must have a STABLE identity across renders — it sits in
// fetchQuestions' useCallback deps, so a fresh object per call re-triggers
// the fetch effect on every render (infinite loop).
vi.mock("@/hooks/useAuth", () => {
  const user = { id: "u-1", email: "student@test.dev" };
  return { useAuth: () => ({ user }) };
});

// Mock the toast library; tests assert on state changes, not toasts.
vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

// The services layer is the seam: mock the RPC wrappers and let the component
// logic (session start → answer → grade) run for real. Phase 3 changed
// startQuizSession to return { sessionId, questions } (sanitized payload from
// the server) and added getPracticeBank for the id-selection step.
vi.mock("@/services/quizSession", () => ({
  startQuizSession: vi.fn().mockResolvedValue({
    sessionId: "session-1",
    questions: [
      {
        id: "q-1",
        question_text: "What is 2 + 3?",
        subject: "Mathematics",
        topic: "Algebra",
        difficulty: "medium",
        image_url: null,
        passage: null,
        options: [
          { text: "4", image_url: null, display_order: 0 },
          { text: "5", image_url: null, display_order: 1 },
          { text: "6", image_url: null, display_order: 2 },
        ],
      },
    ],
  }),
  getPracticeBank: vi.fn().mockResolvedValue([
    {
      id: "q-1",
      question_text: "What is 2 + 3?",
      subject: "Mathematics",
      topic: "Algebra",
      difficulty: "medium",
      image_url: null,
      passage: null,
      options: [
        { text: "4", image_url: null, display_order: 0 },
        { text: "5", image_url: null, display_order: 1 },
        { text: "6", image_url: null, display_order: 2 },
      ],
    },
  ]),
  saveAssignmentReport: vi.fn().mockResolvedValue(undefined),
  submitQuizAnswer: vi.fn().mockResolvedValue({
    is_correct: true,
    correct_index: 1,
    explanation: "It is basic algebra.",
    selected_index: 1,
    replayed: false,
  }),
  completeQuizSession: vi.fn().mockResolvedValue({
    questionAnswerKey: [
      { question_id: "q-1", is_correct: true, correct_index: 1 },
    ],
    unlockedBadges: [],
  }),
  abandonQuizSessionServer: vi.fn().mockResolvedValue(undefined),
  isDailyChallengeError: vi.fn(() => false),
}));

vi.mock("@/services/gamification/arenaService", () => ({
  submitDuelTurn: vi.fn(),
}));

vi.mock("@/services/gamification/gamificationService", () => ({
  GamificationSessionOutcome: vi.fn(),
}));

vi.mock("@/services/gamification/dailyChallengeEngine", () => ({
  getDailyChallengeCountdown: vi.fn(() => ({
    formattedCountdown: "10h 00m",
  })),
}));

// Supabase client: the component queries students → questions → options with
// a fluent chain. Program per-table responses keyed by table name. `then` is
// a REAL function (not vi.fn) so `await chain` works as a thenable; the
// per-table fixture Map replaces the per-chain __single/__list fields so
// state set in beforeEach survives clearAllMocks.
vi.mock("@/integrations/supabase/client", () => {
  const tableData = new Map<string, { single?: unknown; list?: unknown }>();
  const chain = (table: string) => {
    const state: Record<string, unknown> = {
      select: vi.fn(() => state),
      eq: vi.fn(() => state),
      in: vi.fn(() => state),
      order: vi.fn(() => state),
      gte: vi.fn(() => state),
      limit: vi.fn(() =>
        Promise.resolve({ data: tableData.get(table)?.list ?? [] })
      ),
      maybeSingle: vi.fn(() =>
        Promise.resolve({ data: tableData.get(table)?.single ?? null })
      ),
      single: vi.fn(() =>
        Promise.resolve({ data: tableData.get(table)?.single ?? null })
      ),
      then: (resolve: (v: unknown) => void, _reject: (e?: unknown) => void) => {
        resolve({ data: tableData.get(table)?.list ?? [], error: null });
      },
    };
    return state;
  };
  return {
    supabase: {
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: {} } }) },
      from: vi.fn((table: string) => chain(table)),
    },
    __setTableData: (table: string, data: { single?: unknown; list?: unknown }) => {
      tableData.set(table, data);
    },
  };
});

import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { submitQuizAnswer, getPracticeBank, completeQuizSession } from "@/services/quizSession";

// --- test fixture -----------------------------------------------------------

const mockModule = await import("@/integrations/supabase/client") as unknown as {
  __setTableData: (table: string, data: { single?: unknown; list?: unknown }) => void;
};
const setSingle = (table: string, single: unknown) =>
  mockModule.__setTableData(table, { single });
const setList = (table: string, list: unknown) =>
  mockModule.__setTableData(table, { list });

// --------------------------------------------------------------------------

describe("QuizPage (quiz answer submission smoke)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // student class year → year_9 cohort (question content now arrives from
    // the mocked startQuizSession / getPracticeBank RPC seam)
    setSingle("students", { class_year: "year_9" });
  });

  it("starts a server session, renders the question, and grades an answer through the RPC", async () => {
    render(
      <MemoryRouter initialEntries={["/quiz?subject=Mathematics"]}>
        <QuizPage />
      </MemoryRouter>
    );

    // The question text appears once loaded from the mocked chain.
    expect(await screen.findByText("What is 2 + 3?", { exact: false })).toBeInTheDocument();

    // Options are rendered as buttons.
    expect(screen.getByRole("button", { name: "5" })).toBeInTheDocument();

    // Select the correct answer and submit.
    const user = userEvent.setup();
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "5" }));
    });

    // The submit control becomes enabled once an answer is selected.
    const submit = await screen.findByRole("button", { name: /submit|check|answer/i });
    expect(submit).toBeInTheDocument();

    await act(async () => {
      await user.click(submit);
    });

    // The answer was graded server-side through the service layer.
    await waitFor(() => {
      expect(submitQuizAnswer).toHaveBeenCalledWith(
        "session-1",
        "q-1",
        1, // option index for "5"
        expect.any(Number)
      );
    });
  });

  it("requests stratified Daily Challenge questions using fetchLimit (10) with null subject", async () => {
    setSingle("students", { id: "s-1", class_year: "year_6" });
    setSingle("student_gamification_profile", { last_daily_challenge_date: null });

    render(
      <MemoryRouter initialEntries={["/quiz?mode=daily_challenge&limit=10"]}>
        <QuizPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("What is 2 + 3?", { exact: false })).toBeInTheDocument();
    expect(getPracticeBank).toHaveBeenCalledWith({
      classYear: "year_6",
      subject: null,
      topics: null,
      questionIds: null,
      limit: 10,
    });
  });

  it("does not fire a misleading success toast when completeQuizSession fails", async () => {
    vi.mocked(completeQuizSession).mockRejectedValueOnce(new Error("Not authenticated"));

    render(
      <MemoryRouter initialEntries={["/quiz?subject=Mathematics"]}>
        <QuizPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("What is 2 + 3?", { exact: false })).toBeInTheDocument();

    const user = userEvent.setup();
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "5" }));
    });
    const submit = await screen.findByRole("button", { name: /submit|check|answer/i });
    await act(async () => {
      await user.click(submit);
    });
    const finish = await screen.findByRole("button", { name: /finish|view results|complete/i });
    await act(async () => {
      await user.click(finish);
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("scoring failed")
      );
    });
    expect(toast.success).not.toHaveBeenCalledWith("Quiz results saved! 🎉");
  });
});
