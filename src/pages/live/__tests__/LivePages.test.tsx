// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { LiveGameView } from "@/hooks/useLiveGame";
import type { LivePublicGame, LiveRoomQuestion } from "@/services/livePlayer";
import LiveJoinPage from "../LiveJoinPage";
import LivePlayPage from "../LivePlayPage";

const mocks = vi.hoisted(() => ({
    user: null as unknown,
    handleLoginClick: vi.fn(),
    useLiveGame: vi.fn(),
    answer: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({
    useAuth: () => ({ user: mocks.user, session: null, loading: false, signOut: vi.fn() }),
}));

vi.mock("@/hooks/usePublicAuthAction", () => ({
    usePublicAuthAction: () => ({ handleLoginClick: mocks.handleLoginClick, handleGetStartedClick: vi.fn() }),
}));

// The page of a game asks one hook where the game is; that hook is stood in for here and tested apart.
vi.mock("@/hooks/useLiveGame", () => ({
    useLiveGame: (...args: unknown[]) => mocks.useLiveGame(...args),
    LIVE_GAME_START: { phase: "joining", message: null, game: null, question: null, opensAt: null, closesAt: null, choice: null, note: null, live: false, closed: null, top: null, players: null, you: null, podium: null },
}));

// The join page speaks to the database; its function calls are stood in for. The navigation and the
// footer of the public pages are not what is tested.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } },
}));
vi.mock("@/components/Navigation", () => ({ Navigation: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
HTMLElement.prototype.scrollIntoView = HTMLElement.prototype.scrollIntoView ?? (() => undefined);

import { supabase } from "@/integrations/supabase/client";
import { LIVE_GAME_START as START } from "@/hooks/useLiveGame";

const rpc = vi.mocked(supabase.rpc as unknown as (...args: unknown[]) => Promise<unknown>);

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const CODE = "13579";
const GAME: LivePublicGame = {
    id: GAME_ID,
    title: "Friday quiz",
    state: "lobby",
    class_year: "year_6",
    subject: null,
    topics: [],
    question_count: 10,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: true,
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: CODE,
};
const QUESTION: LiveRoomQuestion = {
    text: "What is 2 + 2?",
    image_url: null,
    passage: null,
    options: [0, 1, 2, 3].map((index) => ({ index, text: `Option ${index}`, image_url: null })),
};
const STUDENT = { id: "u1", user_metadata: { full_name: "Chiamaka Okafor" } };
const GUEST_KEPT = { playerId: "p1", secret: "a-guest-secret", nickname: "Ada Obi" };

let db: { lookup?: unknown; join?: unknown };

function Where() {
    const location = useLocation();
    return <p data-testid="where">{location.pathname}</p>;
}

function renderAt(path: string) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Where />
            <Routes>
                <Route path="/live" element={<LiveJoinPage />} />
                <Route path="/live/:gameId" element={<LivePlayPage />} />
            </Routes>
        </MemoryRouter>,
    );
}

// What the page of a game is told about the game.
function theGameShows(view: Partial<LiveGameView> & Pick<LiveGameView, "phase">, now = Date.now()) {
    mocks.useLiveGame.mockImplementation(() => ({
        view: { ...START, game: GAME, ...view },
        now,
        listening: true,
        answer: mocks.answer,
        sync: vi.fn(),
    }));
}

const typeInto = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
    await user.type(screen.getByLabelText(label), text);
};

beforeEach(() => {
    mocks.user = null;
    mocks.handleLoginClick.mockReset();
    mocks.useLiveGame.mockReset();
    // until a test says what the game shows, the page knows nothing: it is still joining
    mocks.useLiveGame.mockImplementation(() => ({ view: START, now: Date.now(), listening: false, answer: mocks.answer, sync: vi.fn() }));
    mocks.answer.mockReset();
    rpc.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    db = {
        lookup: { data: { ok: true, game: GAME }, error: null },
        join: { data: { ok: true, player_id: "p1", game: GAME }, error: null },
    };
    rpc.mockImplementation(async (name) => {
        switch (name) {
            case "live_lookup_by_code":
                return db.lookup;
            case "live_join_game":
                return db.join;
            default:
                throw new Error(`no stand-in for ${String(name)}`);
        }
    });
});

