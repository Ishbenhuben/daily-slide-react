import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  DecrementResponse,
  IncrementResponse,
  InitResponse,
  LeaderboardMode,
  LeaderboardResponse,
  ShareLinkResponse,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';
import { getPostUrl } from '../../shared/challenge';
import {
  createChallengeLink,
  readLeaderboard,
  saveScore,
} from '../../shared/leaderboard';
import { getPostPuzzleDate } from '../../shared/post_puzzle_date';

type ErrorResponse = {
  status: 'error';
  message: string;
};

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
