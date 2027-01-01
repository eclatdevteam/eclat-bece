// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { forgetHostCode, rememberHostCode } from "@/lib/liveHostCode";
import { LiveRefused } from "@/services/live";
import type { LivePublicGame } from "@/services/livePlayer";
import { LIVE_PRESENTER_START, ROOM_NOT_TOLD, type LivePresenterView } from "@/hooks/useLivePresenter";
import AdminLiveHostPage from "../AdminLiveHostPage";

// What the hook tells the screen: stood in for, so that each test sets where the game is.
const mocks = vi.hoisted(() => ({
    presenter: {} as Record<string, unknown>,
}));

vi.mock("@/hooks/useLivePresenter", async (original) => ({
    ...(await original<typeof import("@/hooks/useLivePresenter")>()),
    useLivePresenter: () => mocks.presenter,
}));

// The form of the host code speaks to the database; it is stood in for.
vi.mock("@/integrations/supabase/client", () => ({
    supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() }, channel: vi.fn() },
}));

// A dialog captures the pointer, which a test page cannot do.
HTMLElement.prototype.hasPointerCapture = HTMLElement.prototype.hasPointerCapture ?? (() => false);
HTMLElement.prototype.releasePointerCapture = HTMLElement.prototype.releasePointerCapture ?? (() => undefined);
HTMLElement.prototype.scrollIntoView = HTMLElement.prototype.scrollIntoView ?? (() => undefined);

const GAME_ID = "9d2f6a14-6c1e-4f2b-9a53-1f0c7b2e5a77";
const CODE = "12345";

const GAME: LivePublicGame = {
    id: GAME_ID,
    title: "Friday quiz",
    state: "lobby",
    class_year: "year_6",
    subject: "Mathematics",
    topics: ["Algebra"],
    question_count: 3,
    question_seconds: 10,
    answer_seconds: 20,
    guests_allowed: true,
    current_index: 0,
    question_started_at: null,
    lobby_locked: false,
    join_code: "13579",
};
const QUESTION = {
    text: "What is 2 + 2?",
    image_url: null,
    passage: null,
    options: [0, 1, 2, 3].map((index) => ({ index, text: `Option ${index}`, image_url: null })),
};
const ADA = { id: "p1", name: "Ada", guest: true, score: 900, removed: false };
const BOLA = { id: "p2", name: "Bola A.", guest: false, score: 500, removed: false };
const TAKEN_OUT = { id: "p3", name: null, guest: true, score: 0, removed: true };
const NOW = 1_800_000_000_000;
// the question of the tests: four seconds into its reading, twenty seconds to answer once it opens
const OPENED_AT = NOW + 4_000;
const CLOSES_AT = OPENED_AT + 20_000;

const view = (over: Partial<LivePresenterView> = {}): LivePresenterView => ({
    ...LIVE_PRESENTER_START,
    game: GAME,
    players: [ADA, BOLA, TAKEN_OUT],
    playersIn: 2,
    ...over,
});

type Presenter = {
    view: LivePresenterView;
    now: number;
    phase: "reading" | "answering" | "over" | null;
    listening: boolean;
    refusal: LiveRefused | null;
    busy: string | null;
    step: ReturnType<typeof vi.fn>;
    removePlayer: ReturnType<typeof vi.fn>;
    reread: ReturnType<typeof vi.fn>;
    dismissNotice: ReturnType<typeof vi.fn>;
};

let presenter: Presenter;

beforeEach(() => {
    presenter = {
        view: view(),
        now: NOW,
        phase: null,
        listening: true,
        refusal: null,
        busy: null,
        step: vi.fn(),
        removePlayer: vi.fn(),
        reread: vi.fn(),
        dismissNotice: vi.fn(),
    };
    mocks.presenter = presenter;
    rememberHostCode(GAME_ID, CODE);
});

afterEach(() => {
    forgetHostCode(GAME_ID);
});

const theQuestion = (over: Partial<LivePresenterView["question"]> = {}) => ({ ...QUESTION, ...over });

function renderScreen() {
    return render(
        <MemoryRouter initialEntries={[`/admin/live/${GAME_ID}/host`]}>
            <Routes>
                <Route path="/admin/live/:gameId/host" element={<AdminLiveHostPage />} />
                <Route path="/admin/live/:gameId" element={<p>The page of the game</p>} />
            </Routes>
        </MemoryRouter>,
    );
}

