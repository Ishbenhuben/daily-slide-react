import type { BoardData } from '../models/board_data';
import type { Level } from '../managers/game_manager';
import type {
  LeaderboardMode,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';
import { createBackButton } from './back_button';
import { createElement, toCssColor } from './dom';
import { createIconButton } from './icon';
import { createLeaderboardComponent } from './leaderboard_component';

// Must match the `.board-grid` gap in game.css.
const TILE_GAP = 4;
const SLIDE_ANIMATION_MS = 180;

type TargetBoardsRow = {
  container: HTMLElement;
  markSatisfiedGoal: (goalIndex: number) => void;
  resetSatisfiedGoal: (goalIndex: number) => void;
  resetSatisfiedGoals: () => void;
};

type BoardControls = {
  container: HTMLElement;
  undo: () => boolean;
  restart: () => void;
};

type Axis = 'row' | 'column';

type PlacedTile = { tile: HTMLDivElement; column: number; row: number };

export function createGameScreen(
  level: Level,
  mode: LeaderboardMode,
  onBackToMenu: () => void,
  onGameComplete: (moves: number) => Promise<SubmitLeaderboardScoreResponse>
): HTMLElement {
  const screen = createElement('div', 'screen game-screen');

  let swipeCount = 0;
  const formatSwipeCount = (): string =>
    `Swipes: ${swipeCount} · Par: ${level.par}`;
  const swipeCountLabel = createElement(
    'p',
    'swipe-count',
    formatSwipeCount()
  );
  screen.append(swipeCountLabel, createBackButton(onBackToMenu));

  // Icon buttons in the back button's row, right-aligned with the same margin.
  const undoButton = createIconButton('undo', 'Undo', () => {
    board.undo();
  });
  const restartButton = createIconButton('restart', 'Restart', () => {
    board.restart();
    resetGameProgress();
  });
  const controls = createElement('div', 'game-controls');
  controls.append(undoButton, restartButton);
  screen.append(controls);

  const setControlsEnabled = (canUndo: boolean, busy = false): void => {
    undoButton.disabled = !canUndo || busy;
    restartButton.disabled = busy;
  };
  setControlsEnabled(false);

  const targetBoardsRow = createTargetBoardsRow(level.targetBoards);
  const leaderboardPanel = createLeaderboardPanel(mode);
  const satisfiedGoalIndices = new Set<number>();
  let leaderboardSubmitted = false;
  let leaderboardRequestId = 0;
  const checkGoalProgress = (
    goalIndex: number | undefined,
    undo = false
  ): { isComplete: boolean; newlySatisfied: boolean } => {
    if (undo && goalIndex !== undefined) {
      satisfiedGoalIndices.delete(goalIndex);
      targetBoardsRow.resetSatisfiedGoal(goalIndex);
      if (leaderboardSubmitted) {
        leaderboardSubmitted = false;
        leaderboardRequestId += 1;
        leaderboardPanel.container.hidden = true;
        leaderboardPanel.summary.textContent = '';
        leaderboardPanel.leaderboard.setMessage('Submitting score...');
      }

      return {
        isComplete: satisfiedGoalIndices.size === level.targetBoards.length,
        newlySatisfied: false,
      };
    }

    const newlySatisfied =
      goalIndex !== undefined && !satisfiedGoalIndices.has(goalIndex);
    if (goalIndex !== undefined && newlySatisfied) {
      satisfiedGoalIndices.add(goalIndex);
      targetBoardsRow.markSatisfiedGoal(goalIndex);
    }

    const isComplete = satisfiedGoalIndices.size === level.targetBoards.length;
    if (isComplete && !leaderboardSubmitted) {
      leaderboardSubmitted = true;
      leaderboardPanel.container.hidden = false;
      leaderboardPanel.summary.textContent = '';
      leaderboardPanel.leaderboard.setMessage('Submitting score...');
      const requestId = ++leaderboardRequestId;
      void onGameComplete(swipeCount)
        .then((response) => {
          if (
            !leaderboardPanel.container.isConnected ||
            requestId !== leaderboardRequestId
          ) {
            return;
          }

          level.par = response.par;
          swipeCountLabel.textContent = formatSwipeCount();
          leaderboardPanel.summary.textContent = response.isPersonalBest
            ? `New personal best: ${response.bestScore} moves`
            : `Best score: ${response.bestScore} moves`;
          leaderboardPanel.leaderboard.setEntries(response.entries);
        })
        .catch((error: unknown) => {
          console.error('Failed to submit leaderboard score:', error);
          if (
            leaderboardPanel.container.isConnected &&
            requestId === leaderboardRequestId
          ) {
            leaderboardPanel.leaderboard.setMessage(
              'Unable to save or load the leaderboard. Please try again later.'
            );
          }
        });
    }

    return { isComplete, newlySatisfied };
  };
  const board = createBoard(
    level.initialBoardData.copy(),
    level.targetBoards,
    checkGoalProgress,
    setControlsEnabled,
    (delta) => {
      swipeCount += delta;
      swipeCountLabel.textContent = formatSwipeCount();
    }
  );
  const resetGameProgress = (): void => {
    swipeCount = 0;
    swipeCountLabel.textContent = formatSwipeCount();
    satisfiedGoalIndices.clear();
    targetBoardsRow.resetSatisfiedGoals();
    leaderboardSubmitted = false;
    leaderboardRequestId += 1;
    leaderboardPanel.container.hidden = true;
    leaderboardPanel.summary.textContent = '';
    leaderboardPanel.leaderboard.setMessage('Submitting score...');
  };
  screen.append(
    board.container,
    targetBoardsRow.container,
    leaderboardPanel.container
  );

  return screen;
}

function createLeaderboardPanel(mode: LeaderboardMode): {
  container: HTMLElement;
  leaderboard: ReturnType<typeof createLeaderboardComponent>;
  summary: HTMLElement;
} {
  const container = createElement('div', 'result-panel');
  container.hidden = true;
  const summary = createElement('p', 'result-panel-summary');
  const leaderboard = createLeaderboardComponent({
    fontSize: 14,
    rowHeight: 24,
    messageFontSize: 14,
  });
  container.append(
    createElement(
      'h2',
      'result-panel-title',
      `${mode === 'standard' ? 'Standard' : 'Challenge'} Leaderboard`
    ),
    summary,
    leaderboard.container
  );
  return { container, leaderboard, summary };
}

function createBoard(
  boardData: BoardData,
  targetBoards: readonly BoardData[],
  checkGoalProgress: (
    goalIndex: number | undefined,
    undo?: boolean
  ) => { isComplete: boolean; newlySatisfied: boolean },
  onControlsChanged: (canUndo: boolean, busy?: boolean) => void,
  onMoveCountChanged: (delta: number) => void
): BoardControls {
  const columns = boardData.width;
  const rows = boardData.height;
  const initialBoardData = boardData.copy();
  const board = createElement('div', 'play-area');
  const grid = createElement('div', 'board-grid');
  grid.style.setProperty('--columns', String(columns));
  grid.style.setProperty('--rows', String(rows));
  board.append(grid);

  // Tiles sit in grid slots (--col/--row) plus a pixel offset while sliding.
  const placeTile = (
    tile: HTMLElement,
    column: number,
    row: number,
    offsetX = 0,
    offsetY = 0
  ): void => {
    tile.style.setProperty('--col', String(column));
    tile.style.setProperty('--row', String(row));
    tile.style.setProperty('--dx', `${offsetX}px`);
    tile.style.setProperty('--dy', `${offsetY}px`);
  };
  const drawTile = (tile: HTMLElement, color: number): void => {
    tile.style.backgroundColor = toCssColor(color);
  };
  const createTile = (color: number): HTMLDivElement => {
    const tile = createElement('div', 'board-tile');
    drawTile(tile, color);
    return tile;
  };
  const setInputEnabled = (enabled: boolean): void => {
    grid.style.pointerEvents = enabled ? '' : 'none';
  };
  // Distance between neighbouring tile slots, measured from the laid-out grid.
  const getCellStride = (): number =>
    (grid.getBoundingClientRect().width + TILE_GAP) / columns;

  let allGoalsSatisfied = false;
  let animationCancel: (() => void) | undefined;
  let dragStart:
    | {
        column: number;
        row: number;
        x: number;
        y: number;
        axis: Axis | undefined;
        cellStride: number;
      }
    | undefined;
  const tiles: HTMLDivElement[] = [];
  let wrapTiles: PlacedTile[] = [];
  const undoHistory: {
    axis: Axis;
    index: number;
    shift: number;
    newlySatisfiedGoalIndex: number | undefined;
  }[] = [];

  const getTile = (column: number, row: number): HTMLDivElement => {
    const tile = tiles[row * columns + column];
    if (!tile) {
      throw new Error('Board tile is missing');
    }
    return tile;
  };

  const redrawBoard = (): void => {
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        drawTile(getTile(column, row), boardData.getColorAt(column, row));
      }
    }
  };

  const resetTilePositions = (): void => {
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        placeTile(getTile(column, row), column, row);
      }
    }
  };

  const removeWrapTiles = (): void => {
    for (const { tile } of wrapTiles) {
      tile.remove();
    }
    wrapTiles = [];
  };

  const getLineTiles = (
    axis: Axis,
    drag: { column: number; row: number }
  ): PlacedTile[] => {
    const lineTiles: PlacedTile[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const isMovingTile =
          axis === 'row' ? row === drag.row : column === drag.column;
        if (isMovingTile) {
          lineTiles.push({ tile: getTile(column, row), column, row });
        }
      }
    }
    return lineTiles;
  };

  // Offsets the dragged line, and its wrap-around copies one period away.
  const offsetLine = (
    axis: Axis,
    lineTiles: readonly PlacedTile[],
    offset: number,
    wrapOffset: number
  ): void => {
    const place = ({ tile, column, row }: PlacedTile, amount: number) =>
      placeTile(
        tile,
        column,
        row,
        axis === 'row' ? amount : 0,
        axis === 'column' ? amount : 0
      );
    for (const lineTile of lineTiles) {
      place(lineTile, offset);
    }
    for (const wrapTile of wrapTiles) {
      place(wrapTile, offset + wrapOffset);
    }
  };

  const updateDrag = (event: PointerEvent): void => {
    const drag = dragStart;
    if (!drag || allGoalsSatisfied) {
      return;
    }

    const deltaX = event.clientX - drag.x;
    const deltaY = event.clientY - drag.y;
    const tileSize = drag.cellStride - TILE_GAP;
    const threshold = Math.max(6, tileSize * 0.25);

    if (!drag.axis) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < threshold) {
        return;
      }

      drag.axis = Math.abs(deltaX) >= Math.abs(deltaY) ? 'row' : 'column';
      redrawBoard();

      const end = drag.axis === 'row' ? columns : rows;
      for (let index = 0; index < end; index += 1) {
        const column = drag.axis === 'row' ? index : drag.column;
        const row = drag.axis === 'row' ? drag.row : index;
        const tile = createTile(boardData.getColorAt(column, row));
        wrapTiles.push({ tile, column, row });
        grid.append(tile);
      }
    }

    const distance = drag.axis === 'row' ? deltaX : deltaY;
    const period = (drag.axis === 'row' ? columns : rows) * drag.cellStride;
    const offset = distance % period;
    const wrapOffset = distance > 0 ? -period : period;
    offsetLine(drag.axis, getLineTiles(drag.axis, drag), offset, wrapOffset);
  };

  const finishDrag = (event: PointerEvent): void => {
    const drag = dragStart;
    if (!drag) {
      return;
    }

    updateDrag(event);
    dragStart = undefined;

    if (drag.axis) {
      const axis = drag.axis;
      const cellStride = drag.cellStride;
      const distance =
        axis === 'row' ? event.clientX - drag.x : event.clientY - drag.y;
      const shift =
        Math.sign(distance) * Math.round(Math.abs(distance) / cellStride);

      const lineLength = axis === 'row' ? columns : rows;
      const period = lineLength * cellStride;
      const offset = distance % period;
      const wrapOffset = distance > 0 ? -period : period;
      const targetOffset =
        shift * cellStride +
        Math.round((offset - shift * cellStride) / period) * period;

      if (shift !== 0) {
        onMoveCountChanged(1);
        if (axis === 'row') {
          boardData.shiftRow(drag.row, shift);
        } else {
          boardData.shiftColumn(drag.column, shift);
        }
      }

      const lineTiles = getLineTiles(axis, drag);
      const normalizedShift = ((shift % lineLength) + lineLength) % lineLength;
      setInputEnabled(false);
      onControlsChanged(undoHistory.length > 0, true);

      const startTime = performance.now();
      let frame = 0;
      const animateTiles = (now: number): void => {
        if (!grid.isConnected) {
          return;
        }

        const progress = Math.min(
          1,
          Math.max(0, now - startTime) / SLIDE_ANIMATION_MS
        );
        const easedProgress = 1 - (1 - progress) ** 3;
        offsetLine(
          axis,
          lineTiles,
          offset + (targetOffset - offset) * easedProgress,
          wrapOffset
        );

        if (progress < 1) {
          frame = requestAnimationFrame(animateTiles);
          return;
        }

        animationCancel = undefined;
        removeWrapTiles();

        for (const { tile, column, row } of lineTiles) {
          const destinationColumn =
            axis === 'row' ? (column + normalizedShift) % columns : column;
          const destinationRow =
            axis === 'column' ? (row + normalizedShift) % rows : row;
          tiles[destinationRow * columns + destinationColumn] = tile;
          placeTile(tile, destinationColumn, destinationRow);
        }

        redrawBoard();

        const matchedGoalIndex = targetBoards.findIndex((targetBoard) =>
          boardData.hasSameCoordinateColors(targetBoard)
        );
        const progressState = checkGoalProgress(
          matchedGoalIndex === -1 ? undefined : matchedGoalIndex
        );
        allGoalsSatisfied = progressState.isComplete;
        if (shift !== 0) {
          undoHistory.push({
            axis,
            index: axis === 'row' ? drag.row : drag.column,
            shift,
            newlySatisfiedGoalIndex: progressState.newlySatisfied
              ? matchedGoalIndex
              : undefined,
          });
        }
        setInputEnabled(!allGoalsSatisfied);
        onControlsChanged(undoHistory.length > 0);
      };

      frame = requestAnimationFrame(animateTiles);
      animationCancel = () => {
        cancelAnimationFrame(frame);
        animationCancel = undefined;
        removeWrapTiles();
        resetTilePositions();
        redrawBoard();
      };
      return;
    }

    if (event.type !== 'pointerup') {
      return;
    }

    getTile(drag.column, drag.row);
    console.log(
      `Clicked tile at column ${drag.column + 1}, row ${drag.row + 1}`
    );
    redrawBoard();
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const tile = createTile(boardData.getColorAt(column, row));
      placeTile(tile, column, row);
      tile.addEventListener('pointerdown', (event) => {
        const tileIndex = tiles.indexOf(tile);
        if (tileIndex === -1) {
          throw new Error('Board tile is missing');
        }

        dragStart = {
          column: tileIndex % columns,
          row: Math.floor(tileIndex / columns),
          x: event.clientX,
          y: event.clientY,
          axis: undefined,
          cellStride: getCellStride(),
        };
        // Keep receiving move/up events even when the pointer leaves the grid.
        grid.setPointerCapture(event.pointerId);
      });
      tiles.push(tile);
      grid.append(tile);
    }
  }

  grid.addEventListener('pointermove', updateDrag);
  grid.addEventListener('pointerup', finishDrag);
  grid.addEventListener('pointercancel', finishDrag);

  const undo = (): boolean => {
    if (animationCancel) {
      return false;
    }
    const previousMove = undoHistory.pop();
    if (!previousMove) {
      return false;
    }

    if (previousMove.axis === 'row') {
      boardData.shiftRow(previousMove.index, -previousMove.shift);
    } else {
      boardData.shiftColumn(previousMove.index, -previousMove.shift);
    }

    if (previousMove.newlySatisfiedGoalIndex !== undefined) {
      checkGoalProgress(previousMove.newlySatisfiedGoalIndex, true);
    }
    onMoveCountChanged(-1);
    const isComplete = checkGoalProgress(undefined).isComplete;
    allGoalsSatisfied = isComplete;
    redrawBoard();
    setInputEnabled(!allGoalsSatisfied);
    onControlsChanged(undoHistory.length > 0);
    return true;
  };

  const restart = (): void => {
    animationCancel?.();
    boardData = initialBoardData.copy();
    undoHistory.length = 0;
    allGoalsSatisfied = false;
    dragStart = undefined;
    resetTilePositions();
    redrawBoard();
    setInputEnabled(true);
    onControlsChanged(false);
  };

  return { container: board, undo, restart };
}

