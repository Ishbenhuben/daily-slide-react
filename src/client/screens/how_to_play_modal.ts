import { GAME_COLORS } from '../managers/daily_level_manager';
import { createElement, toCssColor } from './dom';
import { createIconButton } from './icon';

const [YELLOW = 0, RED = 0, BLUE = 0, GREEN = 0] = GAME_COLORS;

const DEMO_SIZE = 4;
const DEMO_STEP = 12; // Tile size + gap, must match .swipe-demo-tile in game.css.
const DEMO_SLIDE_MS = 420;
const DEMO_PAUSE_MS = 700;
const DEMO_BOARD: readonly (readonly number[])[] = [
  [YELLOW, BLUE, RED, GREEN],
  [GREEN, YELLOW, BLUE, RED],
  [RED, GREEN, YELLOW, BLUE],
  [BLUE, RED, GREEN, YELLOW],
];

type DemoMove = { axis: 'row' | 'column'; index: number; shift: 1 | -1 };
type Slot = { column: number; row: number };

// Each move is later undone, so the loop always returns to DEMO_BOARD.
const DEMO_MOVES: readonly DemoMove[] = [
  { axis: 'row', index: 1, shift: 1 },
  { axis: 'column', index: 2, shift: 1 },
  { axis: 'column', index: 2, shift: -1 },
  { axis: 'row', index: 1, shift: -1 },
];

const DOWN_ARROW_SVG =
  '<svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden="true">' +
  '<path d="M5 1.5V12.5M5 12.5L1.5 9M5 12.5L8.5 9" stroke="#8a867d" ' +
  'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CLOSE_MS = 220; // Must match the closing animations in game.css.

type HowToPlayModalOptions = {
  /** Called as soon as the closing fade starts. */
  onClosing?: () => void;
  /** Called once the fade has finished and the dialog is removed. */
  onClose?: () => void;
};

export function createHowToPlayModal({
  onClosing = () => {},
  onClose = () => {},
}: HowToPlayModalOptions = {}): HTMLElement {
  const overlay = createElement('div', 'how-to-play');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'how-to-play-title');

  let closed = false;
  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    overlay.classList.add('is-closing');
    onClosing();
    window.setTimeout(() => {
      overlay.remove();
      onClose();
    }, CLOSE_MS);
  };

  const header = createElement('header', 'how-to-play-header');
  const title = createElement('h2', 'how-to-play-title', 'How to play');
  title.id = 'how-to-play-title';
  const closeButton = createIconButton('close', 'Close how to play', close);
  header.append(title, closeButton);

  const rules = createElement('ul', 'how-to-play-rules');
  rules.append(
    createRule(createSwipeDemo(), 'Swipe rows & columns', [
      'Drag a row left or right, or a column up or down.',
      'A tile pushed off one edge wraps to the other.',
    ]),
    createRule(createTargetsIcon(), 'Match 3 targets', [
      'Make the three patterns highlighted below the grid, in any order.',
    ])
  );

  const startButton = createElement(
    'button',
    'how-to-play-start',
    'Let’s play'
  );
  startButton.type = 'button';
  startButton.addEventListener('click', close);

  const card = createElement('div', 'how-to-play-card');
  card.append(header, rules, startButton);
  overlay.append(card);

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      close();
    }
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      close();
    }
  });
  requestAnimationFrame(() => startButton.focus({ preventScroll: true }));

  return overlay;
}

function createRule(
  icon: HTMLElement,
  title: string,
  lines: readonly string[]
): HTMLElement {
  const item = createElement('li', 'how-to-play-rule');
  const copy = createElement('div', 'how-to-play-rule-copy');
  copy.append(createElement('p', 'how-to-play-rule-title', title));
  for (const line of lines) {
    copy.append(createElement('p', 'how-to-play-rule-text', line));
  }
  item.append(icon, copy);
  return item;
}

