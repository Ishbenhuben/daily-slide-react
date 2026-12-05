export type InitResponse = {
  type: "init";
  postId: string;
  count: number;
  username: string;
};

export type IncrementResponse = {
  type: "increment";
  postId: string;
  count: number;
};

export type DecrementResponse = {
  type: "decrement";
  postId: string;
  count: number;
};

export type LeaderboardMode = "standard" | "challenge";

export const DEFAULT_LEVEL_PARS: Readonly<Record<LeaderboardMode, number>> = {
  standard: 50,
  challenge: 90,
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  moves: number;
};

export type LeaderboardResponse = {
  day: string;
  mode: LeaderboardMode;
  entries: LeaderboardEntry[];
};

export type LevelParResponse = {
  day: string;
  mode: LeaderboardMode;
  par: number;
};

export type StreakStats = {
  currentStreak: number;
  bestStreak: number;
};

export type StreakResponse = StreakStats & {
  today: string;
  completedDaysThisWeek: string[];
};

export type SubmitLeaderboardScoreRequest = {
  mode: LeaderboardMode;
  moves: number;
};

export type SubmitLeaderboardScoreResponse = LeaderboardResponse & {
  bestScore: number;
  isPersonalBest: boolean;
  par: number;
};
