import { context, requestExpandedMode } from '@devvit/web/client';
import { getPostPuzzleDate } from '../shared/post_puzzle_date';
import { describeChallenge, getChallenge } from './challenge';

const startButton = document.querySelector<HTMLButtonElement>('#start-button');
const puzzleDate = document.querySelector<HTMLElement>('#puzzle-date');
const backgroundBoard =
  document.querySelector<HTMLDivElement>('#background-board');

if (!startButton || !puzzleDate || !backgroundBoard) {
  throw new Error('Splash screen elements are missing');
}

startButton.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});

const postDate =
  getPostPuzzleDate(context.postData?.puzzleDate) ??
  new Date().toISOString().slice(0, 10);
const displayDate = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
}).format(new Date(`${postDate}T00:00:00.000Z`));
puzzleDate.textContent = `DAILY PUZZLE - ${displayDate}`;

// Opened from someone's shared result: show their score to beat.
const challenge = getChallenge(postDate);
const tagline = document.querySelector<HTMLElement>('.tagline');
if (challenge && tagline) {
  tagline.textContent = describeChallenge(challenge);
  tagline.classList.add('is-challenge');
}

const boardSize = 6;
const tileColors = ['#ffcd38', '#ff4d61', '#3c79ff', '#2ecf7d'];
const tiles: {
  element: HTMLSpanElement;
  row: number;
  column: number;
}[] = [];

for (let row = 0; row < boardSize; row += 1) {
  for (let column = 0; column < boardSize; column += 1) {
    const tile = document.createElement('span');
    tile.className = 'background-board-tile';
    const tileColor =
      tileColors[(row * boardSize + column) % tileColors.length];
    if (!tileColor) {
      throw new Error('Splash board tile color is missing');
    }

    tile.style.setProperty('--tile-color', tileColor);
    backgroundBoard.appendChild(tile);
    tiles.push({ element: tile, row, column });
  }
}

const positionTiles = (): void => {
  const gap = 8;
  const tileSize =
    (backgroundBoard.clientWidth - gap * (boardSize - 1)) / boardSize;
  const stride = tileSize + gap;

  for (const tile of tiles) {
    tile.element.style.transform = `translate3d(${tile.column * stride}px, ${tile.row * stride}px, 0)`;
  }
};

positionTiles();
window.addEventListener('resize', positionTiles);
requestAnimationFrame(() => backgroundBoard.classList.add('is-ready'));

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (!reducedMotion.matches) {
  const moveDurationMs = 620;
  const moveBoard = (): void => {
    const moveRow = Math.random() < 0.5;
    const line = Math.floor(Math.random() * boardSize);
    const direction = Math.random() < 0.5 ? -1 : 1;
    const wrappingTiles: HTMLSpanElement[] = [];

    for (const tile of tiles) {
      if (moveRow && tile.row === line) {
        const wraps =
          direction === 1 ? tile.column === boardSize - 1 : tile.column === 0;
        if (wraps) {
          tile.element.classList.add('is-hidden');
          wrappingTiles.push(tile.element);
        }

        tile.column = (tile.column + direction + boardSize) % boardSize;
      } else if (!moveRow && tile.column === line) {
        const wraps =
          direction === 1 ? tile.row === boardSize - 1 : tile.row === 0;
        if (wraps) {
          tile.element.classList.add('is-hidden');
          wrappingTiles.push(tile.element);
        }

        tile.row = (tile.row + direction + boardSize) % boardSize;
      }
    }

    positionTiles();
    window.setTimeout(() => {
      for (const tile of wrappingTiles) {
        tile.classList.remove('is-hidden');
      }
    }, moveDurationMs);
    window.setTimeout(moveBoard, 650 + Math.random() * 650);
  };

  window.setTimeout(moveBoard, 700);
}
