import { describe, it, expect, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { getEmojiAvatar, fetchLeaderboardData, formatPublicStudentName } from "../leaderboard";

// Mock supabase. The names are as the database sends them since 2026-12-19: shortened
// in get_public_leaderboard, for every caller. The client shows what it is given.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
    rpc: vi.fn().mockImplementation((fnName: string) => {
      if (fnName === "get_public_leaderboard") {
        return Promise.resolve({
          data: {
            weekly: [
              {
                student_id: "s-1",
                name: "Ada L.",
                school: "Grace College",
                school_id: "sc-1",
                level: 5,
                league_tier: 2,
                points: 350,
              },
            ],
            monthly: [
              {
                student_id: "s-1",
                name: "Ada L.",
                school: "Grace College",
                school_id: "sc-1",
                level: 5,
                league_tier: 2,
                points: 1200,
              },
            ],
            all_time: [
              {
                student_id: "s-1",
                name: "Ada L.",
                school: "Grace College",
                school_id: "sc-1",
                level: 5,
                league_tier: 2,
                points: 5400,
              },
            ],
            math: [
              {
                student_id: "s-1",
                name: "Ada L.",
                school: "Grace College",
                school_id: "sc-1",
                level: 5,
                league_tier: 2,
                points: 800,
              },
            ],
            english: [
              {
                student_id: "s-2",
                name: "Chinua A.",
                school: "Ogidi High",
                school_id: "sc-2",
                level: 4,
                league_tier: 1,
                points: 650,
              },
            ],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: new Error("Unknown RPC") });
    }),
  },
}));

describe("Leaderboard Utilities", () => {
  it("formats student names safely for public display with last initial", () => {
    expect(formatPublicStudentName("Chiamaka Okonkwo")).toBe("Chiamaka O.");
    expect(formatPublicStudentName("David Kalu")).toBe("David K.");
    expect(formatPublicStudentName("Farouq")).toBe("Farouq");
    expect(formatPublicStudentName("Ada Lovelace (You)")).toBe("Ada L. (You)");
    expect(formatPublicStudentName("")).toBe("Scholar");
  });

  it("generates deterministic emoji avatar based on ID", () => {
    const avatar1 = getEmojiAvatar("student-abc");
    const avatar2 = getEmojiAvatar("student-abc");
    const avatar3 = getEmojiAvatar("student-xyz");

    expect(avatar1).toBe(avatar2);
    expect(typeof avatar1).toBe("string");
    expect(avatar1.length).toBeGreaterThan(0);
  });

  it("fetches and parses all 5 leaderboard views correctly from RPC", async () => {
    const data = await fetchLeaderboardData("user-999");

    expect(data.weeklyLeaders).toHaveLength(1);
    expect(data.weeklyLeaders[0]).toMatchObject({
      rank: 1,
      studentId: "s-1",
      name: "Ada L.",
      points: 350,
      level: 5,
      leagueTier: 2,
    });

    expect(data.monthlyLeaders).toHaveLength(1);
    expect(data.annualLeaders).toHaveLength(1);
    expect(data.mathLeaders).toHaveLength(1);
    expect(data.englishLeaders).toHaveLength(1);

    expect(data.currentUserRanks).toBeDefined();
    expect(data.currentUserPoints).toBeDefined();
  });

  it("reads an answer meant for a visitor: no id and no photo link, as the database sends them", async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({
      data: {
        weekly: [
          {
            student_id: null,
            name: "Ada L.",
            school: "Grace College",
            school_id: "sc-1",
            level: 5,
            league_tier: 2,
            points: 350,
            avatar_url: null,
          },
        ],
      },
      error: null,
    } as never);

    const data = await fetchLeaderboardData();

    expect(data.weeklyLeaders).toHaveLength(1);
    expect(data.weeklyLeaders[0]).toMatchObject({
      rank: 1,
      name: "Ada L.",
      school: "Grace College",
      points: 350,
      studentId: null,
      avatarUrl: null,
      isCurrentUser: false,
    });
    expect(typeof data.weeklyLeaders[0].avatar).toBe("string");
    expect(data.monthlyLeaders).toHaveLength(0);
    expect(data.currentUserRanks.weekly).toBe(0);
  });
});