describe("the join page", () => {
    it("finds the game by its code and says what state it is in", async () => {
        const user = userEvent.setup();
        renderAt("/live");
        expect(screen.getByRole("button", { name: "Find the game" })).toBeDisabled();
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        expect(await screen.findByText("Friday quiz")).toBeInTheDocument();
        expect(screen.getByText(/The lobby is open/)).toBeInTheDocument();
        expect(rpc).toHaveBeenCalledWith("live_lookup_by_code", { p_join_code: CODE });
    });

    it("takes digits only, five of them", async () => {
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", "a1b2 34567");
        expect(screen.getByLabelText("Game code")).toHaveValue("12345");
    });

    it("says when no game has the code", async () => {
        db.lookup = { data: { ok: false, error: "not_found" }, error: null };
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", "00000");
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("No game has this code.");
    });

    it("a visitor joins a game that allows guests under a nickname, keeps the way back, and goes to the game", async () => {
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        await typeInto(user, "Nickname", "Ada  Obi");
        await user.click(screen.getByRole("button", { name: "Play as a guest" }));
        await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(`/live/${GAME_ID}`));
        expect(rpc).toHaveBeenCalledWith("live_join_game", {
            p_join_code: CODE,
            p_nickname: "Ada Obi",
            p_guest_secret: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/),
        });
        expect(JSON.parse(localStorage.getItem(`eclat-live-guest:${GAME_ID}`) ?? "null")).toEqual({
            playerId: "p1",
            secret: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/),
            nickname: "Ada Obi",
        });
    });

    it("keeps the button off while the nickname breaks the rule", async () => {
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        const button = screen.getByRole("button", { name: "Play as a guest" });
        expect(button).toBeDisabled();
        await typeInto(user, "Nickname", "ad");
        expect(button).toBeDisabled();
        await user.clear(screen.getByLabelText("Nickname"));
        await typeInto(user, "Nickname", "Ada!!");
        expect(button).toBeDisabled();
        await user.clear(screen.getByLabelText("Nickname"));
        await typeInto(user, "Nickname", "Ada");
        // three letters are one too few: the rule wants four
        expect(button).toBeDisabled();
        await typeInto(user, "Nickname", " B");
        expect(button).toBeEnabled();
    });

    it("a signed-in student joins with the code alone, and no nickname is asked", async () => {
        mocks.user = STUDENT;
        db.join = { data: { ok: true, player_id: "p2", game: GAME }, error: null };
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        expect(screen.queryByLabelText("Nickname")).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Join the game" }));
        await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(`/live/${GAME_ID}`));
        expect(rpc).toHaveBeenCalledWith("live_join_game", { p_join_code: CODE, p_nickname: undefined, p_guest_secret: undefined });
        expect(sessionStorage.getItem(`eclat-live-player:${GAME_ID}`)).toBe("p2");
        expect(localStorage.length).toBe(0);
    });

    it("a game without guests sends a visitor to sign in", async () => {
        db.lookup = { data: { ok: true, game: { ...GAME, guests_allowed: false } }, error: null };
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        expect(await screen.findByText("This game takes players with an account only.")).toBeInTheDocument();
        expect(screen.queryByLabelText("Nickname")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Join the game|Play as a guest/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Sign in, then come back" }));
        expect(mocks.handleLoginClick).toHaveBeenCalledTimes(1);
        expect(rpc).not.toHaveBeenCalledWith("live_join_game", expect.anything());
    });

    it("a visitor is told when a game that allows guests is for students only because they are signed in as somebody else", async () => {
        mocks.user = { id: "u9", user_metadata: {} };
        db.join = { data: { ok: false, error: "students_only" }, error: null };
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        await user.click(screen.getByRole("button", { name: "Join the game" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("Only a student account can play. Sign out to play as a guest.");
    });

    it("gives the sentence of the database when it refuses the join", async () => {
        db.join = { data: { ok: false, error: "nickname_taken" }, error: null };
        const user = userEvent.setup();
        renderAt("/live");
        await typeInto(user, "Game code", CODE);
        await user.click(screen.getByRole("button", { name: "Find the game" }));
        await typeInto(user, "Nickname", "Ada Obi");
        await user.click(screen.getByRole("button", { name: "Play as a guest" }));
        expect(await screen.findByRole("alert")).toHaveTextContent("That name is taken in this game. Try another.");
        expect(screen.getByTestId("where")).toHaveTextContent("/live");
    });

    it("looks a code up at once when it came whole in the address", async () => {
        renderAt(`/live?code=${CODE}`);
        expect(await screen.findByText("Friday quiz")).toBeInTheDocument();
        expect(rpc).toHaveBeenCalledWith("live_lookup_by_code", { p_join_code: CODE });
    });

    it("a guest of this browser who is in the game already goes straight back in", async () => {
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, JSON.stringify(GUEST_KEPT));
        renderAt(`/live?code=${CODE}`);
        await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(`/live/${GAME_ID}`));
        expect(rpc).not.toHaveBeenCalledWith("live_join_game", expect.anything());
    });
});

