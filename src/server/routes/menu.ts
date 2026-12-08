import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  const puzzleDate = new Date().toISOString().slice(0, 10);
  return c.json<UiResponse>(
    {
      showForm: {
        name: 'createPuzzleForm',
        form: {
          title: 'Create a puzzle post',
          description: 'Choose the puzzle date for this post.',
          acceptLabel: 'Create post',
          fields: [
            {
              name: 'puzzleDate',
              label: 'Puzzle date',
              helpText: 'Use YYYY-MM-DD',
              type: 'string',
              required: true,
            },
          ],
        },
        data: { puzzleDate },
      },
    },
    200
  );
});

menu.post('/example-form', async (c) => {
  return c.json<UiResponse>(
    {
      showForm: {
        name: 'exampleForm',
        form: {
          title: 'Example form',
          fields: [{ name: 'message', label: 'Message', type: 'string' }],
        },
      },
    },
    200
  );
});
