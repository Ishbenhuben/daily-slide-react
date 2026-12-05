import type { LeaderboardMode } from './api';

// A challenge rides along with a shared post link (Devvit's share data, the
// `devvitshare` URL param), so whoever opens it can try to beat the
// sharer's score. Links can be edited by anyone, so decoding validates
// everything, and a challenge is only ever displayed, never written to the
// leaderboard.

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

export function decodeChallenge(
  raw: string | undefined
): Challenge | undefined {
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

/**
 * A link to a post that opens with the challenge attached: the same
 * `devvitshare` param Devvit's own share sheet uses, read back on the other
 * end with getShareData().
 */
export function getChallengeUrl(postUrl: string, challenge: Challenge): string {
  const url = new URL(postUrl);
  url.searchParams.set(
    'devvitshare',
    JSON.stringify({ userData: encodeChallenge(challenge) })
  );
  return url.toString();
}

/** The canonical URL of a post. */
export function getPostUrl(subredditName: string, postId: string): string {
  return `https://www.reddit.com/r/${subredditName}/comments/${postId.replace(/^t3_/, '')}/`;
}