function createTargetBoardsRow(
  targetBoards: readonly BoardData[]
): TargetBoardsRow {
  const container = createElement('div', 'target-row');
  container.append(
    createElement('p', 'target-instruction', 'match targets in any order')
  );

  const slots = createElement('div', 'target-slots');
  const cards: HTMLElement[] = [];
  targetBoards.forEach((targetBoard, index) => {
    const card = createElement('div', 'target-card');
    const grid = createElement('div', 'target-grid');
    const tileGap = 2;
    const maxGridSize = 70;
    const tileSize = Math.min(
      16,
      (maxGridSize - tileGap * (targetBoard.width - 1)) / targetBoard.width,
      (maxGridSize - tileGap * (targetBoard.height - 1)) / targetBoard.height
    );
    grid.style.setProperty('--columns', String(targetBoard.width));
    grid.style.setProperty('--mini-tile', `${tileSize}px`);

    for (let row = 0; row < targetBoard.height; row += 1) {
      for (let column = 0; column < targetBoard.width; column += 1) {
        const tile = createElement('span', 'target-tile');
        tile.style.backgroundColor = toCssColor(
          targetBoard.getColorAt(column, row)
        );
        grid.append(tile);
      }
    }

    card.append(
      createElement('p', 'target-label', `Target ${index + 1}`),
      grid
    );
    cards.push(card);
    slots.append(card);
  });
  container.append(slots);

  const setSatisfied = (goalIndex: number, satisfied: boolean): void => {
    const card = cards[goalIndex];
    if (!card) {
      throw new RangeError('Goal label index is out of bounds');
    }
    card.classList.toggle('is-satisfied', satisfied);
  };

  return {
    container,
    markSatisfiedGoal: (goalIndex) => setSatisfied(goalIndex, true),
    resetSatisfiedGoal: (goalIndex) => setSatisfied(goalIndex, false),
    resetSatisfiedGoals: () => {
      for (const card of cards) {
        card.classList.remove('is-satisfied');
      }
    },
  };
}
