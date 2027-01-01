// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
    isSuperAdmin: false,
    fetchCohortTopics: vi.fn(),
    // what quiz-utilities answers to the count of the questions chosen: at least the number asked, unless a test says otherwise
    fetchQuestionCount: vi.fn(),
    // what live_host_state answers instead of the game, when set
    stateRefusal: null as string | null,
}));

vi.mock("@/hooks/useAdminPermissions", () => ({
    useAdminPermissions: () => ({ isSuperAdmin: mocks.isSuperAdmin }),
}));

vi.mock("@/lib/cohortTables", () => ({
    fetchCohortTopics: (...args: unknown[]) => mocks.fetchCohortTopics(...args),
    fetchQuestionCount: (...args: unknown[]) => mocks.fetchQuestionCount(...args),
}));

// The pages speak to the database and to one Edge Function; both are stood in for here.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } },
}));

// A toast has no toaster here: what the page says is read from the call.
vi.mock("sonner", () => ({
    toast: { error: vi.fn(), success: vi.fn() },
}));

// The select asks the page for its size, which a test page cannot answer.
vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
});
// And it scrolls its options into view and captures the pointer, which a test page cannot do either.
HTMLElement.prototype.hasPointerCapture = HTMLElement.prototype.hasPointerCapture ?? (() => false);
HTMLElement.prototype.releasePointerCapture = HTMLElement.prototype.releasePointerCapture ?? (() => undefined);
HTMLElement.prototype.scrollIntoView = HTMLElement.prototype.scrollIntoView ?? (() => undefined);

import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { forgetHostCode, getHostCode, rememberHostCode } from "@/lib/liveHostCode";
import AdminLivePage from "../AdminLivePage";
import AdminLiveNewPage from "../AdminLiveNewPage";
import AdminLiveGamePage from "../AdminLiveGamePage";

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);
const invoke = vi.mocked(supabase.functions.invoke as unknown as (...args: unknown[]) => Promise<unknown>);

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const OTHER_ID = "1a2b3c4d-0000-4000-8000-000000000001";
const JOIN_CODE = "13579";
const RIGHT_CODE = "12345";
const WRONG_CODE = "00000";
const LOCKING_CODE = "11111";

const GAME = {
    id: GAME_ID,
    title: "Friday quiz",
    class_year: "year_6",
    subject: "Mathematics",
    topics: ["Algebra"],
    question_count: 10,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: false,
    state: "lobby",
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: JOIN_CODE,
    created_at: "2027-01-01T10:00:00+00:00",
    ended_at: null,
};
const OTHER_GAME = { ...GAME, id: OTHER_ID, title: "Old game", state: "ended", join_code: "24680" };
const HOST_STATE = {
    ok: true,
    game: GAME,
    players: [
        { id: "p1", name: "Chiamaka O.", guest: false, score: 0, removed: false },
        { id: "p2", name: "Ada", guest: true, score: 0, removed: false },
        { id: "p3", name: null, guest: true, score: 0, removed: true },
    ],
    question: null,
    answered: 0,
};

type Spy = ReturnType<typeof vi.fn>;
type Chain = Record<string, unknown> & { delete: Spy; eq: Spy };

// A chain of the client that answers whatever it is told, however the query is built.
function chain(outcome: unknown): Chain {
    const query: Record<string, unknown> = {};
    for (const method of ["select", "order", "eq"]) query[method] = vi.fn(() => query);
    query.delete = vi.fn(() => query);
    query.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
        Promise.resolve(outcome).then(resolve, reject);
    return query as Chain;
}

function answerTables() {
    vi.mocked(supabase.from).mockImplementation((table: string) => {
        if (table === "live_games") return chain({ data: [GAME, OTHER_GAME], error: null }) as never;
        if (table === "live_players") {
            return chain({
                data: [
                    { game_id: GAME_ID, removed: false },
                    { game_id: GAME_ID, removed: false },
                    { game_id: GAME_ID, removed: true },
                ],
                error: null,
            }) as never;
        }
        throw new Error(`no stand-in for ${table}`);
    });
}

