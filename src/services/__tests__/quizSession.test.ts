import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    functions: {
      invoke: vi.fn(),
    },
  },
}));

import { supabase } from "@/integrations/supabase/client";
import {
  startQuizSession,
  getPracticeBank,
  submitQuizAnswer,
  completeQuizSession,
  isDailyChallengeError,
  saveAssignmentReport,
} from "../quizSession";

const rpcMock = supabase.rpc as unknown as ReturnType<typeof vi.fn>;
const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

describe("quizSession service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("startQuizSession forwards RPC args and maps { session_id, questions } to { sessionId, questions }", async () => {
    const sampleQuestions = [
      {
        id: "q-1",
        question_text: "What is 6 x 7?",
        subject: "Mathematics",
        topic: "Multiplication",
        difficulty: "easy",
        image_url: null,
        passage: null,
        options: [
          { text: "42", image_url: null, display_order: 0 },
          { text: "48", image_url: null, display_order: 1 },
        ],
      },
    ];

    rpcMock.mockResolvedValue({
      data: { session_id: "sess-123", questions: sampleQuestions },
      error: null,
    });

    const res = await startQuizSession({
      mode: "practice",
      questionIds: ["q-1"],
      subject: "Mathematics",
    });

    expect(rpcMock).toHaveBeenCalledWith("start_quiz_session", {
      p_mode: "practice",
      p_question_ids: ["q-1"],
      p_subject: "Mathematics",
      p_topic: null,
      p_assignment_id: null,
      p_arena_challenge_id: null,
    });
    expect(res).toEqual({
      sessionId: "sess-123",
      questions: sampleQuestions,
    });
  });

  it("startQuizSession propagates RPC errors and rejects missing session_id", async () => {
    const rpcErr = new Error("RLS violation");
    rpcMock.mockResolvedValueOnce({ data: null, error: rpcErr });
    await expect(
      startQuizSession({ mode: "practice", questionIds: ["q-1"] })
    ).rejects.toThrow("RLS violation");

    rpcMock.mockResolvedValueOnce({ data: { questions: [] }, error: null });
    await expect(
      startQuizSession({ mode: "practice", questionIds: ["q-1"] })
    ).rejects.toThrow("Failed to start quiz session");
  });

  it("getPracticeBank forwards default and explicit arguments to get_practice_bank RPC", async () => {
    rpcMock.mockResolvedValue({
      data: {
        questions: [
          {
            id: "q-10",
            question_text: "Capital of Nigeria?",
            subject: "Social Studies",
            topic: "Geography",
            difficulty: "easy",
            image_url: null,
            passage: null,
            options: [],
          },
        ],
      },
      error: null,
    });

    const bank = await getPracticeBank({
      classYear: "year_6",
      subject: "Social Studies",
      topics: ["Geography"],
    });

    expect(rpcMock).toHaveBeenCalledWith("get_practice_bank", {
      p_class_year: "year_6",
      p_subject: "Social Studies",
      p_topics: ["Geography"],
      p_question_ids: null,
      p_limit: 100,
    });
    expect(bank).toHaveLength(1);
    expect(bank[0].id).toBe("q-10");
  });

  it("getPracticeBank propagates RPC errors and defaults null payload to empty array", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null });
    await expect(getPracticeBank({ classYear: "year_9", limit: 25 })).resolves.toEqual([]);

    rpcMock.mockResolvedValueOnce({ data: null, error: new Error("DB unavailable") });
    await expect(getPracticeBank({ classYear: "year_9" })).rejects.toThrow("DB unavailable");
  });

  it("submitQuizAnswer clamps negative durations to 0 and rounds float ms", async () => {
    rpcMock.mockResolvedValue({
      data: {
        is_correct: true,
        correct_index: 2,
        explanation: "Correct!",
        selected_index: 2,
        replayed: false,
      },
      error: null,
    });

    const result = await submitQuizAnswer("sess-1", "q-1", 2, -45.7);
    expect(rpcMock).toHaveBeenCalledWith("submit_quiz_answer", {
      p_session_id: "sess-1",
      p_question_id: "q-1",
      p_selected_index: 2,
      p_time_spent_ms: 0,
    });
    expect(result.is_correct).toBe(true);
  });

  it("submitQuizAnswer passes on the answer the server kept, and whether the submit was a repeat", async () => {
    rpcMock.mockResolvedValue({
      data: { is_correct: false, correct_index: 2, explanation: "2 x 3.", selected_index: 0, replayed: true },
      error: null,
    });

    const result = await submitQuizAnswer("sess-1", "q-1", 2, 1200);
    expect(result).toMatchObject({ is_correct: false, correct_index: 2, selected_index: 0, replayed: true });
  });

  it("saveAssignmentReport sends the report through the function and raises when it is refused", async () => {
    const snapshot = { questions: [{ id: "q-1", question: "2 + 2?" }], score: 100 };

    rpcMock.mockResolvedValueOnce({ data: null, error: null });
    await expect(saveAssignmentReport("asg-1", snapshot)).resolves.toBeUndefined();
    expect(rpcMock).toHaveBeenCalledWith("save_assignment_snapshot", {
      p_assignment_id: "asg-1",
      p_snapshot: snapshot,
    });

    rpcMock.mockResolvedValueOnce({ data: null, error: new Error("Not permitted") });
    await expect(saveAssignmentReport("asg-1", snapshot)).rejects.toThrow("Not permitted");
  });

  it("completeQuizSession surfaces Edge Function errors and detects daily challenge error marker", async () => {
    invokeMock.mockResolvedValueOnce({
      data: { error: "DAILY_CHALLENGE_ALREADY_COMPLETED" },
      error: null,
    });

    let caught: unknown;
    try {
      await completeQuizSession("sess-1");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(isDailyChallengeError(caught)).toBe(true);
    expect(isDailyChallengeError(new Error("Other failure"))).toBe(false);
  });
});
