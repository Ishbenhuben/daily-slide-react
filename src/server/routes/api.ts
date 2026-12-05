import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  DecrementResponse,
  DevAccessResponse,
  IncrementResponse,
  InitResponse,
  LevelParResponse,
  LeaderboardMode,
  LeaderboardResponse,
  ShareLinkResponse,
  StreakResponse,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';
import { DEFAULT_LEVEL_PARS } from '../../shared/api';
import { getPostUrl } from '../../shared/challenge';
import {
  createChallengeLink,
  readLeaderboard,
  saveScore,
} from '../../shared/leaderboard';
import { withAvatars } from '../core/avatars';
import { getPostPuzzleDate } from '../../shared/post_puzzle_date';
import { calculateStreak, getUtcDayNumber } from '../../shared/streak';

type ErrorResponse = {
  status: 'error';
  message: string;
};

const PAR_TTL_SECONDS = 90 * 24 * 60 * 60;

export const api = new Hono();

api.get('/init', async (c) => {
  const { postId } = context;

  if (!postId) {
    console.error('API Init Error: postId not found in devvit context');
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required but missing from context',
      },
      400
    );
  }

  try {
    const [count, username] = await Promise.all([
      redis.get('count'),
      reddit.getCurrentUsername(),
    ]);

    return c.json<InitResponse>({
      type: 'init',
      postId: postId,
      count: count ? parseInt(count) : 0,
      username: username ?? 'anonymous',
    });
  } catch (error) {
    console.error(`API Init Error for post ${postId}:`, error);
    let errorMessage = 'Unknown error during initialization';
    if (error instanceof Error) {
      errorMessage = `Initialization failed: ${error.message}`;
    }
    return c.json<ErrorResponse>(
      { status: 'error', message: errorMessage },
      400
    );
  }
});

api.post('/increment', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required',
      },
      400
    );
  }

  const count = await redis.incrBy('count', 1);
  return c.json<IncrementResponse>({
    count,
    postId,
    type: 'increment',
  });
});

api.post('/decrement', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required',
      },
      400
    );
  }

  const count = await redis.incrBy('count', -1);
  return c.json<DecrementResponse>({
    count,
    postId,
    type: 'decrement',
  });
});

// Mods of the subreddit get a Skip button for testing. Skipped runs are
// never submitted, so this only changes what the client shows.
api.get('/dev-access', async (c) => {
  const { subredditName } = context;
  try {
    const user = await reddit.getCurrentUser();
    const permissions =
      user && subredditName
        ? await user.getModPermissionsForSubreddit(subredditName)
        : [];
    return c.json<DevAccessResponse>({ canSkip: permissions.length > 0 });
  } catch (error) {
    console.error('Dev access check failed:', error);
    return c.json<DevAccessResponse>({ canSkip: false });
  }
});

api.get('/leaderboard', async (c) => {
  const mode = c.req.query('mode');
  if (!isLeaderboardMode(mode)) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid leaderboard mode is required' },
      400
    );
  }

  const day =
    getPostPuzzleDate(context.postData?.puzzleDate) ?? getCurrentUtcDay();
  try {
    const leaderboard = await readLeaderboard(redis, day, mode, context.userId);
    return c.json<LeaderboardResponse>(await withAvatars(leaderboard));
  } catch (error) {
    console.error(`Leaderboard read failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to load the leaderboard' },
      500
    );
  }
});

api.get('/par', async (c) => {
  const mode = c.req.query('mode');
  if (!isLeaderboardMode(mode)) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid level mode is required' },
      400
    );
  }

  const day =
    getPostPuzzleDate(context.postData?.puzzleDate) ?? getCurrentUtcDay();
  try {
    const par = await readPar(day, mode);
    return c.json<LevelParResponse>({ day, mode, par });
  } catch (error) {
    console.error(`Par read failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to load the level par' },
      500
    );
  }
});