function answerRpc() {
    rpc.mockImplementation(async (name, args) => {
        const a = (args ?? {}) as Record<string, unknown>;
        if (name === "live_host_check") {
            if (a.p_host_code === WRONG_CODE) return { data: { ok: false, error: "bad_code" }, error: null };
            if (a.p_host_code === LOCKING_CODE) return { data: { ok: false, error: "locked" }, error: null };
            return { data: { ok: true }, error: null };
        }
        if (name === "live_host_state") {
            if (mocks.stateRefusal) return { data: { ok: false, error: mocks.stateRefusal }, error: null };
            return { data: HOST_STATE, error: null };
        }
        if (name === "live_create_game") return { data: { ok: true, game_id: GAME_ID, join_code: JOIN_CODE }, error: null };
        if (name === "live_reset_host_code") return { data: { ok: true }, error: null };
        throw new Error(`no stand-in for ${String(name)}`);
    });
}

function renderAt(path: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route path="/admin/live" element={<AdminLivePage />} />
                    <Route path="/admin/live/new" element={<AdminLiveNewPage />} />
                    <Route path="/admin/live/:gameId" element={<AdminLiveGamePage />} />
                    <Route path="/admin/live/:gameId/host" element={<p>The screen for the room</p>} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>,
    );
}

beforeEach(() => {
    mocks.isSuperAdmin = false;
    mocks.stateRefusal = null;
    mocks.fetchCohortTopics.mockReset();
    mocks.fetchCohortTopics.mockResolvedValue({ Mathematics: ["Algebra", "Fractions"] });
    mocks.fetchQuestionCount.mockReset();
    mocks.fetchQuestionCount.mockResolvedValue(10);
    rpc.mockReset();
    invoke.mockReset();
    vi.mocked(supabase.from).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    forgetHostCode(GAME_ID);
    forgetHostCode(OTHER_ID);
    answerTables();
    answerRpc();
});

describe("the list of live quizzes", () => {
    it("lists each game with its state and how many are in it", async () => {
        renderAt("/admin/live");
        expect(await screen.findByText("Friday quiz")).toBeInTheDocument();
        expect(screen.getByText("Lobby open")).toBeInTheDocument();
        expect(screen.getByText("Old game")).toBeInTheDocument();
        expect(screen.getByText("Ended")).toBeInTheDocument();
        // two players are in the first game; the one removed is not counted
        expect(screen.getAllByText("2")).toHaveLength(1);
    });

    it("opens a game only with its host code, and a wrong code is said so", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live");
        await screen.findByText("Friday quiz");
        await user.click(screen.getAllByRole("button", { name: "Open" })[0]);
        const dialog = await screen.findByRole("dialog");
        const input = within(dialog).getByLabelText("Host code");
        await user.type(input, WRONG_CODE);
        await user.click(within(dialog).getByRole("button", { name: "Open the game" }));
        expect(await within(dialog).findByRole("alert")).toHaveTextContent("That host code is not right.");
        expect(getHostCode(GAME_ID)).toBeNull();
        await user.type(input, RIGHT_CODE);
        await user.click(within(dialog).getByRole("button", { name: "Open the game" }));
        // on the page of the game now, behind the code this tab remembers
        expect(await screen.findByText(JOIN_CODE)).toBeInTheDocument();
        expect(getHostCode(GAME_ID)).toBe(RIGHT_CODE);
    });

    it("offers to set a host code again to a super admin only", async () => {
        renderAt("/admin/live");
        await screen.findByText("Friday quiz");
        expect(screen.queryByRole("button", { name: "Reset host code" })).not.toBeInTheDocument();
    });

    it("offers to set a host code again to a super admin", async () => {
        mocks.isSuperAdmin = true;
        renderAt("/admin/live");
        await screen.findByText("Friday quiz");
        expect(await screen.findAllByRole("button", { name: "Reset host code" })).toHaveLength(2);
    });

    it("sets a host code again with the database function, and forgets the old one", async () => {
        mocks.isSuperAdmin = true;
        rememberHostCode(GAME_ID, RIGHT_CODE);
        const user = userEvent.setup();
        renderAt("/admin/live");
        await screen.findByText("Friday quiz");
        await user.click(screen.getAllByRole("button", { name: "Reset host code" })[0]);
        const dialog = await screen.findByRole("dialog");
        await user.type(within(dialog).getByLabelText("New host code"), "98765");
        await user.click(within(dialog).getByRole("button", { name: "Set the code" }));
        await waitFor(() => expect(rpc).toHaveBeenCalledWith("live_reset_host_code", { p_game_id: GAME_ID, p_new_code: "98765" }));
        await waitFor(() => expect(getHostCode(GAME_ID)).toBeNull());
    });

    it("deletes a game after its confirmation", async () => {
        const user = userEvent.setup();
        rememberHostCode(GAME_ID, RIGHT_CODE);
        renderAt("/admin/live");
        await screen.findByText("Friday quiz");
        await user.click(screen.getAllByRole("button", { name: "Delete" })[0]);
        const dialog = await screen.findByRole("alertdialog");
        await user.click(within(dialog).getByRole("button", { name: "Delete" }));
        await waitFor(() => {
            const chains = vi.mocked(supabase.from).mock.results.map((r) => r.value as ReturnType<typeof chain>);
            const removal = chains.find((q) => q.delete.mock.calls.length > 0);
            expect(removal?.eq).toHaveBeenCalledWith("id", GAME_ID);
        });
        expect(getHostCode(GAME_ID)).toBeNull();
    });
});

