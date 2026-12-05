import type {
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
} from './api';

// Reads a daily leaderboard from a Redis sorted set (member = user id,
// score = moves, lower is better) plus a hash of user id -> username.
// Shared so the local dev mock runs the same logic as the Devvit server.

const TOP_ENTRY_COUNT = 10;
const SCORE_GROUP_COUNT = 5;
const NAMES_PER_GROUP = 10;
// Moves are whole numbers, so "scores above s" is the range [s + 1, max].
const MAX_SCORE = Number.MAX_SAFE_INTEGER;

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
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
};

export function getLeaderboardKey(day: string, mode: LeaderboardMode): string {
  return `leaderboard:v1:${day}:${mode}`;
}

export function getUsernamesKey(leaderboardKey: string): string {
  return `${leaderboardKey}:usernames`;
}

export async function readLeaderboard(
  store: LeaderboardStore,
  day: string,
  mode: LeaderboardMode,
  playerId: string | undefined
): Promise<LeaderboardResponse> {
  const key = getLeaderboardKey(day, mode);
  const [top, totalPlayers, playerScore] = await Promise.all([
    store.zRange(key, 0, TOP_ENTRY_COUNT - 1, { by: 'rank' }),
    store.zCard(key),
    playerId === undefined ? undefined : store.zScore(key, playerId),
  ]);

  // Players with equal scores sort together, so the 0-based rank of the
  // first player at a score is the number of players who did better.
  const countBetterThan = async (score: number): Promise<number> => {
    const [first] = await store.zRange(key, score, score, {
      by: 'score',
      limit: { offset: 0, count: 1 },
    });
    return first ? ((await store.zRank(key, first.member)) ?? 0) : 0;
  };

  // Walk the distinct scores from the best, one group at a time.
  const groups: {
    moves: number;
    rank: number;
    players: number;
    ids: string[];
  }[] = [];
  let groupScore = top[0]?.score;
  let betterCount = 0;
  while (groupScore !== undefined && groups.length < SCORE_GROUP_COUNT) {
    const [members, [next]] = await Promise.all([
      store.zRange(key, groupScore, groupScore, {
        by: 'score',
        limit: { offset: 0, count: NAMES_PER_GROUP },
      }),
      store.zRange(key, groupScore + 1, MAX_SCORE, {
        by: 'score',
        limit: { offset: 0, count: 1 },
      }),
    ]);
    const nextBetterCount = next
      ? ((await store.zRank(key, next.member)) ?? totalPlayers)
      : totalPlayers;
    groups.push({
      moves: groupScore,
      rank: betterCount + 1,
      players: nextBetterCount - betterCount,
      ids: members.map(({ member }) => member),
    });
    groupScore = next?.score;
    betterCount = nextBetterCount;
  }

  const playerRank =
    playerScore === undefined
      ? undefined
      : (await countBetterThan(playerScore)) + 1;

  // One lookup for every username shown.
  const ids = [
    ...new Set([
      ...top.map(({ member }) => member),
      ...groups.flatMap((group) => group.ids),
      ...(playerId === undefined ? [] : [playerId]),
    ]),
  ];
  const names = ids.length ? await store.hMGet(getUsernamesKey(key), ids) : [];
  const usernames = new Map(
    ids.map((id, index) => [id, names[index] ?? 'Redditor'])
  );
  const nameOf = (id: string): string => usernames.get(id) ?? 'Redditor';

  // Competition ranks within the top list: ties share the earlier rank.
  const entries: LeaderboardEntry[] = [];
  top.forEach(({ member, score }, index) => {
    const previous = entries[index - 1];
    entries.push({
      rank: previous && previous.moves === score ? previous.rank : index + 1,
      username: nameOf(member),
      moves: score,
      isCurrentPlayer: member === playerId,
    });
  });

  const scoreGroups: LeaderboardScoreGroup[] = groups.map((group) => ({
    moves: group.moves,
    rank: group.rank,
    players: group.players,
    usernames: group.ids.map(nameOf),
  }));

  const player: LeaderboardStanding | null =
    playerId !== undefined &&
    playerScore !== undefined &&
    playerRank !== undefined
      ? { username: nameOf(playerId), moves: playerScore, rank: playerRank }
      : null;

  return { day, mode, entries, scoreGroups, totalPlayers, player };
}
