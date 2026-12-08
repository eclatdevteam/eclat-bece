// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => {
  const tableFixtures = new Map<string, { data: unknown; error: unknown }>();
  const chain = (table: string) => {
    const state: Record<string, unknown> = {
      select: vi.fn(() => state),
      eq: vi.fn(() => state),
      in: vi.fn(() => state),
      order: vi.fn(() => state),
      then: (resolve: (value: { data: unknown; error: unknown }) => void) => {
        const res = tableFixtures.get(table) ?? { data: [], error: null };
        resolve(res);
      },
    };
    return state;
  };

  return {
    supabase: {
      from: vi.fn((table: string) => chain(table)),
    },
    __setTableFixture: (table: string, data: unknown, error: unknown = null) => {
      tableFixtures.set(table, { data, error });
    },
    __clearTableFixtures: () => tableFixtures.clear(),
  };
});

import { supabase } from "@/integrations/supabase/client";
import { useChildrenData } from "../useChildrenData";

const mockClientModule = (await import("@/integrations/supabase/client")) as unknown as {
  __setTableFixture: (table: string, data: unknown, error?: unknown) => void;
  __clearTableFixtures: () => void;
};

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

describe("useChildrenData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClientModule.__clearTableFixtures();
  });

  it("stays disabled and makes zero queries when parentId is null", () => {
    const { result } = renderHook(() => useChildrenData(null), {
      wrapper: createWrapper(),
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.children).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("maps linked students, quiz analytics, assignments, and Four-Pillars gamification metrics", async () => {
    mockClientModule.__setTableFixture("students", [
      {
        id: "stu-1",
        user_id: "u-stu-1",
        class_year: "year_9",
        is_premium: true,
        profile: {
          full_name: "Ada Okafor",
          unique_id: "STU001",
          username: "ada.okafor",
        },
      },
    ]);
    mockClientModule.__setTableFixture("quiz_results", [
      {
        id: "qr-1",
        student_id: "stu-1",
        subject: "mathematics",
        score: 90,
        total_questions: 10,
        completed_at: "2026-12-01T10:00:00Z",
      },
      {
        id: "qr-2",
        student_id: "stu-1",
        subject: "mathematics",
        score: 70,
        total_questions: 10,
        completed_at: "2026-11-30T10:00:00Z",
      },
    ]);
    mockClientModule.__setTableFixture("practice_assignments", [
      { id: "a-1", student_id: "stu-1", status: "pending", subject: "Mathematics" },
      { id: "a-2", student_id: "stu-1", status: "completed", subject: "English" },
    ]);
    mockClientModule.__setTableFixture("student_gamification_profile", [
      {
        student_id: "stu-1",
        lifetime_ep: 450,
        current_level: 4,
        current_league_tier: 3,
        streak_count: 6,
        streak_shields: 1,
      },
    ]);
    mockClientModule.__setTableFixture("student_topic_mastery", [
      { student_id: "stu-1", subject: "Mathematics", topic: "Algebra", rolling_accuracy: 85, status: "mastered" },
      { student_id: "stu-1", subject: "Mathematics", topic: "Indices", rolling_accuracy: 50, status: "weak" },
    ]);

    const { result } = renderHook(() => useChildrenData("parent-1"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.children).toHaveLength(1);
    });

    expect(result.current.children[0].profile.full_name).toBe("Ada Okafor");
    const analytics = result.current.childrenAnalytics.get("stu-1");
    expect(analytics).toBeDefined();
    expect(analytics?.averageScore).toBe(80);
    expect(analytics?.totalQuizzes).toBe(2);
    expect(analytics?.pendingAssignments).toBe(1);
    expect(analytics?.completedAssignments).toBe(1);
    expect(analytics?.leagueName).toBe("Gold");
    expect(analytics?.lifetimeEP).toBe(450);
    expect(analytics?.strongTopicsCount).toBe(1);
    expect(result.current.globalActivities[0].student_name).toBe("Ada Okafor");
  });

  it("returns empty collections immediately when parent has zero linked children", async () => {
    mockClientModule.__setTableFixture("students", []);

    const { result } = renderHook(() => useChildrenData("parent-empty"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.children).toEqual([]);
    expect(result.current.childrenAnalytics.size).toBe(0);
    // Should short-circuit without querying quiz_results
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it("surfaces Supabase errors from the students query", async () => {
    mockClientModule.__setTableFixture("students", null, new Error("RLS recursion failure"));

    const { result } = renderHook(() => useChildrenData("parent-err"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.error).toBe("RLS recursion failure");
    });
    expect(result.current.children).toEqual([]);
  });
});
