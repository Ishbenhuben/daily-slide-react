import type { BoardData } from '../models/board_data';
import type { Level } from '../managers/game_manager';
import type {
  LeaderboardMode,
  SubmitLeaderboardScoreResponse,
} from '../../shared/api';
import { getPuzzleNumber } from '../../shared/post_puzzle_date';
import { createBackButton } from './back_button';
import { createTextButton, setButtonDisabled } from './button';
import { createElement, toCssColor } from './dom';
import { createHowToPlayModal } from './how_to_play_modal';
import {
  bump,
  lift,
  LIFT_MS,
  reveal,
  popIn,
  prefersReducedMotion,
  pulse,
  ripple,
  swapColor,
} from './juice';
import { createLeaderboardComponent } from './leaderboard_component';

// Must match the `.board-grid` gap in game.css.
const TILE_GAP = 4;
const SLIDE_ANIMATION_MS = 180;
// TODO: replace with computed par once there's a solver.
const PAR_PLACEHOLDER = '–';
const CHECK_ICON_SVG =
  '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">' +
  '<path d="M2.5 6.2L5 8.5L9.5 3.5" stroke="#ffffff" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Circled question mark, drawn to match the back chevron's stroke.
const HELP_ICON_SVG =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="9.5" stroke="#1c1c1c" stroke-width="2.2"/>' +
  '<path d="M9.4 9.4C9.4 7.9 10.6 6.9 12 6.9C13.4 6.9 14.6 7.9 14.6 9.3C14.6 ' +
  '11.3 12 11.5 12 13.6" stroke="#1c1c1c" stroke-width="2.2" ' +
  'stroke-linecap="round" stroke-linejoin="round"/>' +
  '<circle cx="12" cy="17" r="1.3" fill="#1c1c1c"/></svg>';

type TargetBoardsRow = {
  container: HTMLElement;
  markSatisfiedGoal: (goalIndex: number) => void;
  resetSatisfiedGoal: (goalIndex: number) => void;
  resetSatisfiedGoals: () => void;
  /** Card effects for a match, with the board ripple's step per cell. */
  celebrateGoal: (
    goalIndex: number,
    getStep: (column: number, row: number) => number
  ) => void;
  /**
   * All targets matched: the cards lift in turn, left to right.
   * Returns when the wave ends, in milliseconds from now (0 if no motion).
   */
  celebrateAllGoals: () => number;
};

type BoardControls = {
  container: HTMLElement;
  undo: () => boolean;
  restart: () => void;
  /** QA/debug: jumps the board straight to a target, as if matched. */
  debugCompleteTarget: (goalIndex: number) => void;
};

type Axis = 'row' | 'column';

type PlacedTile = { tile: HTMLDivElement; column: number; row: number };