describe("the page of a game", () => {
    // a guest plays in these, unless a test says otherwise
    beforeEach(() => {
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, JSON.stringify(GUEST_KEPT));
    });

    it("the lobby: in, and waiting for the host, under the guest's nickname", async () => {
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, JSON.stringify(GUEST_KEPT));
        theGameShows({ phase: "lobby" });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("You're in.")).toBeInTheDocument();
        expect(screen.getByText("Waiting for the host...")).toBeInTheDocument();
        expect(screen.getByText("Ada Obi")).toBeInTheDocument();
        expect(screen.getByText("Friday quiz")).toBeInTheDocument();
        expect(mocks.useLiveGame).toHaveBeenCalledWith(GAME_ID, "p1", "a-guest-secret", true);
    });

    it("a student plays under their own name", async () => {
        mocks.user = STUDENT;
        theGameShows({ phase: "lobby" });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Chiamaka Okafor")).toBeInTheDocument();
        expect(mocks.useLiveGame).toHaveBeenCalledWith(GAME_ID, null, null, true);
    });

    it("somebody with no account and no way in is sent to join", async () => {
        mocks.user = null;
        localStorage.clear();
        theGameShows({ phase: "joining" });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("You are not in this game.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Join a game" })).toHaveAttribute("href", "/live");
        expect(mocks.useLiveGame).toHaveBeenCalledWith(GAME_ID, null, null, false);
    });

    it("a question shows the four shapes, which take a tap while answers are open", async () => {
        const user = userEvent.setup();
        const now = 50_000;
        theGameShows(
            {
                phase: "question",
                game: { ...GAME, state: "question", current_index: 2 },
                question: QUESTION,
                opensAt: now - 10_000,
                closesAt: now + 20_000,
                live: true,
            },
            now,
        );
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Question 3 of 10")).toBeInTheDocument();
        for (const name of ["Red triangle", "Blue diamond", "Yellow circle", "Green square"]) {
            expect(screen.getByRole("button", { name })).toBeEnabled();
        }
        await user.click(screen.getByRole("button", { name: "Yellow circle" }));
        expect(mocks.answer).toHaveBeenCalledWith(2);
    });

    it("while the question is read, the shapes wait, and the seconds are shown", async () => {
        const now = 50_000;
        theGameShows({ phase: "question", game: { ...GAME, state: "question" }, question: QUESTION, opensAt: now + 6_000, closesAt: now + 26_000, live: true }, now);
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Read the question on the screen.")).toBeInTheDocument();
        expect(screen.getByText("6")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Red triangle" })).toBeDisabled();
    });

    it("an answer saved shows the shape chosen and says so, and takes no second tap", async () => {
        const now = 50_000;
        theGameShows({ phase: "question", game: { ...GAME, state: "question" }, question: QUESTION, opensAt: now - 1000, closesAt: now + 19_000, choice: { index: 1 }, note: "Answer saved.", live: true }, now);
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByRole("status")).toHaveTextContent("Answer saved.");
        expect(screen.getByRole("button", { name: "Blue diamond" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: "Yellow circle" })).toBeDisabled();
    });

    it("after the question: the new score is shown at once, and a place only once it is known", async () => {
        theGameShows({
            phase: "scores",
            game: { ...GAME, state: "scores" },
            choice: { index: 1, correct: true, points: 737 },
            live: true,
            you: { score: 737, name: "Ngozi I" },
            players: 2,
            top: [{ name: "Weird O.", score: 908 }],
        });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Right!")).toBeInTheDocument();
        const line = screen.getByText((_, element) => element.tagName === "P" && (element.textContent ?? "").startsWith("Score"));
        expect(line).toHaveTextContent(/^Score\s*737$/);
        expect(screen.getByText("Weird O.")).toBeInTheDocument();
    });

    it("after the question: right, the points, and the place", async () => {
        theGameShows({
            phase: "scores",
            game: { ...GAME, state: "scores" },
            choice: { index: 2, correct: true, points: 900 },
            live: true,
            you: { score: 1900, place: 4, name: "Ada Obi" },
            players: 12,
            top: [{ name: "Bola A.", score: 2500 }],
        });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Right!")).toBeInTheDocument();
        expect(screen.getByText("+900")).toBeInTheDocument();
        expect(screen.getByText(/4th of 12/)).toBeInTheDocument();
        expect(screen.getByText("Bola A.")).toBeInTheDocument();
        expect(screen.getByText("2,500")).toBeInTheDocument();
    });

    it("time's up when the phone saw the question and sent nothing", async () => {
        theGameShows({ phase: "scores", game: { ...GAME, state: "scores" }, choice: null, live: true });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("Time's up.")).toBeInTheDocument();
    });

    it("the podium at the end, and the guest's way back is forgotten", async () => {
        localStorage.setItem(`eclat-live-guest:${GAME_ID}`, JSON.stringify(GUEST_KEPT));
        theGameShows({
            phase: "ended",
            game: { ...GAME, state: "ended" },
            podium: [{ name: "Bola A.", score: 2500 }, { name: "Ada Obi", score: 1900 }, { name: "Tunde", score: 1200 }],
            you: { score: 1900, place: 2, name: "Ada Obi" },
            players: 12,
        });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("The podium")).toBeInTheDocument();
        // the place and the score are styled words inside the sentence
        expect(screen.getByText(/You are/)).toHaveTextContent("You are 2nd of 12 with 1,900 points.");
        expect(screen.getByText("Thanks for playing.")).toBeInTheDocument();
        await waitFor(() => expect(localStorage.getItem(`eclat-live-guest:${GAME_ID}`)).toBeNull());
    });

    it("taken out by the host", async () => {
        theGameShows({ phase: "removed", message: "The host took you out of this game." });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByText("The host took you out of this game.")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Back to Éclat" })).toHaveAttribute("href", "/");
    });

    it("a refusal is said, with the way to join", async () => {
        theGameShows({ phase: "refused", message: "You are not in this game." });
        renderAt(`/live/${GAME_ID}`);
        expect(await screen.findByRole("alert")).toHaveTextContent("You are not in this game.");
    });
});
