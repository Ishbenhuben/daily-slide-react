import { context, redis, reddit } from '@devvit/web/server';
import {
  formatPuzzleDate,
  getPuzzleNumber,
} from '../../shared/post_puzzle_date';

const DAILY_POST_LOCK_MILLISECONDS = 5 * 60 * 1000;
const DAILY_POST_KEY_MILLISECONDS = 400 * 24 * 60 * 60 * 1000;

export const createPost = async (puzzleDate = getCurrentUtcDay()) => {
  const { subredditName } = context;
  if (!subredditName) {
    throw new Error('Subreddit name is required to create a daily post');
  }

  const puzzleNumber = getPuzzleNumber(puzzleDate);
  const puzzleTitle =
    puzzleNumber >= 1 ? `Twistie#${puzzleNumber} - ` : 'Twistie - ';

  return await reddit.submitCustomPost({
    subredditName,
    title: `${puzzleTitle}${formatPuzzleDate(puzzleDate)}`,
    entry: 'default',
    postData: { puzzleDate },
  });
};

export const createDailyPostIfMissing = async (
  puzzleDate = getCurrentUtcDay()
) => {
  const { subredditName } = context;
  if (!subredditName) {
    throw new Error('Subreddit name is required to create a daily post');
  }

  const key = `daily-post:${subredditName}:${puzzleDate}`;
  const claim = await redis.set(key, 'creating', {
    nx: true,
    expiration: new Date(Date.now() + DAILY_POST_LOCK_MILLISECONDS),
  });
  if (claim !== 'OK') {
    return undefined;
  }

  try {
    const post = await createPost(puzzleDate);
    await redis.set(key, post.id, {
      expiration: new Date(Date.now() + DAILY_POST_KEY_MILLISECONDS),
    });
    return post;
  } catch (error) {
    await redis.del(key);
    throw error;
  }
};

function getCurrentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}
