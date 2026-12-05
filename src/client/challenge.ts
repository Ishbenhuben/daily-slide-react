import { getShareData } from '@devvit/web/client';
import type { LeaderboardMode } from '../shared/api';

// A challenge rides along with a shared post link (Devvit's share `data`),
// so whoever opens it can try to beat the sharer's score. The data comes
// from the link, so it's untrusted: everything is validated, and it is only
// ever shown as a claim ("u/name says..."), never written to the board.

export type Challenge = {
  username: string;
  mode: LeaderboardMode;
  moves: number;
  /** Puzzle day (YYYY-MM-DD) the score was for. */
  day: string;
};

// Short keys: the share data is capped at 1024 characters.
type ChallengeData = {
  v: 1;
  u: string;
  m: LeaderboardMode;
  s: number;
  d: string;
};

export function encodeChallenge({
  username,
  mode,
  moves,
  day,
}: Challenge): string {
  const data: ChallengeData = { v: 1, u: username, m: mode, s: moves, d: day };
  return JSON.stringify(data);
}

/**
 * The challenge this post was opened with, if any, for the given puzzle day
 * (a link to another day's post doesn't count).
 */
export function getChallenge(day: string): Challenge | undefined {
  const challenge = decodeChallenge(readShareData());
  return challenge?.day === day ? challenge : undefined;
}

function readShareData(): string | undefined {
  try {
    return getShareData();
  } catch {
    // Not running on Reddit.
    return undefined;
  }
}

function decodeChallenge(raw: string | undefined): Challenge | undefined {
  if (!raw) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    !('v' in value) ||
    value.v !== 1 ||
    !('u' in value) ||
    !('m' in value) ||
    !('s' in value) ||
    !('d' in value)
  ) {
    return undefined;
  }
  const { u, m, s, d } = value;
  if (
    typeof u !== 'string' ||
    // Reddit usernames: 3–20 letters, digits, "_" or "-".
    !/^[\w-]{3,20}$/.test(u) ||
    (m !== 'standard' && m !== 'challenge') ||
    typeof s !== 'number' ||
    !Number.isSafeInteger(s) ||
    s < 1 ||
    s > 999 ||
    typeof d !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d)
  ) {
    return undefined;
  }
  return { username: u, mode: m, moves: s, day: d };
}

/** e.g. "u/name solved Standard in 11 swipes. Can you beat it?" */
export function describeChallenge({
  username,
  mode,
  moves,
}: Challenge): string {
  const modeLabel = mode === 'standard' ? 'Standard' : 'Challenge';
  return `u/${username} solved ${modeLabel} in ${swipesLabel(moves)}. Can you beat it?`;
}

/** How the player's own score compares, once they have one. */
export function describeChallengeResult(
  { username, moves }: Challenge,
  playerMoves: number
): string {
  if (playerMoves < moves) {
    return `You beat u/${username}'s ${swipesLabel(moves)}!`;
  }
  if (playerMoves === moves) {
    return `You tied u/${username} at ${swipesLabel(moves)}`;
  }
  return `u/${username} still leads with ${swipesLabel(moves)}`;
}

function swipesLabel(moves: number): string {
  return `${moves} ${moves === 1 ? 'swipe' : 'swipes'}`;
}