api.get('/streak', async (c) => {
  const { userId } = context;
  if (!userId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Sign in to view your streak' },
      401
    );
  }

  try {
    const streak = await readStreak(userId, getCurrentUtcDay());
    return c.json<StreakResponse>(streak);
  } catch (error) {
    console.error('Streak read failed:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to load your streak' },
      500
    );
  }
});

api.post('/leaderboard', async (c) => {
  const { userId } = context;
  if (!userId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Sign in to submit a leaderboard score' },
      401
    );
  }

  let request: unknown;
  try {
    request = await c.req.json<unknown>();
  } catch (error) {
    console.error('Leaderboard submission contained invalid JSON:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid JSON request body is required' },
      400
    );
  }

  if (
    typeof request !== 'object' ||
    request === null ||
    !('mode' in request) ||
    !('moves' in request)
  ) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid mode and move count are required' },
      400
    );
  }

  const { mode, moves } = request;
  if (
    !isLeaderboardMode(mode) ||
    typeof moves !== 'number' ||
    !Number.isSafeInteger(moves) ||
    moves < 1
  ) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid mode and positive move count are required' },
      400
    );
  }

  const postPuzzleDate = getPostPuzzleDate(context.postData?.puzzleDate);
  const day = postPuzzleDate ?? getCurrentUtcDay();
  try {
    const username = (await reddit.getCurrentUsername()) ?? 'Redditor';
    const { bestScore, isPersonalBest } = await saveScore(
      redis,
      day,
      mode,
      userId,
      username,
      moves
    );

    const par = await recordLevelCompletion(day, mode, userId, moves);
    await recordPuzzleCompletion(userId, postPuzzleDate);
    const leaderboard = await readLeaderboard(redis, day, mode, userId);
    return c.json<SubmitLeaderboardScoreResponse>(
      await withAvatars({ ...leaderboard, bestScore, isPersonalBest, par })
    );
  } catch (error) {
    console.error(`Leaderboard submission failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to save the leaderboard score' },
      500
    );
  }
});

// A shareable link to this post that opens with the player's score as a
// challenge. Shortened with Reddit's share links where possible.
api.post('/share-link', async (c) => {
  const { userId, postId, subredditName } = context;
  if (!userId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Sign in to share your score' },
      401
    );
  }
  if (!postId || !subredditName) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Sharing needs a post' },
      400
    );
  }

  let request: unknown;
  try {
    request = await c.req.json<unknown>();
  } catch {
    request = undefined;
  }
  const mode =
    typeof request === 'object' && request !== null && 'mode' in request
      ? request.mode
      : undefined;
  if (!isLeaderboardMode(mode)) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'A valid leaderboard mode is required' },
      400
    );
  }

  const day =
    getPostPuzzleDate(context.postData?.puzzleDate) ?? getCurrentUtcDay();
  try {
    const url = await createChallengeLink(
      redis,
      day,
      mode,
      userId,
      getPostUrl(subredditName, postId)
    );
    if (!url) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'Finish the puzzle to share your score' },
        404
      );
    }
    try {
      return c.json<ShareLinkResponse>({
        url: await reddit.createShareUrl(url),
      });
    } catch (error) {
      // The long link works too, it's just less tidy.
      console.error('Share URL shortening failed:', error);
      return c.json<ShareLinkResponse>({ url });
    }
  } catch (error) {
    console.error(`Share link failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to create a share link' },
      500
    );
  }
});

function isLeaderboardMode(value: unknown): value is LeaderboardMode {
  return value === 'standard' || value === 'challenge';
}

function getCurrentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function getStreakKey(userId: string): string {
  return `streak:v1:${userId}:completed-days`;
}

function getParKey(day: string, mode: LeaderboardMode): string {
  return `level-par:v1:${day}:${mode}`;
}

