import { context } from '@devvit/web/client';

import { getPostPuzzleDate } from '../shared/post_puzzle_date';
import { ScreenManager } from './managers/screen_manager';
import { enableButtonSounds } from './audio/button_sounds';
import { preloadSounds } from './audio/samples';

const host = document.querySelector<HTMLElement>('#app');

if (!host) {
  throw new Error('Game host element #app was not found');
}

preloadSounds();
enableButtonSounds();

try {
  new ScreenManager(
    host,
    getPostPuzzleDate(context.postData?.puzzleDate)
  ).start();
} catch (error) {
  console.error('Failed to initialize the game:', error);
  const message =
    error instanceof Error ? error.message : 'Unknown initialization error';
  host.textContent = `Unable to start the game: ${message}`;
}
