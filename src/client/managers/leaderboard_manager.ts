import type {
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardResponse,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';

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
      throw new Error(`Score submission failed (${response.status})`);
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
    Number.isSafeInteger(value.moves)
  );
}

function isLeaderboardResponse(value: unknown): value is LeaderboardResponse {
  return (
    isRecord(value) &&
    typeof value.day === 'string' &&
    isLeaderboardMode(value.mode) &&
    Array.isArray(value.entries) &&
    value.entries.every(isLeaderboardEntry)
  );
}

function isSubmitLeaderboardScoreResponse(
  value: unknown
): value is SubmitLeaderboardScoreResponse {
  return (
    isRecord(value) &&
    typeof value.day === 'string' &&
    isLeaderboardMode(value.mode) &&
    Array.isArray(value.entries) &&
    value.entries.every(isLeaderboardEntry) &&
    typeof value.bestScore === 'number' &&
    Number.isSafeInteger(value.bestScore) &&
    typeof value.isPersonalBest === 'boolean' &&
    typeof value.par === 'number' &&
    Number.isSafeInteger(value.par) &&
    value.par > 0
  );
}

function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return value === 'standard' || value === 'challenge';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