describe("the presenter screen", () => {
    it("asks for the host code while this tab does not have it, and offers the way back", async () => {
        forgetHostCode(GAME_ID);
        const user = userEvent.setup();
        renderScreen();
        expect(await screen.findByText("Present this live quiz")).toBeInTheDocument();
        expect(screen.getByLabelText("Host code")).toBeInTheDocument();
        expect(screen.queryByTestId("presenter-code")).not.toBeInTheDocument();
        await user.click(screen.getByRole("link", { name: "Back to the game" }));
        expect(await screen.findByText("The page of the game")).toBeInTheDocument();
    });

    it("waits while the game is being opened", () => {
        presenter.view = { ...LIVE_PRESENTER_START };
        renderScreen();
        expect(screen.getByRole("status")).toHaveTextContent("Opening the game...");
    });

    it("a game that is not opened yet: its title, what it holds, and the lobby opens from here", async () => {
        const user = userEvent.setup();
        presenter.view = view({ game: { ...GAME, state: "draft", join_code: null } });
        renderScreen();
        expect(screen.getByRole("heading", { name: "Friday quiz" })).toBeInTheDocument();
        expect(screen.getByText(/Year 6 · Mathematics · 3 questions/)).toBeInTheDocument();
        expect(screen.queryByText("13579")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "End the game" })).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Open the lobby" }));
        expect(presenter.step).toHaveBeenCalledWith("open_lobby");
    });

    it("the lobby: the game code, where to join, who is in, and the buttons of the host", async () => {
        const user = userEvent.setup();
        renderScreen();
        expect(screen.getByTestId("presenter-code")).toHaveTextContent("13579");
        expect(screen.getByText(/Join at/)).toHaveTextContent(`Join at ${window.location.origin}/live`);
        expect(screen.getByRole("list", { name: "Players" })).toHaveTextContent("AdaBola A.");
        expect(screen.getByText("2 in the game")).toBeInTheDocument();
        // a player who was taken out is not in the lobby
        expect(screen.queryByText("A guest")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Start the game" })).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Lock the lobby" }));
        expect(presenter.step).toHaveBeenCalledWith("lock_lobby");
    });

    it("a locked lobby says so, and can be unlocked", async () => {
        const user = userEvent.setup();
        presenter.view = view({ game: { ...GAME, lobby_locked: true } });
        renderScreen();
        expect(screen.getByText("2 in the game. The lobby is locked.")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Unlock the lobby" }));
        expect(presenter.step).toHaveBeenCalledWith("unlock_lobby");
    });

    it("the lobby with nobody in it asks before it starts", async () => {
        const user = userEvent.setup();
        presenter.view = view({ players: [], playersIn: 0 });
        renderScreen();
        expect(await screen.findByText("Waiting for players...")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Start the game" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("Nobody has joined yet. Start anyway?");
        expect(presenter.step).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole("button", { name: "Start anyway" }));
        expect(presenter.step).toHaveBeenCalledWith("start");
    });

    it("takes a player out of the lobby", async () => {
        const user = userEvent.setup();
        renderScreen();
        await user.click(screen.getByRole("button", { name: "Take Bola A. out of the game" }));
        expect(presenter.removePlayer).toHaveBeenCalledWith("p2");
    });

    it("a question being read: the question, no option yet, and the question can be skipped", async () => {
        const user = userEvent.setup();
        presenter.view = view({ game: { ...GAME, state: "question" }, question: theQuestion(), opensAt: OPENED_AT, closesAt: CLOSES_AT });
        presenter.phase = "reading";
        renderScreen();
        expect(screen.getByTestId("presenter-question")).toHaveAttribute("data-phase", "reading");
        expect(screen.getByRole("heading", { name: "What is 2 + 2?" })).toBeInTheDocument();
        expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
        expect(screen.getByText("Read the question")).toBeInTheDocument();
        expect(screen.getByTestId("presenter-seconds")).toHaveTextContent("4s");
        expect(screen.getByText("Get ready…")).toBeInTheDocument();
        expect(screen.queryAllByTestId(/^presenter-option-/)).toHaveLength(0);
        expect(screen.queryByTestId("presenter-answered")).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Skip the question" }));
        expect(presenter.step).toHaveBeenCalledWith("close_question");
    });

    it("a question with a passage shows the passage", () => {
        presenter.view = view({
            game: { ...GAME, state: "question" },
            question: theQuestion({ passage: { title: "The river", text: "A river runs through it." } }),
            opensAt: OPENED_AT,
            closesAt: CLOSES_AT,
        });
        presenter.phase = "reading";
        renderScreen();
        expect(screen.getByText("The river")).toBeInTheDocument();
        expect(screen.getByText("A river runs through it.")).toBeInTheDocument();
    });

    it("a question open for answers: the four options in their shapes, how many answered, and the count", async () => {
        presenter.view = view({
            game: { ...GAME, state: "question", current_index: 1 },
            question: theQuestion(),
            opensAt: NOW - 1_000,
            closesAt: NOW + 19_000,
            answered: 1,
        });
        presenter.phase = "answering";
        renderScreen();
        expect(screen.getByText("Question 2 of 3")).toBeInTheDocument();
        expect(screen.getByText("Answer now")).toBeInTheDocument();
        expect(screen.getByTestId("presenter-answered")).toHaveTextContent("1 of 2 answered");
        ["Option 0", "Option 1", "Option 2", "Option 3"].forEach((text, index) => {
            expect(screen.getByTestId(`presenter-option-${index}`)).toHaveTextContent(text);
        });
        // nothing says which one is right
        expect(screen.queryByLabelText("The right answer")).not.toBeInTheDocument();
        expect(screen.getByTestId("presenter-seconds")).toHaveTextContent("19s");
    });

    it("a question whose time is up says so", () => {
        presenter.view = view({ game: { ...GAME, state: "question" }, question: theQuestion(), opensAt: NOW - 31_000, closesAt: NOW - 11_000 });
        presenter.phase = "over";
        renderScreen();
        expect(screen.getByTestId("presenter-question")).toHaveAttribute("data-phase", "over");
        expect(screen.getByText("Time's up")).toBeInTheDocument();
        expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
        expect(screen.queryByTestId("presenter-seconds")).not.toBeInTheDocument();
    });

    it("the scores: the right option marked, how many answered, the best five, and the next question", async () => {
        const user = userEvent.setup();
        presenter.view = view({
            game: { ...GAME, state: "scores" },
            question: theQuestion({ correct_index: 2 }),
            closed: { position: 0, correct_index: 2, answered: 2 },
            top: [
                { name: "Ada", score: 900 },
                { name: "Bola A.", score: 500 },
                { name: "Chiamaka O.", score: 0 },
            ],
            answered: 2,
        });
        renderScreen();
        expect(screen.getByTestId("presenter-option-2")).toHaveTextContent("Option 2");
        expect(within(screen.getByTestId("presenter-option-2")).getByLabelText("The right answer")).toBeInTheDocument();
        expect(screen.getByRole("list", { name: "The best five" })).toHaveTextContent("1stAda9002ndBola A.5003rdChiamaka O.0");
        expect(screen.getByText("2 of 2 answered")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Next question" }));
        expect(presenter.step).toHaveBeenCalledWith("next");
    });

    it("the scores of the last question offer the podium", () => {
        presenter.view = view({ game: { ...GAME, state: "scores", current_index: 2 }, question: theQuestion({ correct_index: 0 }), closed: { position: 2, correct_index: 0, answered: 1 } });
        renderScreen();
        expect(screen.getByRole("button", { name: "Show the podium" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Next question" })).not.toBeInTheDocument();
    });

    it("the end: the podium, and the way back to the game", async () => {
        const user = userEvent.setup();
        presenter.view = view({ game: { ...GAME, state: "ended" }, podium: [{ name: "Ada", score: 1_900 }, { name: "Bola A.", score: 500 }] });
        renderScreen();
        expect(screen.getByRole("heading", { name: "The podium" })).toBeInTheDocument();
        expect(screen.getByText("Ada")).toBeInTheDocument();
        expect(screen.getByText("1,900 points")).toBeInTheDocument();
        expect(screen.getByText("Thanks for playing.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "End the game" })).not.toBeInTheDocument();
        await user.click(screen.getByRole("link", { name: "Back to the game page" }));
        expect(await screen.findByText("The page of the game")).toBeInTheDocument();
    });

    it("a game that ended with nobody in it says so", () => {
        presenter.view = view({ game: { ...GAME, state: "ended" }, podium: [] });
        renderScreen();
        expect(screen.getByText("Nobody played this game.")).toBeInTheDocument();
    });

    it("ending the game asks first", async () => {
        const user = userEvent.setup();
        renderScreen();
        await user.click(screen.getByRole("button", { name: "End the game" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("End the game now?");
        expect(presenter.step).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole("button", { name: "End the game" }));
        expect(presenter.step).toHaveBeenCalledWith("end");
    });

    it("a notice is shown, and can be dismissed; a step in progress waits", async () => {
        const user = userEvent.setup();
        presenter.view = view({ notice: ROOM_NOT_TOLD });
        presenter.busy = "start";
        renderScreen();
        expect(screen.getByRole("alert")).toHaveTextContent(ROOM_NOT_TOLD);
        expect(screen.getByRole("button", { name: "Start the game" })).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Dismiss" }));
        expect(presenter.dismissNotice).toHaveBeenCalled();
    });

    it("says when it follows the game live, and when it only reads it", () => {
        const said = () => screen.getAllByRole("status").map((element) => element.textContent).join(" | ");
        const { unmount } = renderScreen();
        expect(said()).toContain("Following live");
        unmount();
        presenter.listening = false;
        renderScreen();
        expect(said()).toContain("Reading the game every few seconds");
    });

    it("when the host code no longer opens the game, the screen asks for it again and says why", async () => {
        presenter.refusal = new LiveRefused("bad_code");
        renderScreen();
        expect(await screen.findByText("Present this live quiz")).toBeInTheDocument();
        expect(screen.getByRole("alert")).toHaveTextContent("That host code is not right.");
    });
});
