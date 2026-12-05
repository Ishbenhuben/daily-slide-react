import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  DecrementResponse,
  IncrementResponse,
  InitResponse,
  LeaderboardMode,
  LeaderboardResponse,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';
import {
  getLeaderboardKey,
  getUsernamesKey,
  readLeaderboard,
} from '../../shared/leaderboard';
import { getPostPuzzleDate } from '../../shared/post_puzzle_date';

type ErrorResponse = {
  status: 'error';
  message: string;
};

const LEADERBOARD_TTL_SECONDS = 90 * 24 * 60 * 60;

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
    const leaderboard = await readLeaderboard(
      redis,
      day,
      mode,
      context.userId
    );
    return c.json<LeaderboardResponse>(leaderboard);
  } catch (error) {
    console.error(`Leaderboard read failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to load the leaderboard' },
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

  const day =
    getPostPuzzleDate(context.postData?.puzzleDate) ?? getCurrentUtcDay();
  const key = getLeaderboardKey(day, mode);
  const usernamesKey = getUsernamesKey(key);

  try {
    const [username, previousBest] = await Promise.all([
      reddit.getCurrentUsername(),
      redis.zScore(key, userId),
    ]);
    const isPersonalBest =
      previousBest === undefined || moves < previousBest;
    const bestScore = isPersonalBest ? moves : previousBest;

    if (isPersonalBest) {
      await redis.zAdd(key, { member: userId, score: moves });
    }

    await redis.hSet(usernamesKey, { [userId]: username ?? 'Redditor' });
    await Promise.all([
      redis.expire(key, LEADERBOARD_TTL_SECONDS),
      redis.expire(usernamesKey, LEADERBOARD_TTL_SECONDS),
    ]);

    const leaderboard = await readLeaderboard(redis, day, mode, userId);
    return c.json<SubmitLeaderboardScoreResponse>({
      ...leaderboard,
      bestScore,
      isPersonalBest,
    });
  } catch (error) {
    console.error(`Leaderboard submission failed for ${day}/${mode}:`, error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Unable to save the leaderboard score' },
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