export function createGameScreen(
  level: Level,
  mode: LeaderboardMode,
  day: string,
  onBackToMenu: () => void,
  onGameComplete: (moves: number) => Promise<SubmitLeaderboardScoreResponse>
): HTMLElement {
  const screen = createElement('div', 'screen game-screen');

  // Header: back button, puzzle number and date.
  const header = createElement('header', 'game-header');
  const title = createElement('div', 'game-title');
  const puzzleNumber = getPuzzleNumber(day);
  title.append(
    createElement(
      'h1',
      'game-title-name',
      // Days before puzzle #1 (e.g. local test dates) show no number.
      puzzleNumber >= 1 ? `Puzzle # ${puzzleNumber}` : 'Puzzle'
    ),
    createElement('p', 'game-title-date', formatPuzzleDay(day))
  );
  const helpButton = createElement('button', 'icon-button help-button');
  helpButton.type = 'button';
  helpButton.setAttribute('aria-label', 'How to play');
  helpButton.innerHTML = HELP_ICON_SVG;
  header.append(createBackButton(onBackToMenu), title, helpButton);

  // Stats: moves so far, par, and targets matched.
  const createStat = (label: string, value: HTMLElement): HTMLElement => {
    const card = createElement('div', 'stat-card');
    card.append(createElement('p', 'stat-label', label), value);
    return card;
  };
  let swipeCount = 0;
  const movesValue = createElement('p', 'stat-value');
  const movesNumber = createElement('span', 'stat-number', '0');
  movesValue.append(movesNumber);
  const parValue = createElement('p', 'stat-value stat-value-par');
  parValue.append(createElement('span', 'stat-number', PAR_PLACEHOLDER));
  const targetValue = createElement('p', 'stat-value');
  const targetNumber = createElement('span', 'stat-number', '0');
  targetValue.append(
    targetNumber,
    createElement('span', 'stat-total', `/${level.targetBoards.length}`)
  );
  const stats = createElement('div', 'stat-row');
  stats.append(
    createStat('Moves', movesValue),
    createStat('Par', parValue),
    createStat('Target', targetValue)
  );

  const undoButton = createTextButton('Undo', () => {
    board.undo();
  });
  const restartButton = createTextButton('Restart', () => {
    board.restart();
    resetGameProgress();
  });
  const actions = createElement('div', 'game-actions');
  actions.append(undoButton, restartButton);

  const setControlsEnabled = (canUndo: boolean): void => {
    setButtonDisabled(undoButton, !canUndo);
  };
  setControlsEnabled(false);

  const targetBoardsRow = createTargetBoardsRow(level.targetBoards);
  const leaderboardPanel = createLeaderboardPanel(mode);
  const satisfiedGoalIndices = new Set<number>();
  const showTargetCount = (): void => {
    const count = String(satisfiedGoalIndices.size);
    if (targetNumber.textContent !== count) {
      targetNumber.textContent = count;
      bump(targetNumber);
    }
  };
  let leaderboardSubmitted = false;
  let leaderboardRequestId = 0;
  // The end-game panel appears once the celebration has played out.
  let revealTimer: number | undefined;
  const hideLeaderboardPanel = (): void => {
    window.clearTimeout(revealTimer);
    leaderboardPanel.container.hidden = true;
  };
  const checkGoalProgress = (
    goalIndex: number | undefined,
    undo = false
  ): { isComplete: boolean; newlySatisfied: boolean } => {
    if (undo && goalIndex !== undefined) {
      satisfiedGoalIndices.delete(goalIndex);
      targetBoardsRow.resetSatisfiedGoal(goalIndex);
      showTargetCount();
      if (leaderboardSubmitted) {
        leaderboardSubmitted = false;
        leaderboardRequestId += 1;
        hideLeaderboardPanel();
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
      showTargetCount();
    }

    const isComplete = satisfiedGoalIndices.size === level.targetBoards.length;
    if (isComplete && !leaderboardSubmitted) {
      leaderboardSubmitted = true;
      const celebrationMs = targetBoardsRow.celebrateAllGoals();
      revealTimer = window.setTimeout(() => {
        leaderboardPanel.container.hidden = false;
        reveal(leaderboardPanel.container);
      }, celebrationMs + 120);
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
      movesNumber.textContent = String(swipeCount);
      bump(movesNumber);
    },
    targetBoardsRow.celebrateGoal
  );
  const resetGameProgress = (): void => {
    swipeCount = 0;
    movesNumber.textContent = '0';
    satisfiedGoalIndices.clear();
    targetNumber.textContent = '0';
    targetBoardsRow.resetSatisfiedGoals();
    leaderboardSubmitted = false;
    leaderboardRequestId += 1;
    hideLeaderboardPanel();
    leaderboardPanel.summary.textContent = '';
    leaderboardPanel.leaderboard.setMessage('Submitting score...');
  };
  screen.append(
    header,
    stats,
    board.container,
    targetBoardsRow.container,
    actions,
    leaderboardPanel.container
  );

  if (import.meta.env.DEV || import.meta.env.VITE_DEBUG_KEYS === 'true') {
    addDebugKeys(screen, () => {
      const nextGoalIndex = level.targetBoards.findIndex(
        (_, index) => !satisfiedGoalIndices.has(index)
      );
      if (nextGoalIndex !== -1) {
        board.debugCompleteTarget(nextGoalIndex);
      }
    });
  }

  let isHelpOpen = false;
  const openHelp = (): void => {
    if (isHelpOpen) {
      return;
    }
    isHelpOpen = true;
    screen.classList.add('is-showing-help');
    let stopWatchingOverlap = (): void => {};
    const helpModal = createHowToPlayModal({
      // Fade the target highlight out alongside the backdrop, then drop the
      // lifted z-index once the backdrop is gone.
      onClosing: () => screen.classList.add('is-hiding-help'),
      onClose: () => {
        stopWatchingOverlap();
        screen.classList.remove(
          'is-showing-help',
          'is-hiding-help',
          'help-covers-instruction',
          'help-covers-targets'
        );
        isHelpOpen = false;
      },
    });
    screen.append(helpModal);
    stopWatchingOverlap = watchHelpOverlap(screen, helpModal);
  };
  helpButton.addEventListener('click', openHelp);
  openHelp();

  return screen;
}

/**
 * The target row is lifted above the help backdrop, so on short screens it
 * could draw over the help card. Flag the parts the card overlaps so CSS can
 * hide the instruction text or drop the target highlight instead.
 */
function watchHelpOverlap(screen: HTMLElement, modal: HTMLElement): () => void {
  const card = modal.querySelector('.how-to-play-card');
  const instruction = screen.querySelector('.target-instruction');
  const slots = screen.querySelector('.target-slots');
  if (!card || !instruction || !slots) {
    return () => {};
  }

  const overlaps = (a: Element, b: Element): boolean => {
    const first = a.getBoundingClientRect();
    const second = b.getBoundingClientRect();
    return (
      first.left < second.right &&
      second.left < first.right &&
      first.top < second.bottom &&
      second.top < first.bottom
    );
  };
  const check = (): void => {
    if (!modal.isConnected) {
      return;
    }
    screen.classList.toggle(
      'help-covers-instruction',
      overlaps(card, instruction)
    );
    screen.classList.toggle('help-covers-targets', overlaps(card, slots));
  };

  const resizeObserver = new ResizeObserver(check);
  resizeObserver.observe(screen);
  resizeObserver.observe(card);
  modal.addEventListener('scroll', check);
  // The card rises into place, so measure again once it has settled.
  card.addEventListener('animationend', check);
  requestAnimationFrame(check);

  return () => {
    resizeObserver.disconnect();
    modal.removeEventListener('scroll', check);
    card.removeEventListener('animationend', check);
  };
}

/** A YYYY-MM-DD day as e.g. "Dec 2, 2026". */
function formatPuzzleDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// QA/debug keys, only in dev builds or with VITE_DEBUG_KEYS=true:
// Space completes the next unmatched target.
function addDebugKeys(
  screen: HTMLElement,
  completeNextTarget: () => void
): void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!screen.isConnected) {
      window.removeEventListener('keydown', onKeyDown);
      return;
    }
    if (event.code !== 'Space') {
      return;
    }
    // Stop Space from also pressing a focused button.
    event.preventDefault();
    if (!event.repeat) {
      completeNextTarget();
    }
  };
  window.addEventListener('keydown', onKeyDown);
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
  onControlsChanged: (canUndo: boolean) => void,
  onMoveCountChanged: (delta: number) => void,
  onGoalCelebrated: TargetBoardsRow['celebrateGoal']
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
  // Jumps a running slide straight to its end, as if it had finished.
  let animationFinish: (() => void) | undefined;
  let dragStart:
    | {
        pointerId: number;
        column: number;
        row: number;
        x: number;
        y: number;
        lastX: number;
        lastY: number;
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

  // Copies of a line's tiles, shown one line-length away so the line appears
  // to wrap around while it slides.
  const addWrapTiles = (
    axis: Axis,
    line: { column: number; row: number }
  ): void => {
    stopCelebration();
    stopRestartAnimation();
    const end = axis === 'row' ? columns : rows;
    for (let index = 0; index < end; index += 1) {
      const column = axis === 'row' ? index : line.column;
      const row = axis === 'row' ? line.row : index;
      const tile = createTile(boardData.getColorAt(column, row));
      wrapTiles.push({ tile, column, row });
      grid.append(tile);
    }
  };

  // Slides a line from one offset to another, then calls onFinished.
  const animateLine = (
    axis: Axis,
    lineTiles: readonly PlacedTile[],
    fromOffset: number,
    toOffset: number,
    wrapOffset: number,
    onFinished: () => void
  ): void => {
    const startTime = performance.now();
    let frame = 0;
    const step = (now: number): void => {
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
        fromOffset + (toOffset - fromOffset) * easedProgress,
        wrapOffset
      );

      if (progress < 1) {
        frame = requestAnimationFrame(step);
        return;
      }

      complete();
    };
    const complete = (): void => {
      animationCancel = undefined;
      animationFinish = undefined;
      removeWrapTiles();
      onFinished();
    };

    frame = requestAnimationFrame(step);
    animationFinish = () => {
      cancelAnimationFrame(frame);
      complete();
    };
    animationCancel = () => {
      cancelAnimationFrame(frame);
      animationCancel = undefined;
      animationFinish = undefined;
      removeWrapTiles();
      resetTilePositions();
      redrawBoard();
    };
  };

  // Ripple across the board when a target is matched. The grid stops
  // clipping while tiles pop, so edge tiles aren't cut off.
  let celebrationTimer: number | undefined;
  const stopCelebration = (): void => {
    window.clearTimeout(celebrationTimer);
    grid.classList.remove('is-celebrating');
  };

  // The wave rolls in the swipe's direction, fanning out from the moved line.
  // The matched card's mini grid echoes the same wave.
  const celebrate = (
    goalIndex: number,
    axis: Axis,
    line: number,
    direction: 1 | -1
  ): void => {
    stopCelebration();
    const getStep = (column: number, row: number): number =>
      axis === 'row'
        ? column * direction + Math.abs(row - line)
        : row * direction + Math.abs(column - line);
    const steppedTiles: { tile: HTMLDivElement; step: number }[] = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        steppedTiles.push({
          tile: getTile(column, row),
          step: getStep(column, row),
        });
      }
    }
    const duration = ripple(steppedTiles);
    if (duration > 0) {
      grid.classList.add('is-celebrating');
      celebrationTimer = window.setTimeout(stopCelebration, duration);
    }
    onGoalCelebrated(goalIndex, getStep);
  };

  const updateDrag = (event: PointerEvent): void => {
    const drag = dragStart;
    if (!drag || event.pointerId !== drag.pointerId || allGoalsSatisfied) {
      return;
    }
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    const deltaX = drag.lastX - drag.x;
    const deltaY = drag.lastY - drag.y;
    const tileSize = drag.cellStride - TILE_GAP;
    const threshold = Math.max(6, tileSize * 0.25);

    if (!drag.axis) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < threshold) {
        return;
      }

      drag.axis = Math.abs(deltaX) >= Math.abs(deltaY) ? 'row' : 'column';
      redrawBoard();
      addWrapTiles(drag.axis, drag);
    }

    const distance = drag.axis === 'row' ? deltaX : deltaY;
    const period = (drag.axis === 'row' ? columns : rows) * drag.cellStride;
    const offset = distance % period;
    const wrapOffset = distance > 0 ? -period : period;
    offsetLine(drag.axis, getLineTiles(drag.axis, drag), offset, wrapOffset);
  };

  // Ends the current drag at its last pointer position. With commit false
  // (e.g. the browser cancelled the gesture) the line slides back instead.
  const endDrag = (commit: boolean): void => {
    const drag = dragStart;
    if (!drag) {
      return;
    }
    dragStart = undefined;
    if (grid.hasPointerCapture(drag.pointerId)) {
      grid.releasePointerCapture(drag.pointerId);
    }

    if (drag.axis) {
      const axis = drag.axis;
      const cellStride = drag.cellStride;
      const distance =
        axis === 'row' ? drag.lastX - drag.x : drag.lastY - drag.y;
      const shift = commit
        ? Math.sign(distance) * Math.round(Math.abs(distance) / cellStride)
        : 0;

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
      // Undo is available as soon as the swipe is released; tapping it
      // mid-slide completes the slide first.
      onControlsChanged(undoHistory.length > 0 || shift !== 0);

      animateLine(axis, lineTiles, offset, targetOffset, wrapOffset, () => {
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
        if (progressState.newlySatisfied) {
          celebrate(
            matchedGoalIndex,
            axis,
            axis === 'row' ? drag.row : drag.column,
            shift > 0 ? 1 : -1
          );
        }
        setInputEnabled(!allGoalsSatisfied);
        onControlsChanged(undoHistory.length > 0);
      });
      return;
    }

    if (!commit) {
      return;
    }

    getTile(drag.column, drag.row);
    console.log(
      `Clicked tile at column ${drag.column + 1}, row ${drag.row + 1}`
    );
    redrawBoard();
  };

  // Drops the current drag on the spot (no slide), e.g. before undo/restart.
  const abandonDrag = (): void => {
    const drag = dragStart;
    if (!drag) {
      return;
    }
    dragStart = undefined;
    if (grid.hasPointerCapture(drag.pointerId)) {
      grid.releasePointerCapture(drag.pointerId);
    }
    if (drag.axis) {
      removeWrapTiles();
      resetTilePositions();
      redrawBoard();
    }
  };

  const startDrag = (event: PointerEvent): void => {
    // One drag at a time, primary button only (no right/middle clicks).
    if (dragStart || event.button !== 0) {
      return;
    }
    // Pressing during a slide finishes it instantly so quick swipes chain.
    animationFinish?.();
    if (allGoalsSatisfied) {
      return;
    }

    // The slot under the pointer, worked out from the grid rather than the
    // pressed element (which may be a tile mid-slide or a wrap copy).
    const cellStride = getCellStride();
    const gridRect = grid.getBoundingClientRect();
    const clampIndex = (value: number, count: number): number =>
      Math.min(count - 1, Math.max(0, Math.floor(value)));
    dragStart = {
      pointerId: event.pointerId,
      column: clampIndex((event.clientX - gridRect.left) / cellStride, columns),
      row: clampIndex((event.clientY - gridRect.top) / cellStride, rows),
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      axis: undefined,
      cellStride,
    };
    // Keep receiving move/up events even when the pointer leaves the grid.
    grid.setPointerCapture(event.pointerId);
  };

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const tile = createTile(boardData.getColorAt(column, row));
      placeTile(tile, column, row);
      tiles.push(tile);
      grid.append(tile);
    }
  }

  const isDragPointer = (event: PointerEvent): boolean =>
    dragStart?.pointerId === event.pointerId;
  grid.addEventListener('pointerdown', startDrag);
  grid.addEventListener('pointermove', (event) => {
    // A mouse released where we never heard about it (outside the window or
    // frame) shows up as a move with no buttons held: treat it as the release.
    if (
      isDragPointer(event) &&
      event.pointerType === 'mouse' &&
      event.buttons === 0
    ) {
      endDrag(true);
      return;
    }
    updateDrag(event);
  });
  grid.addEventListener('pointerup', (event) => {
    if (isDragPointer(event)) {
      updateDrag(event);
      endDrag(true);
    }
  });
  // The browser took the gesture over: slide back without making a move.
  grid.addEventListener('pointercancel', (event) => {
    if (isDragPointer(event)) {
      endDrag(false);
    }
  });
  // Capture lost without a pointerup (e.g. released outside the frame):
  // finish the move where the pointer was last seen.
  grid.addEventListener('lostpointercapture', (event) => {
    if (isDragPointer(event)) {
      endDrag(true);
    }
  });
  // Mac ctrl-click opens a context menu that swallows the pointerup.
  grid.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });

  const undo = (): boolean => {
    // Undo mid-drag drops the drag; mid-slide completes the slide first.
    abandonDrag();
    animationFinish?.();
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

    const finishUndo = (): void => {
      setInputEnabled(!allGoalsSatisfied);
      onControlsChanged(undoHistory.length > 0);
    };
    const { axis, index } = previousMove;
    const lineLength = axis === 'row' ? columns : rows;
    const visualShift = previousMove.shift % lineLength;
    if (visualShift === 0 || prefersReducedMotion()) {
      finishUndo();
      return true;
    }

    // The board already shows the undone state; slide the line in from where
    // its tiles were before the undo.
    const cellStride = getCellStride();
    const period = lineLength * cellStride;
    const fromOffset = visualShift * cellStride;
    const line = { column: index, row: index };
    addWrapTiles(axis, line);
    onControlsChanged(undoHistory.length > 0);
    animateLine(
      axis,
      getLineTiles(axis, line),
      fromOffset,
      0,
      fromOffset > 0 ? -period : period,
      finishUndo
    );
    return true;
  };

  // Colour swaps from the last restart; a new slide stops any still running
  // so moving tiles never show another slot's colour.
  let restartAnimations: Animation[] = [];
  const stopRestartAnimation = (): void => {
    for (const animation of restartAnimations) {
      animation.cancel();
    }
    restartAnimations = [];
  };

  // Settles every tile and redraws the board from boardData, then sweeps
  // each tile from its old colour to the new one, diagonally.
  const redrawWithSweep = (): void => {
    stopRestartAnimation();
    const previousColors = tiles.map((tile) => tile.style.backgroundColor);
    resetTilePositions();
    redrawBoard();
    tiles.forEach((tile, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const animation = swapColor(
        tile,
        previousColors[index] ?? tile.style.backgroundColor,
        (column + row) * 20
      );
      if (animation) {
        restartAnimations.push(animation);
      }
    });
  };

  const restart = (): void => {
    abandonDrag();
    animationCancel?.();
    stopCelebration();
    boardData = initialBoardData.copy();
    undoHistory.length = 0;
    allGoalsSatisfied = false;
    redrawWithSweep();
    setInputEnabled(true);
    onControlsChanged(false);
  };

  // QA/debug only. Counts as one move (scores must be at least 1); undo
  // history is cleared, since the jump can't be undone as a shift.
  const debugCompleteTarget = (goalIndex: number): void => {
    const targetBoard = targetBoards[goalIndex];
    abandonDrag();
    animationFinish?.();
    if (!targetBoard || allGoalsSatisfied) {
      return;
    }

    stopCelebration();
    onMoveCountChanged(1);
    boardData = targetBoard.copy();
    undoHistory.length = 0;
    redrawWithSweep();
    const progressState = checkGoalProgress(goalIndex);
    allGoalsSatisfied = progressState.isComplete;
    if (progressState.newlySatisfied) {
      // As if the middle column had been swiped down.
      celebrate(goalIndex, 'column', Math.floor(columns / 2), 1);
    }
    setInputEnabled(!allGoalsSatisfied);
    onControlsChanged(false);
  };

  return {
    container: board,
    undo,
    restart,
    debugCompleteTarget,
  };
}