describe("the page of a game", () => {
    it("asks for the host code while this tab does not have it", async () => {
        const user = userEvent.setup();
        renderAt(`/admin/live/${GAME_ID}`);
        expect(await screen.findByText("Open this live quiz")).toBeInTheDocument();
        expect(screen.queryByText(JOIN_CODE)).not.toBeInTheDocument();
        await user.type(screen.getByLabelText("Host code"), WRONG_CODE);
        await user.click(screen.getByRole("button", { name: "Open the game" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("That host code is not right.");
        expect(getHostCode(GAME_ID)).toBeNull();
        expect(rpc).toHaveBeenCalledWith("live_host_check", { p_game_id: GAME_ID, p_host_code: WRONG_CODE });
    });

    it("shows the game code, the state and the players once the code is right", async () => {
        const user = userEvent.setup();
        renderAt(`/admin/live/${GAME_ID}`);
        await user.type(await screen.findByLabelText("Host code"), RIGHT_CODE);
        await user.click(screen.getByRole("button", { name: "Open the game" }));
        expect(await screen.findByText(JOIN_CODE)).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: /Friday quiz/ })).toBeInTheDocument();
        expect(screen.getByText("Lobby open")).toBeInTheDocument();
        expect(screen.getByText("Chiamaka O.")).toBeInTheDocument();
        expect(screen.getByText("2 in the game")).toBeInTheDocument();
        // the player who was removed is not listed
        expect(screen.queryByText("A guest")).not.toBeInTheDocument();
        expect(screen.getByText("Players can join now.")).toBeInTheDocument();
    });

    it("opens the game at once when this tab remembers the code", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        renderAt(`/admin/live/${GAME_ID}`);
        expect(await screen.findByText(JOIN_CODE)).toBeInTheDocument();
        expect(screen.queryByLabelText("Host code")).not.toBeInTheDocument();
    });

    it("has Present, which opens the screen for the room in this tab, with the code still remembered", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        const user = userEvent.setup();
        renderAt(`/admin/live/${GAME_ID}`);
        await screen.findByText(JOIN_CODE);
        await user.click(screen.getByRole("link", { name: "Present" }));
        expect(await screen.findByText("The screen for the room")).toBeInTheDocument();
        expect(getHostCode(GAME_ID)).toBe(RIGHT_CODE);
    });

    it("takes a step through the function, with the game, the code and the step", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        const user = userEvent.setup();
        invoke.mockResolvedValueOnce({ data: { ok: true, delivered: true, action: "start", game: { ...GAME, state: "question" } }, error: null });
        renderAt(`/admin/live/${GAME_ID}`);
        await screen.findByText(JOIN_CODE);
        await user.click(screen.getByRole("button", { name: "Start the game" }));
        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("live-game", {
                body: { action: "host", game_id: GAME_ID, host_code: RIGHT_CODE, step: "start" },
            }),
        );
    });

    it("removes a player through the function", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        const user = userEvent.setup();
        invoke.mockResolvedValueOnce({ data: { ok: true, players: 1, delivered: true }, error: null });
        renderAt(`/admin/live/${GAME_ID}`);
        await screen.findByText(JOIN_CODE);
        await user.click(screen.getAllByRole("button", { name: "Remove" })[0]);
        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("live-game", {
                body: { action: "remove_player", game_id: GAME_ID, host_code: RIGHT_CODE, player_id: "p1" },
            }),
        );
    });

    it("says that the live service is out of reach, and keeps the page", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        const user = userEvent.setup();
        invoke.mockResolvedValueOnce({ data: null, error: new Error("offline") });
        renderAt(`/admin/live/${GAME_ID}`);
        await screen.findByText(JOIN_CODE);
        await user.click(screen.getByRole("button", { name: "Start the game" }));
        await waitFor(() =>
            expect(toast.error).toHaveBeenCalledWith("The live service could not be reached. Try again in a moment."),
        );
        expect(screen.getByText(JOIN_CODE)).toBeInTheDocument();
    });

    it("asks for the code again when it no longer opens the game", async () => {
        rememberHostCode(GAME_ID, RIGHT_CODE);
        mocks.stateRefusal = "locked";
        renderAt(`/admin/live/${GAME_ID}`);
        expect(await screen.findByText("Open this live quiz")).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent("Too many wrong codes. Try again in fifteen minutes.");
        expect(getHostCode(GAME_ID)).toBeNull();
    });
});