function createTargetsIcon(): HTMLElement {
  const icon = createElement('div', 'how-to-play-icon is-targets');
  icon.setAttribute('aria-hidden', 'true');
  const cards = createElement('div', 'how-to-play-mini-targets');
  for (const row of DEMO_BOARD.slice(0, 3)) {
    const mini = createElement('span', 'how-to-play-mini-target');
    for (const color of row) {
      const tile = createElement('span');
      tile.style.backgroundColor = toCssColor(color);
      mini.append(tile);
    }
    cards.append(mini);
  }
  const arrow = createElement('span');
  arrow.innerHTML = DOWN_ARROW_SVG;
  icon.append(cards, arrow);
  return icon;
}

/** A mini board that loops through DEMO_MOVES until the dialog closes. */
function createSwipeDemo(): HTMLElement {
  const icon = createElement('div', 'how-to-play-icon is-swipe');
  icon.setAttribute('aria-hidden', 'true');
  // The lane outline sits outside the clipping board so it isn't cut off.
  const frame = createElement('div', 'swipe-demo-frame');
  const board = createElement('div', 'swipe-demo');
  board.style.setProperty('--slide-ms', `${DEMO_SLIDE_MS}ms`);
  const lane = createElement('span', 'swipe-demo-lane');
  frame.append(board, lane);
  icon.append(frame);

  const colors = DEMO_BOARD.map((row) => [...row]);
  const tiles = colors.map((row) =>
    row.map(() => {
      const tile = createElement('span', 'swipe-demo-tile');
      board.append(tile);
      return tile;
    })
  );

  const place = (tile: HTMLElement, { column, row }: Slot): void => {
    tile.style.transform = `translate(${column * DEMO_STEP}px, ${row * DEMO_STEP}px)`;
  };
  const colorAt = ({ column, row }: Slot): number | undefined =>
    colors[row]?.[column];
  const redraw = (): void => {
    tiles.forEach((row, rowIndex) =>
      row.forEach((tile, columnIndex) => {
        const slot = { column: columnIndex, row: rowIndex };
        tile.classList.remove('is-sliding');
        tile.style.backgroundColor = toCssColor(colorAt(slot) ?? 0);
        place(tile, slot);
      })
    );
  };
  redraw();

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return icon;
  }

  let moveIndex = 0;
  const playMove = (): void => {
    const move = DEMO_MOVES[moveIndex % DEMO_MOVES.length];
    if (!move || (moveIndex > 0 && !icon.isConnected)) {
      return;
    }
    moveIndex += 1;

    // Position along the moving line -> board slot (may be off the board).
    const slot = (position: number): Slot =>
      move.axis === 'row'
        ? { column: position, row: move.index }
        : { column: move.index, row: position };
    const positions = [...Array(DEMO_SIZE).keys()];
    const last = DEMO_SIZE - 1;

    // The tile leaving one edge re-enters from the other as a ghost copy.
    const ghost = createElement('span', 'swipe-demo-tile');
    ghost.style.backgroundColor = toCssColor(
      colorAt(slot(move.shift === 1 ? last : 0)) ?? 0
    );
    place(ghost, slot(move.shift === 1 ? -1 : DEMO_SIZE));
    board.append(ghost);

    lane.classList.toggle('is-column', move.axis === 'column');
    lane.style.setProperty('--lane', String(move.index));
    lane.classList.add('is-visible');

    // Wait a frame so the start positions render before the transition.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        for (const position of positions) {
          const { column, row } = slot(position);
          const tile = tiles[row]?.[column];
          if (tile) {
            tile.classList.add('is-sliding');
            place(tile, slot(position + move.shift));
          }
        }
        ghost.classList.add('is-sliding');
        place(ghost, slot(move.shift === 1 ? 0 : last));
      })
    );

    window.setTimeout(() => {
      const before = positions.map((position) => colorAt(slot(position)));
      for (const position of positions) {
        const { column, row } = slot(position);
        const color = before[(position - move.shift + DEMO_SIZE) % DEMO_SIZE];
        const target = colors[row];
        if (target && color !== undefined) {
          target[column] = color;
        }
      }
      ghost.remove();
      lane.classList.remove('is-visible');
      redraw();
      window.setTimeout(playMove, DEMO_PAUSE_MS);
    }, DEMO_SLIDE_MS + 40);
  };
  window.setTimeout(playMove, DEMO_PAUSE_MS);

  return icon;
}
