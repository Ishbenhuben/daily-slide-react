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

/** Everyone who finished with the same move count. */
export type LeaderboardScoreGroup = {
  moves: number;
  /** Competition rank: tied players share a rank (1, 1, 3, ...). */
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
  /** How many players finished with a worse score. */
  playersBehind: number;
};

export type LeaderboardResponse = {
  day: string;
  mode: LeaderboardMode;
  /** The best few scores with some of their players' names, best first. */
  scoreGroups: LeaderboardScoreGroup[];
  totalPlayers: number;
  /** Null when the player hasn't finished this puzzle (or isn't signed in). */
  player: LeaderboardStanding | null;
};

export type ShareLinkRequest = {
  mode: LeaderboardMode;
};

/** A link to today's post that carries the player's score as a challenge. */
export type ShareLinkResponse = {
  url: string;
};

export type SubmitLeaderboardScoreRequest = {
  mode: LeaderboardMode;
  moves: number;
};

export type SubmitLeaderboardScoreResponse = LeaderboardResponse & {
  bestScore: number;
  isPersonalBest: boolean;
};
