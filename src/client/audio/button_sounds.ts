import { playButton } from './samples';

// Plays the button sound on press for every enabled button on the page.
export const enableButtonSounds = (): void => {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) {
        return;
      }
      const button = event.target.closest('button');
      if (button && button.getAttribute('aria-disabled') !== 'true') {
        playButton();
      }
    },
    true
  );
};
