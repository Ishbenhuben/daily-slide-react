import type {
  DevAccessResponse,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';

/** The server refused a score (e.g. 401 when the player isn't signed in). */
export class ScoreSubmissionError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Score submission failed (${status})`);
    this.name = 'ScoreSubmissionError';
    this.status = status;
  }
}

export class LeaderboardManager {
  async submitScore(
    mode: LeaderboardMode,
    moves: number
  ): Promise<SubmitLeaderboardScoreResponse> {
    const response = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, moves }),
    });

    if (!response.ok) {
      throw new ScoreSubmissionError(response.status);
    }

    const result: unknown = await response.json();
    if (!isSubmitLeaderboardScoreResponse(result)) {
      throw new Error('Score submission returned an invalid response');
    }

    return result;
  }

  /** True for subreddit mods; false on any failure. */
  async getCanSkip(): Promise<boolean> {
    try {
      const response = await fetch('/api/dev-access');
      if (!response.ok) {
        return false;
      }
      const result: unknown = await response.json();
      return isDevAccessResponse(result) && result.canSkip;
    } catch (error: unknown) {
      console.error('Dev access check failed:', error);
      return false;
    }
  }

  async getLeaderboard(mode: LeaderboardMode): Promise<LeaderboardResponse> {
    const response = await fetch(`/api/leaderboard?mode=${mode}`);
    if (!response.ok) {
      throw new Error(`Leaderboard request failed (${response.status})`);
    }

    const result: unknown = await response.json();
    if (!isLeaderboardResponse(result)) {
      throw new Error('Leaderboard request returned an invalid response');
    }

    return result;
  }
}

function isLeaderboardScoreGroup(
  value: unknown
): value is LeaderboardScoreGroup {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.moves) &&
    Number.isSafeInteger(value.rank) &&
    Number.isSafeInteger(value.players) &&
    Array.isArray(value.usernames) &&
    value.usernames.every((name) => typeof name === 'string')
  );
}

function isLeaderboardStanding(value: unknown): value is LeaderboardStanding {
  return (
    isRecord(value) &&
    typeof value.username === 'string' &&
    Number.isSafeInteger(value.moves) &&
    Number.isSafeInteger(value.rank) &&
    Number.isSafeInteger(value.playersBehind)
  );
}

function isLeaderboardResponse(value: unknown): value is LeaderboardResponse {
  return (
    isRecord(value) &&
    typeof value.day === 'string' &&
    isLeaderboardMode(value.mode) &&
    Array.isArray(value.scoreGroups) &&
    value.scoreGroups.every(isLeaderboardScoreGroup) &&
    Number.isSafeInteger(value.totalPlayers) &&
    (value.player === null || isLeaderboardStanding(value.player))
  );
}

function isSubmitLeaderboardScoreResponse(
  value: unknown
): value is SubmitLeaderboardScoreResponse {
  return (
    isRecord(value) &&
    typeof value.bestScore === 'number' &&
    Number.isSafeInteger(value.bestScore) &&
    typeof value.isPersonalBest === 'boolean' &&
    typeof value.par === 'number' &&
    Number.isSafeInteger(value.par) &&
    value.par > 0 &&
    isLeaderboardResponse(value)
  );
}

function isDevAccessResponse(value: unknown): value is DevAccessResponse {
  return isRecord(value) && typeof value.canSkip === 'boolean';
}

function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return value === 'standard' || value === 'challenge';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