function createTargetBoardsRow(
  targetBoards: readonly BoardData[]
): TargetBoardsRow {
  const container = createElement('div', 'target-row');
  container.append(
    createElement('p', 'target-instruction', 'Match targets in any order')
  );

  const slots = createElement('div', 'target-slots');
  const cards: {
    card: HTMLElement;
    check: HTMLElement;
    miniTiles: { tile: HTMLElement; column: number; row: number }[];
  }[] = [];
  targetBoards.forEach((targetBoard, index) => {
    const card = createElement('div', 'target-card');
    const miniTiles: { tile: HTMLElement; column: number; row: number }[] = [];
    const grid = createElement('div', 'target-grid');
    const tileGap = 3; // Must match the `.target-grid` gap in game.css.
    const maxGridSize = 64;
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
        miniTiles.push({ tile, column, row });
      }
    }

    // Shown while the target is matched (see `.target-check` in game.css).
    const check = createElement('span', 'target-check');
    check.innerHTML = CHECK_ICON_SVG;
    card.append(
      check,
      grid,
      createElement('p', 'target-label', `Target ${index + 1}`)
    );
    cards.push({ card, check, miniTiles });
    slots.append(card);
  });
  container.append(slots);

  const setSatisfied = (goalIndex: number, satisfied: boolean): void => {
    const entry = cards[goalIndex];
    if (!entry) {
      throw new RangeError('Goal label index is out of bounds');
    }
    entry.card.classList.toggle('is-satisfied', satisfied);
  };

  return {
    container,
    markSatisfiedGoal: (goalIndex) => setSatisfied(goalIndex, true),
    resetSatisfiedGoal: (goalIndex) => setSatisfied(goalIndex, false),
    resetSatisfiedGoals: () => {
      for (const { card } of cards) {
        card.classList.remove('is-satisfied');
      }
    },
    celebrateGoal: (goalIndex, getStep) => {
      const entry = cards[goalIndex];
      if (!entry) {
        return;
      }
      ripple(
        entry.miniTiles.map(({ tile, column, row }) => ({
          tile,
          step: getStep(column, row),
        })),
        1.35
      );
      pulse(entry.card);
      popIn(entry.check, 120);
    },
    // Waits for the last match's card pop and mini-grid ripple to finish,
    // so the wave is its own beat; cards overlap so it reads as one wave.
    celebrateAllGoals: () => {
      if (prefersReducedMotion()) {
        return 0;
      }
      const startMs = 520;
      const staggerMs = 110;
      cards.forEach(({ card }, index) => {
        lift(card, startMs + index * staggerMs);
      });
      return startMs + (cards.length - 1) * staggerMs + LIFT_MS;
    },
  };
}
