import type {
  DevAccessResponse,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
  ShareLinkRequest,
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

/** Why a leaderboard request failed, short enough to show players. */
export class LeaderboardRequestError extends Error {
  /** HTTP status, or undefined when the request never got an answer. */
  readonly status: number | undefined;

  constructor(reason: string, status?: number) {
    super(reason);
    this.name = 'LeaderboardRequestError';
    this.status = status;
  }

  /** Worth trying again: no answer, a server error or rate limiting. */
  get isRetryable(): boolean {
    return (
      this.status === undefined || this.status >= 500 || this.status === 429
    );
  }
}

const RETRY_DELAY_MS = 800;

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

  /**
   * A link to this post carrying the player's saved score as a challenge,
   * or undefined if the server can't make one (e.g. signed out).
   */
  async getShareLink(mode: LeaderboardMode): Promise<string | undefined> {
    const request: ShareLinkRequest = { mode };
    try {
      const response = await fetch('/api/share-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        console.warn(`Share link request failed (${response.status})`);
        return undefined;
      }
      const result: unknown = await response.json();
      return isRecord(result) && typeof result.url === 'string'
        ? result.url
        : undefined;
    } catch (error: unknown) {
      console.warn('Share link request failed:', error);
      return undefined;
    }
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

  /** Loads a board, trying once more after a network or server error. */
  async getLeaderboard(mode: LeaderboardMode): Promise<LeaderboardResponse> {
    try {
      return await this.requestLeaderboard(mode);
    } catch (error: unknown) {
      if (!(error instanceof LeaderboardRequestError) || !error.isRetryable) {
        throw error;
      }
      console.warn(`Leaderboard request failed, retrying: ${error.message}`);
      await new Promise((resolve) =>
        window.setTimeout(resolve, RETRY_DELAY_MS)
      );
      return this.requestLeaderboard(mode);
    }
  }

  private async requestLeaderboard(
    mode: LeaderboardMode
  ): Promise<LeaderboardResponse> {
    let response: Response;
    try {
      response = await fetch(`/api/leaderboard?mode=${mode}`);
    } catch (error: unknown) {
      console.error('Leaderboard request got no response:', error);
      throw new LeaderboardRequestError('no response');
    }
    if (!response.ok) {
      // The server's error body, if any, for the console.
      const body = await response.text().catch(() => '');
      console.error(`Leaderboard request failed (${response.status}):`, body);
      throw new LeaderboardRequestError(
        `error ${response.status}`,
        response.status
      );
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new LeaderboardRequestError('unreadable response', response.status);
    }
    if (!isLeaderboardResponse(result)) {
      // Usually a client and server from different releases (e.g. a cached
      // page after an update); reloading fixes it.
      console.error('Leaderboard response has an unexpected shape:', result);
      throw new LeaderboardRequestError('unexpected response', response.status);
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
