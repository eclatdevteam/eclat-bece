import type { ArenaMatchResult, DifficultyLevel } from "@/services/gamification/types";

export interface QuizOption {
  text: string;
  image_url?: string | null;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: QuizOption[];
  correctAnswer: number;
  explanation: string;
  subject: string;
  difficulty?: DifficultyLevel;
  topic?: string;
  image_url?: string | null;
  passage?: {
    title: string | null;
    passage_text: string;
  } | null;
}

export interface DuelOutcomeState {
  isMatchComplete: boolean;
  matchResult?: ArenaMatchResult;
}
