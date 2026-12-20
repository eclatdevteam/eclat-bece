// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  fetchCohortTopics: vi.fn(),
  getPracticeBank: vi.fn(),
  // One object for the whole file: the page loads its data when the user changes.
  user: { id: "student-user" },
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

// The page reads two tables; each answers whatever it holds, however the query is chained.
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
  const from = vi.fn((table: string) =>
    answer(
      table === "students"
        ? { data: { class_year: "year_9" }, error: null }
        : {
            data: [
              { name: "English Language", icon: "📖", category: "core" },
              { name: "Mathematics", icon: "➗", category: "core" },
            ],
            error: null,
          },
    ),
  );
  return { supabase: { from } };
});

vi.mock("@/lib/cohortTables", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/cohortTables")>();
  return { ...actual, fetchCohortTopics: (...args: unknown[]) => mocks.fetchCohortTopics(...args) };
});

vi.mock("@/services/quizSession", () => ({
  getPracticeBank: (...args: unknown[]) => mocks.getPracticeBank(...args),
}));

import StudentPractice from "../StudentPractice";

const TOPICS = { "English Language": ["Grammar"], Mathematics: ["Algebra", "Fractions"] };
// Anything that reads like "so many questions", wherever it stands on the page.
const LOOKS_LIKE_A_COUNT = /questions\s*\(?\d|\d[\d,.]*\s*(questions|qns|items)\b/i;

const renderPage = () =>
  render(
    <MemoryRouter>
      <StudentPractice />
    </MemoryRouter>,
  );

describe("StudentPractice", () => {
  beforeEach(() => {
    mocks.fetchCohortTopics.mockReset();
    mocks.getPracticeBank.mockReset();
    mocks.fetchCohortTopics.mockResolvedValue(TOPICS);
  });

  it("lists the subjects by name, with no number of questions", async () => {
    renderPage();

    expect(await screen.findByText("Mathematics")).toBeInTheDocument();
    expect(screen.getByText("English Language")).toBeInTheDocument();
    expect(screen.queryByText(/questions/i)).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);

    expect(mocks.fetchCohortTopics).toHaveBeenCalledWith("year_9");
    expect(mocks.getPracticeBank).not.toHaveBeenCalled();
  });

  it("lists the topics by name and subject, with no number of questions", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Mathematics");

    // The page has two tab lists for the same two tabs; the first one is the visible one.
    await user.click(screen.getAllByRole("tab", { name: "By Topic" })[0]);

    expect(await screen.findByText("Algebra")).toBeInTheDocument();
    expect(screen.getByText("Fractions")).toBeInTheDocument();
    expect(screen.getByText("Grammar")).toBeInTheDocument();
    // A topic line carries its subject only: both Mathematics topics name their subject.
    expect(screen.getAllByText("Mathematics")).toHaveLength(2);
    for (const subject of screen.getAllByText("Mathematics")) expect(subject.tagName).toBe("P");
    expect(screen.queryByText(/questions/i)).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);

    expect(mocks.getPracticeBank).not.toHaveBeenCalled();
  });

  it("when the topics cannot be loaded, the subjects stay and no topic is invented", async () => {
    mocks.fetchCohortTopics.mockRejectedValue(new Error("FunctionsHttpError"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Mathematics")).toBeInTheDocument();
    await user.click(screen.getAllByRole("tab", { name: "By Topic" })[0]);

    expect(screen.queryByText("Algebra")).toBeNull();
    expect(screen.queryByText("Grammar")).toBeNull();
    expect(document.body.textContent ?? "").not.toMatch(LOOKS_LIKE_A_COUNT);

    await user.click(screen.getAllByRole("tab", { name: "By Subject" })[0]);
    expect(screen.getByText("Mathematics")).toBeInTheDocument();
    quiet.mockRestore();
  });
});
