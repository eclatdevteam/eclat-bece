// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { toast } from "sonner";
import { useQuizAnswers } from "../useQuizAnswers";
import type { QuizQuestion } from "../types";

vi.mock("@/services/quizSession", () => ({
  submitQuizAnswer: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

import { submitQuizAnswer } from "@/services/quizSession";

const submitMock = submitQuizAnswer as unknown as ReturnType<typeof vi.fn>;

const question: QuizQuestion = {
  id: "q-1",
  question: "What is 2 + 3?",
  options: [],
  correctAnswer: 1,
  explanation: "2 + 3 is 5.",
  subject: "Mathematics",
};

function renderAnswersHook() {
  const setQuestions = vi.fn();
  const onComplete = vi.fn();
  const { result } = renderHook(() =>
    useQuizAnswers({
      questions: [question],
      setQuestions,
      quizSessionId: "sess-1",
      onComplete,
    })
  );
  return { result, onComplete };
}

// The first answer to a question is the one that counts (audit H2). The server
// stores it and says so in the reply; the hook must go by the reply.
describe("useQuizAnswers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("records the answer the server stored", async () => {
    submitMock.mockResolvedValue({
      is_correct: true,
      correct_index: 1,
      explanation: "2 + 3 is 5.",
      selected_index: 1,
      replayed: false,
    });
    const { result } = renderAnswersHook();

    act(() => result.current.handleAnswerSelect(1));
    await act(async () => {
      await result.current.handleSubmitAnswer();
    });

    expect(submitMock).toHaveBeenCalledWith("sess-1", "q-1", 1, expect.any(Number));
    expect(result.current.userResponses).toEqual([1]);
    expect(result.current.answers).toEqual([true]);
    expect(result.current.score).toBe(1);
    expect(result.current.showFeedback).toBe(true);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("keeps the first answer when the server reports a repeat", async () => {
    // The student picks 2 again after already having answered 0, which was wrong.
    submitMock.mockResolvedValue({
      is_correct: false,
      correct_index: 1,
      explanation: "2 + 3 is 5.",
      selected_index: 0,
      replayed: true,
    });
    const { result } = renderAnswersHook();

    act(() => result.current.handleAnswerSelect(2));
    await act(async () => {
      await result.current.handleSubmitAnswer();
    });

    expect(result.current.userResponses).toEqual([0]);
    expect(result.current.selectedAnswer).toBe(0);
    expect(result.current.answers).toEqual([false]);
    expect(result.current.score).toBe(0);
    expect(toast.info).toHaveBeenCalledWith("Your first answer was kept.");
  });

  it("counts a first answer that was right, even when the repeat is wrong", async () => {
    submitMock.mockResolvedValue({
      is_correct: true,
      correct_index: 1,
      explanation: "2 + 3 is 5.",
      selected_index: 1,
      replayed: true,
    });
    const { result } = renderAnswersHook();

    act(() => result.current.handleAnswerSelect(2));
    await act(async () => {
      await result.current.handleSubmitAnswer();
    });

    expect(result.current.userResponses).toEqual([1]);
    expect(result.current.score).toBe(1);
  });

  it("says nothing and changes nothing when the answer could not be saved", async () => {
    submitMock.mockRejectedValue(new Error("network"));
    const { result } = renderAnswersHook();

    act(() => result.current.handleAnswerSelect(1));
    await act(async () => {
      await result.current.handleSubmitAnswer();
    });

    expect(result.current.userResponses).toEqual([]);
    expect(result.current.showFeedback).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Could not save your answer. Please try again.");
  });
});
