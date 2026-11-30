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
// logic (session start → answer → grade) run for real.
vi.mock("@/services/quizSession", () => ({
  startQuizSession: vi.fn().mockResolvedValue("session-1"),
  submitQuizAnswer: vi.fn().mockResolvedValue({
    is_correct: true,
    correct_index: 1,
    explanation: "It is basic algebra.",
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
import { submitQuizAnswer } from "@/services/quizSession";

// --- test fixture -----------------------------------------------------------

const mockModule = await import("@/integrations/supabase/client") as unknown as {
  __setTableData: (table: string, data: { single?: unknown; list?: unknown }) => void;
};
const setSingle = (table: string, single: unknown) =>
  mockModule.__setTableData(table, { single });
const setList = (table: string, list: unknown) =>
  mockModule.__setTableData(table, { list });

function makeQuestion(id: string, text: string) {
  return { id, question_text: text, explanation: "Expl.", difficulty: "medium", subject: "Mathematics", topic: "Algebra", image_url: null, passage: null };
}

function makeOptions(questionId: string, optionTexts: string[]) {
  return optionTexts.map((t, i) => ({
    id: `${questionId}-opt-${i}`,
    question_id: questionId,
    option_text: t,
    display_order: i,
    image_url: null,
  }));
}

// --------------------------------------------------------------------------

describe("QuizPage (quiz answer submission smoke)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // student class year → year_9 tables
    setSingle("students", { class_year: "year_9" });
    // question IDs query (thenable)
    setList("quiz_questions_year9", [makeQuestion("q-1", "What is 2 + 3?")]);
    // options fetch (ordered by display_order)
    setList("quiz_options_year9", makeOptions("q-1", ["4", "5", "6"]));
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
});