describe("the setup of a live quiz", () => {
    const typeInto = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
        const field = screen.getByLabelText(label);
        await user.clear(field);
        await user.type(field, text);
    };

    it("says what is missing before anything is sent", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        expect(await screen.findByText("The title must be at least 3 characters.")).toBeInTheDocument();
        expect(screen.getByText("The host code is five digits.")).toBeInTheDocument();
        expect(rpc).not.toHaveBeenCalled();
    });

    it("creates the game with what was typed, and shows the game code once", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await typeInto(user, "Questions", "12");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        expect(await screen.findByTestId("join-code")).toHaveTextContent(JOIN_CODE);
        expect(rpc).toHaveBeenCalledWith(
            "live_create_game",
            expect.objectContaining({
                p_title: "Friday quiz: fractions",
                p_class_year: "year_6",
                p_question_count: 12,
                p_question_seconds: 10,
                p_answer_seconds: 20,
                p_host_code: "54321",
                p_subject: null,
                p_topics: [],
                p_guests_allowed: false,
            }),
        );
        expect(screen.getByText(/shown here once/)).toBeInTheDocument();
    });

    it("opens the new game with the host code just typed", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        await screen.findByTestId("join-code");
        await user.click(screen.getByRole("button", { name: "Open the game" }));
        // the page of the game, with the state read behind 54321
        expect(await screen.findByText(JOIN_CODE, { selector: "p" })).toBeInTheDocument();
        expect(getHostCode(GAME_ID)).toBe("54321");
    });

    it("gives the sentence of the database when it refuses", async () => {
        rpc.mockResolvedValueOnce({ data: { ok: false, error: "no_questions" }, error: null });
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        expect(await screen.findByRole("alert")).toHaveTextContent(
            "The question bank has no question for this subject and these topics.",
        );
        expect(screen.queryByTestId("join-code")).not.toBeInTheDocument();
    });

    it("with Mixed chosen, lists no topic and says why", async () => {
        renderAt("/admin/live/new");
        await screen.findByText("To pick topics, choose one subject.");
        expect(screen.getByText("A mixed game takes every topic of every subject.")).toBeInTheDocument();
        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        expect(mocks.fetchCohortTopics).toHaveBeenCalledWith("year_6");
    });

    it("lists the topics of a subject once it is chosen, and sends the ones ticked", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await user.click(await screen.findByRole("combobox", { name: "Subject" }));
        await user.click(await screen.findByRole("option", { name: "Mathematics" }));
        await user.click(await screen.findByRole("checkbox", { name: "Algebra" }));
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        await screen.findByTestId("join-code");
        expect(rpc).toHaveBeenCalledWith(
            "live_create_game",
            expect.objectContaining({ p_subject: "Mathematics", p_topics: ["Algebra"] }),
        );
    });

    it("keeps a number out of its range from being sent", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await typeInto(user, "Questions", "41");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        expect(await screen.findByText("At most 40.")).toBeInTheDocument();
        expect(rpc).not.toHaveBeenCalled();
    });
});

