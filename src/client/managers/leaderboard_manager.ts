import type {
  LeaderboardEntry,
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

function isLeaderboardEntry(value: unknown): value is LeaderboardEntry {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.rank) &&
    typeof value.username === 'string' &&
    typeof value.moves === 'number' &&
    Number.isSafeInteger(value.moves) &&
    typeof value.isCurrentPlayer === 'boolean'
  );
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
    Number.isSafeInteger(value.rank)
  );
}

function isLeaderboardResponse(value: unknown): value is LeaderboardResponse {
  return (
    isRecord(value) &&
    typeof value.day === 'string' &&
    isLeaderboardMode(value.mode) &&
    Array.isArray(value.entries) &&
    value.entries.every(isLeaderboardEntry) &&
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
    isLeaderboardResponse(value)
  );
}

function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return value === 'standard' || value === 'challenge';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