async function readPar(day: string, mode: LeaderboardMode): Promise<number> {
  const key = getParKey(day, mode);
  const values = await redis.hGetAll(key);
  if (Object.keys(values).length === 0) {
    return DEFAULT_LEVEL_PARS[mode];
  }

  const { count: countValue, total: totalValue, par: parValue } = values;
  if (
    countValue === undefined ||
    totalValue === undefined ||
    parValue === undefined
  ) {
    throw new Error(`Par aggregate is invalid for ${day}/${mode}`);
  }

  const count = parseStoredCount(countValue, day, mode);
  const total = parseStoredCount(totalValue, day, mode);
  if (count < 1 || total < 1) {
    throw new Error(`Par aggregate is invalid for ${day}/${mode}`);
  }

  return parseStoredPar(parValue, day, mode);
}

async function recordLevelCompletion(
  day: string,
  mode: LeaderboardMode,
  userId: string,
  moves: number
): Promise<number> {
  const key = getParKey(day, mode);
  const playerField = `player:${userId}`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const transaction = await redis.watch(key);
    const values = await redis.hGetAll(key);
    // Old per-completion records mean this player has already contributed.
    const hasLegacyRun = Object.keys(values).some((field) =>
      field.startsWith(`run:${userId}:`)
    );
    if (values[playerField] !== undefined || hasLegacyRun) {
      await transaction.unwatch();
      return readPar(day, mode);
    }

    const { count: countValue, total: totalValue, par: parValue } = values;
    const isEmpty = Object.keys(values).length === 0;
    if (
      !isEmpty &&
      (countValue === undefined ||
        totalValue === undefined ||
        parValue === undefined)
    ) {
      await transaction.unwatch();
      throw new Error(`Par aggregate is incomplete for ${day}/${mode}`);
    }

    const count = isEmpty ? 0 : parseStoredCount(countValue, day, mode);
    const total = isEmpty ? 0 : parseStoredCount(totalValue, day, mode);
    const nextCount = count + 1;
    const nextPar = Math.round((total + moves) / nextCount);

    await transaction.multi();
    await transaction.hSet(key, {
      [playerField]: String(moves),
      par: String(nextPar),
    });
    await transaction.hIncrBy(key, 'total', moves);
    await transaction.hIncrBy(key, 'count', 1);
    await transaction.expire(key, PAR_TTL_SECONDS);
    const results = await transaction.exec();
    if (results.length > 0) {
      return nextPar;
    }
  }

  throw new Error(`Par update conflicted repeatedly for ${day}/${mode}`);
}

function parseStoredCount(
  value: string | undefined,
  day: string,
  mode: LeaderboardMode
): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Stored par aggregate is invalid for ${day}/${mode}`);
  }
  return parsed;
}

function parseStoredPar(
  value: string,
  day: string,
  mode: LeaderboardMode
): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`Stored par is invalid for ${day}/${mode}`);
  }
  return parsed;
}

async function recordPuzzleCompletion(
  userId: string,
  puzzleDay: string | undefined
): Promise<void> {
  if (!puzzleDay || puzzleDay !== getCurrentUtcDay()) {
    return;
  }

  await redis.zAdd(getStreakKey(userId), {
    member: puzzleDay,
    score: getUtcDayNumber(puzzleDay),
  });
}

async function readStreak(
  userId: string,
  today: string
): Promise<StreakResponse> {
  const completedDays = await redis.zRange(getStreakKey(userId), 0, -1, {
    by: 'rank',
  });
  const todayNumber = getUtcDayNumber(today);
  const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay();
  const sundayNumber = todayNumber - weekday;
  const completedDaysThisWeek = completedDays
    .map(({ member }) => member)
    .filter((day) => {
      const dayNumber = getUtcDayNumber(day);
      return dayNumber >= sundayNumber && dayNumber <= sundayNumber + 6;
    });

  return {
    ...calculateStreak(
      completedDays.map(({ member }) => member),
      today
    ),
    today,
    completedDaysThisWeek,
  };
}