// The warning of the setup page when the topics chosen hold fewer questions than the game asks.
// The owner decided it on 2027-01-01: the page warns, and the game can still be made.
describe("the setup of a live quiz: the size of the bank", () => {
    type Asked = { classYear: string; subject: string; topics: string[]; limit: number };
    const asked = () => mocks.fetchQuestionCount.mock.calls.map(([call]) => call as Asked);
    const typeInto = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
        const field = screen.getByLabelText(label);
        await user.clear(field);
        await user.type(field, text);
    };

    const chooseMathematics = async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(await screen.findByRole("combobox", { name: "Subject" }));
        await user.click(await screen.findByRole("option", { name: "Mathematics" }));
    };

    it("warns when the topics chosen hold fewer questions than the game asks, and names the small ones", async () => {
        // the two topics together hold 4; Algebra holds 1 and Fractions 3; the whole subject holds enough
        mocks.fetchQuestionCount.mockImplementation(async (call: { topics: string[] }) => {
            const { topics } = call;
            if (topics.length === 0) return 10;
            if (topics.length === 2) return 4;
            return topics[0] === "Algebra" ? 1 : 3;
        });
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await chooseMathematics(user);
        await user.click(await screen.findByRole("checkbox", { name: "Algebra" }));
        await user.click(await screen.findByRole("checkbox", { name: "Fractions" }));
        expect(await screen.findByTestId("topics-warning")).toHaveTextContent(
            "These topics hold only 4 questions between them. The game will have 4 questions, not 10. " +
                "By topic: Algebra (1 question), Fractions (3 questions).",
        );
        // said again where the host creates the game, and it stops nothing
        expect(screen.getAllByText(/These topics hold only 4 questions/)).toHaveLength(2);
        expect(screen.getByRole("button", { name: "Create the live quiz" })).toBeEnabled();
        // every call names the class, the subject and the number the game asks; the two topics are
        // asked for together, and then each on its own
        const calls = asked();
        expect(calls.every((call) => call.classYear === "year_6" && call.subject === "Mathematics" && call.limit === 10)).toBe(true);
        expect(calls.map((call) => call.topics)).toEqual(expect.arrayContaining([["Algebra", "Fractions"], ["Algebra"], ["Fractions"]]));
    });

    it("says nothing when the topics hold enough, and asks for no topic on its own", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await chooseMathematics(user);
        await user.click(await screen.findByRole("checkbox", { name: "Algebra" }));
        await user.click(await screen.findByRole("checkbox", { name: "Fractions" }));
        // the whole subject, then the topics as they were ticked: nothing more
        await waitFor(() => expect(asked().map((call) => call.topics)).toEqual([[], ["Algebra"], ["Algebra", "Fractions"]]));
        expect(screen.queryByTestId("topics-warning")).not.toBeInTheDocument();
        expect(screen.queryByText(/holds only/)).not.toBeInTheDocument();
    });

    it("for a whole subject with fewer questions than asked, names the subject", async () => {
        // no topic ticked: the whole subject holds 8
        mocks.fetchQuestionCount.mockResolvedValue(8);
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await chooseMathematics(user);
        expect(await screen.findByTestId("topics-warning")).toHaveTextContent(
            '"Mathematics" holds only 8 questions. The game will have 8 questions, not 10.',
        );
    });

    it("with Mixed chosen, asks for no count", async () => {
        renderAt("/admin/live/new");
        await screen.findByText("To pick topics, choose one subject.");
        expect(mocks.fetchQuestionCount).not.toHaveBeenCalled();
        expect(screen.queryByTestId("topics-warning")).not.toBeInTheDocument();
    });

    it("when the count cannot be had, says nothing, and the game is still made", async () => {
        mocks.fetchQuestionCount.mockRejectedValue(new Error("offline"));
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await chooseMathematics(user);
        await user.click(await screen.findByRole("checkbox", { name: "Algebra" }));
        // the whole subject, then the subject with Algebra ticked: both answered with a fault
        await waitFor(() => expect(asked().map((call) => call.topics)).toEqual([[], ["Algebra"]]));
        await typeInto(user, "Title", "Friday quiz: fractions");
        await typeInto(user, "Host code", "54321");
        await user.click(screen.getByRole("button", { name: "Create the live quiz" }));
        expect(await screen.findByTestId("join-code")).toHaveTextContent(JOIN_CODE);
        expect(screen.queryByTestId("topics-warning")).not.toBeInTheDocument();
    });

    it("asks nothing for a number out of range", async () => {
        const user = userEvent.setup();
        renderAt("/admin/live/new");
        await chooseMathematics(user);
        await typeInto(user, "Questions", "41");
        await typeInto(user, "Title", "Friday quiz: fractions");
        // the whole subject was asked for with the number of the form (10); 41 never leaves the page
        expect(asked().length).toBeGreaterThan(0);
        expect(asked().some((call) => call.limit === 41)).toBe(false);
        expect(screen.queryByTestId("topics-warning")).not.toBeInTheDocument();
    });
});
