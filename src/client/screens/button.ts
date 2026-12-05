import { createElement } from './dom';
import { shake } from './juice';

/** A plain text button, e.g. Undo and Restart on the game screen. */
export function createTextButton(
  label: string,
  onClick: () => void
): HTMLButtonElement {
  const button = createElement('button', 'text-button', label);
  button.type = 'button';
  onPress(button, onClick);
  return button;
}

/** Calls onClick when tapped, or shakes the button if it's disabled. */
export function onPress(button: HTMLButtonElement, onClick: () => void): void {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') {
      shake(button);
      return;
    }
    onClick();
  });
}

// Uses aria-disabled rather than `disabled` so a tap on a disabled button
// still arrives and can be answered with a shake.
export function setButtonDisabled(
  button: HTMLButtonElement,
  disabled: boolean
): void {
  button.setAttribute('aria-disabled', String(disabled));
}
