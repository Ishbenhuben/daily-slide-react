import { context, requestExpandedMode } from '@devvit/web/client';
import {
  formatPuzzleDate,
  getPostPuzzleDate,
} from '../shared/post_puzzle_date';
import { describeChallenge, getChallenge } from './challenge';

const startButton = document.querySelector<HTMLButtonElement>('#start-button');
const puzzleDate = document.querySelector<HTMLElement>('#puzzle-date');
const splash = document.querySelector<HTMLElement>('.splash');
const backgroundBoard =
  document.querySelector<HTMLDivElement>('#background-board');

if (!startButton || !puzzleDate || !splash || !backgroundBoard) {
  throw new Error('Splash screen elements are missing');
}

startButton.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});

const postDate =
  getPostPuzzleDate(context.postData?.puzzleDate) ??
  new Date().toISOString().slice(0, 10);
puzzleDate.textContent = formatPuzzleDate(postDate);

// Opened from someone's shared result: show their score to beat.
const challenge = getChallenge(postDate);
const tagline = document.querySelector<HTMLElement>('.tagline');
if (challenge && tagline) {
  splash.classList.add('is-challenge');
  tagline.textContent = describeChallenge(challenge);
  tagline.classList.add('is-challenge');
}

const boardSize = 6;
const tileColors = ['#ffcd38', '#ff4d61', '#3c79ff', '#2ecf7d'];
type SplashTile = {
  element: HTMLSpanElement;
  row: number;
  column: number;
};
const tiles: SplashTile[] = [];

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

const getStride = (): number => {
  const gap = 8;
  const tileSize =
    (backgroundBoard.clientHeight - gap * (boardSize - 1)) / boardSize;
  return tileSize + gap;
};

const positionTile = (
  tile: SplashTile,
  axis?: 'row' | 'column',
  offset = 0
): void => {
  const stride = getStride();
  const offsetX = axis === 'row' ? offset : 0;
  const offsetY = axis === 'column' ? offset : 0;
  tile.element.style.transform =
    `translate3d(${tile.column * stride + offsetX}px, ` +
    `${tile.row * stride + offsetY}px, 0)`;
};

const positionTiles = (): void => {
  for (const tile of tiles) {
    positionTile(tile);
  }
};

positionTiles();
window.addEventListener('resize', positionTiles);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (!reducedMotion.matches) {
  const moveDurationMs = 620;
  const moveBoard = (): void => {
    const axis = Math.random() < 0.5 ? 'row' : 'column';
    const line = Math.floor(Math.random() * (boardSize-2) + 1);
    const direction = Math.random() < 0.5 ? -1 : 1;
    const lineTiles = tiles.filter((tile) =>
      axis === 'row' ? tile.row === line : tile.column === line
    );
    const wrapTiles: SplashTile[] = [];
    const period = boardSize * getStride();
    const wrapOffset = direction > 0 ? -period : period;
    const offsetLine = (offset: number): void => {
      for (const tile of lineTiles) {
        positionTile(tile, axis, offset);
      }
      for (const tile of wrapTiles) {
        positionTile(tile, axis, offset + wrapOffset);
      }
    };

    for (const tile of lineTiles) {
      const clone = document.createElement('span');
      clone.className = 'background-board-tile';
      clone.style.setProperty(
        '--tile-color',
        tile.element.style.getPropertyValue('--tile-color')
      );
      backgroundBoard.appendChild(clone);
      wrapTiles.push({ element: clone, row: tile.row, column: tile.column });
    }

    offsetLine(0);
    const stride = getStride();
    const fromOffset = 0;
    const toOffset = direction * stride;
    const startTime = performance.now();
    const finish = (): void => {
      for (const tile of lineTiles) {
        if (axis === 'row') {
          tile.column = (tile.column + direction + boardSize) % boardSize;
        } else {
          tile.row = (tile.row + direction + boardSize) % boardSize;
        }
      }
      for (const tile of wrapTiles) {
        tile.element.remove();
      }
      positionTiles();
      window.setTimeout(moveBoard, 30 + Math.random() * 650);
    };
    const step = (now: number): void => {
      if (!backgroundBoard.isConnected) {
        return;
      }

      const progress = Math.min(
        1,
        Math.max(0, now - startTime) / moveDurationMs
      );
      const easedProgress = 1 - (1 - progress) ** 3;
      offsetLine(fromOffset + (toOffset - fromOffset) * easedProgress);

      if (progress < 1) {
        requestAnimationFrame(step);
        return;
      }

      finish();
    };

    requestAnimationFrame(step);
  };

  window.setTimeout(moveBoard, 700);
}
