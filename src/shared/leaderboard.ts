import type {
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
} from './api';
import { getChallengeUrl } from './challenge';

// A daily leaderboard lives in three Redis keys:
// - a sorted set of user id -> best moves (lower is better),
// - a hash of user id -> username,
// - a hash of moves -> how many players have that best score, so the whole
//   distribution (and every rank) is one read, whatever the player count.
// Shared so the local dev mock runs the same logic as the Devvit server.

/** How many players finished with a given move count. */
type ScoreCount = { moves: number; players: number };

const SCORE_ROW_COUNT = 10;
const NAMES_PER_ROW = 10;
const LEADERBOARD_TTL_SECONDS = 90 * 24 * 60 * 60;

/** The Redis operations used here (a subset of Devvit's redis client). */
export type LeaderboardStore = {
  zRange(
    key: string,
    start: number,
    stop: number,
    options: {
      by: 'rank' | 'score';
      limit?: { offset: number; count: number };
    }
  ): Promise<{ member: string; score: number }[]>;
  zCard(key: string): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zAdd(
    key: string,
    ...members: { member: string; score: number }[]
  ): Promise<number>;
  hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
};

export function getLeaderboardKey(day: string, mode: LeaderboardMode): string {
  return `leaderboard:v1:${day}:${mode}`;
}

export function getUsernamesKey(leaderboardKey: string): string {
  return `${leaderboardKey}:usernames`;
}

function getCountsKey(leaderboardKey: string): string {
  return `${leaderboardKey}:counts`;
}

/** Saves the player's score if it beats their best so far. */
export async function saveScore(
  store: LeaderboardStore,
  day: string,
  mode: LeaderboardMode,
  playerId: string,
  username: string,
  moves: number
): Promise<{ bestScore: number; isPersonalBest: boolean }> {
  const key = getLeaderboardKey(day, mode);
  const usernamesKey = getUsernamesKey(key);
  const countsKey = getCountsKey(key);

  const previousBest = await store.zScore(key, playerId);
  const isPersonalBest = previousBest === undefined || moves < previousBest;
  if (isPersonalBest) {
    await store.zAdd(key, { member: playerId, score: moves });
    // Move the player from their old score's count to the new one.
    await Promise.all([
      store.hIncrBy(countsKey, String(moves), 1),
      previousBest === undefined
        ? undefined
        : store.hIncrBy(countsKey, String(previousBest), -1),
    ]);
  }
  await store.hSet(usernamesKey, { [playerId]: username });
  await Promise.all(
    [key, usernamesKey, countsKey].map((name) =>
      store.expire(name, LEADERBOARD_TTL_SECONDS)
    )
  );

  return {
    bestScore: isPersonalBest ? moves : (previousBest ?? moves),
    isPersonalBest,
  };
}

export async function readLeaderboard(
  store: LeaderboardStore,
  day: string,
  mode: LeaderboardMode,
  playerId: string | undefined
): Promise<LeaderboardResponse> {
  const key = getLeaderboardKey(day, mode);
  const [distribution, playerScore] = await Promise.all([
    readDistribution(store, key),
    playerId === undefined ? undefined : store.zScore(key, playerId),
  ]);
  const totalPlayers = distribution.reduce(
    (sum, { players }) => sum + players,
    0
  );

  // Competition ranks: 1 + everyone with a better score.
  const groups: Omit<LeaderboardScoreGroup, 'usernames'>[] = [];
  let betterCount = 0;
  for (const { moves, players } of distribution) {
    groups.push({ moves, rank: betterCount + 1, players });
    betterCount += players;
  }
  const countPlayers = (include: (moves: number) => boolean): number =>
    distribution
      .filter(({ moves }) => include(moves))
      .reduce((sum, { players }) => sum + players, 0);

  // A few names for each of the best scores.
  const rows = groups.slice(0, SCORE_ROW_COUNT);
  const rowIds = await Promise.all(
    rows.map(async ({ moves }) =>
      (
        await store.zRange(key, moves, moves, {
          by: 'score',
          limit: { offset: 0, count: NAMES_PER_ROW },
        })
      ).map(({ member }) => member)
    )
  );

  // One lookup for every username shown.
  const ids = [
    ...new Set([
      ...rowIds.flat(),
      ...(playerId === undefined ? [] : [playerId]),
    ]),
  ];
  const names = ids.length ? await store.hMGet(getUsernamesKey(key), ids) : [];
  const usernames = new Map(
    ids.map((id, index) => [id, names[index] ?? 'Redditor'])
  );
  const nameOf = (id: string): string => usernames.get(id) ?? 'Redditor';

  const scoreGroups: LeaderboardScoreGroup[] = rows.map((row, index) => ({
    ...row,
    usernames: (rowIds[index] ?? []).map(nameOf),
  }));

  const player: LeaderboardStanding | null =
    playerId !== undefined && playerScore !== undefined
      ? {
          username: nameOf(playerId),
          moves: playerScore,
          rank: 1 + countPlayers((moves) => moves < playerScore),
          playersBehind: countPlayers((moves) => moves > playerScore),
        }
      : null;

  return { day, mode, scoreGroups, totalPlayers, player };
}

/** Every score anyone got today and how many players got it, best first. */
async function readDistribution(
  store: LeaderboardStore,
  key: string
): Promise<ScoreCount[]> {
  const countsKey = getCountsKey(key);
  const [counts, totalPlayers] = await Promise.all([
    store.hGetAll(countsKey),
    store.zCard(key),
  ]);
  let distribution = toDistribution(counts);

  // The counts are kept next to the scores, not atomically with them. If
  // they ever disagree (or predate the counts), rebuild them from the scores.
  const counted = distribution.reduce((sum, { players }) => sum + players, 0);
  if (counted !== totalPlayers) {
    const tally: Record<string, string> = {};
    // Zero out scores nobody has any more.
    for (const field of Object.keys(counts)) {
      tally[field] = '0';
    }
    for (const { score } of await store.zRange(key, 0, -1, { by: 'rank' })) {
      tally[String(score)] = String(Number(tally[String(score)] ?? 0) + 1);
    }
    if (Object.keys(tally).length > 0) {
      await store.hSet(countsKey, tally);
    }
    distribution = toDistribution(tally);
  }
  return distribution;
}

function toDistribution(counts: Record<string, string>): ScoreCount[] {
  return Object.entries(counts)
    .map(([moves, players]) => ({
      moves: Number(moves),
      players: Number(players),
    }))
    .filter(
      ({ moves, players }) =>
        Number.isSafeInteger(moves) &&
        Number.isSafeInteger(players) &&
        players > 0
    )
    .sort((a, b) => a.moves - b.moves);
}

/**
 * A link to the post carrying the player's saved best score as a challenge,
 * or undefined if they haven't finished this mode today. The score comes
 * from the board, not the client, so shared challenges are real results.
 */
export async function createChallengeLink(
  store: LeaderboardStore,
  day: string,
  mode: LeaderboardMode,
  playerId: string,
  postUrl: string
): Promise<string | undefined> {
  const key = getLeaderboardKey(day, mode);
  const [moves, [username]] = await Promise.all([
    store.zScore(key, playerId),
    store.hMGet(getUsernamesKey(key), [playerId]),
  ]);
  if (moves === undefined || !username) {
    return undefined;
  }
  return getChallengeUrl(postUrl, { username, mode, moves, day });
}
