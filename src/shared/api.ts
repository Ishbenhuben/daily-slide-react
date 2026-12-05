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

export type LeaderboardEntry = {
  /** Competition rank: tied scores share a rank (1, 1, 3, ...). */
  rank: number;
  username: string;
  moves: number;
  isCurrentPlayer: boolean;
};

/** Everyone who finished with the same move count. */
export type LeaderboardScoreGroup = {
  moves: number;
  rank: number;
  players: number;
  /** Up to a handful of the players' names, to cycle through. */
  usernames: string[];
};

/** The signed-in player's own result, wherever they placed. */
export type LeaderboardStanding = {
  username: string;
  moves: number;
  rank: number;
};

export type LeaderboardResponse = {
  day: string;
  mode: LeaderboardMode;
  /** The top players, best first. */
  entries: LeaderboardEntry[];
  /** The best few distinct scores, best first. */
  scoreGroups: LeaderboardScoreGroup[];
  totalPlayers: number;
  /** Null when the player hasn't finished this puzzle (or isn't signed in). */
  player: LeaderboardStanding | null;
};

export type SubmitLeaderboardScoreRequest = {
  mode: LeaderboardMode;
  moves: number;
};

export type SubmitLeaderboardScoreResponse = LeaderboardResponse & {
  bestScore: number;
  isPersonalBest: boolean;
};
