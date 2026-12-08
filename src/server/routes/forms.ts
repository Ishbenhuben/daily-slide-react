import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createPost } from '../core/post';
import { getPostPuzzleDate } from '../../shared/post_puzzle_date';

type ExampleFormValues = {
  message?: string;
};

type CreatePuzzleFormValues = {
  puzzleDate?: string;
};

export const forms = new Hono();

forms.post('/create-puzzle', async (c) => {
  const { puzzleDate } = await c.req.json<CreatePuzzleFormValues>();
  const validPuzzleDate =
    typeof puzzleDate === 'string'
      ? getPostPuzzleDate(puzzleDate.trim())
      : undefined;

  if (!validPuzzleDate) {
    return c.json<UiResponse>(
      {
        showToast: 'Enter a valid puzzle date in YYYY-MM-DD format',
      },
      200
    );
  }

  try {
    const post = await createPost(validPuzzleDate);
    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});

forms.post('/example-submit', async (c) => {
  const { message } = await c.req.json<ExampleFormValues>();
  const trimmedMessage = typeof message === 'string' ? message.trim() : '';

  return c.json<UiResponse>(
    {
      showToast: trimmedMessage
        ? `Form says: ${trimmedMessage}`
        : 'Form submitted with no message',
    },
    200
  );
});
