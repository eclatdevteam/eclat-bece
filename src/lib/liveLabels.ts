// The words of a live game on the admin side.
import { format } from "date-fns";
import type { LiveGameState } from "@/services/live";

export const LIVE_STATE_LABELS: Record<LiveGameState, string> = {
    draft: "Not opened yet",
    lobby: "Lobby open",
    question: "In progress",
    scores: "Scores",
    ended: "Ended",
};

const LIVE_STATE_STYLES: Record<LiveGameState, string> = {
    draft: "bg-gray-100 text-gray-800",
    lobby: "bg-blue-100 text-blue-800",
    question: "bg-green-100 text-green-800",
    scores: "bg-purple-100 text-purple-800",
    ended: "bg-gray-100 text-gray-600",
};

export const liveStateStyle = (state: LiveGameState) => LIVE_STATE_STYLES[state];

export const LIVE_CLASS_LABELS: Record<"year_6" | "year_9", string> = {
    year_6: "Year 6",
    year_9: "Year 9",
};

export const formatLiveWhen = (iso: string) => format(new Date(iso), "MMM d, yyyy, h:mm a");

/** 1st, 2nd, 3rd, 4th. */
export const ordinal = (n: number) => {
    const suffixes = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return `${n}${suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]}`;
};
