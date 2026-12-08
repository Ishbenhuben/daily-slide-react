import { onPress } from './button';
import { createElement } from './dom';

// Official SVG icons (src/client/assets/icons). `?no-inline` keeps them as
// separate files.
export const ICONS = {
  chevron: new URL('../assets/icons/chevron.svg?no-inline', import.meta.url)
    .href,
  close: new URL('../assets/icons/close.svg?no-inline', import.meta.url).href,
  leaderboard: new URL(
    '../assets/icons/leaderboard.svg?no-inline',
    import.meta.url
  ).href,
  restart: new URL('../assets/icons/restart.svg?no-inline', import.meta.url)
    .href,
  refresh: new URL('../assets/icons/refresh.svg?no-inline', import.meta.url)
    .href,
  settings: new URL('../assets/icons/settings.svg?no-inline', import.meta.url)
    .href,
  share: new URL('../assets/icons/share.svg?no-inline', import.meta.url).href,
  streakFlame: new URL(
    '../assets/icons/streak_flame.svg?no-inline',
    import.meta.url
  ).href,
  undo: new URL('../assets/icons/undo.svg?no-inline', import.meta.url).href,
};

export type IconName = keyof typeof ICONS;

/** A white rounded-square button with an SVG icon, as on the main menu. */
export function createIconButton(
  icon: IconName,
  label: string,
  onClick: () => void
): HTMLButtonElement {
  const button = createElement('button', 'icon-button');
  button.type = 'button';
  button.setAttribute('aria-label', label);

  const image = createElement('img');
  image.src = ICONS[icon];
  image.alt = '';
  image.width = 24;
  image.height = 24;
  image.draggable = false;
  button.append(image);

  onPress(button, onClick);
  return button;
}
