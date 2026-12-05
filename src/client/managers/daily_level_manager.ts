import { BoardData } from '../models/board_data';
import { Level } from './game_manager';
import { DEFAULT_LEVEL_PARS } from '../../shared/api';

export const GAME_COLORS: readonly number[] = [
  0xFFC21A, 0xE8364A, 0x2D63E0, 0x16B364,
];

export class DailyLevelManager {
  private currentDay: string;
  private levels: { standard: Level; challenge: Level };

  constructor(private readonly postPuzzleDate?: string) {
    this.currentDay = postPuzzleDate ?? getCurrentUtcDay();
    this.levels = this.createLevels(this.currentDay);
  }

  getStandardLevel(): Level {
    return this.getCurrentLevels().standard;
  }

  getChallengeLevel(): Level {
    return this.getCurrentLevels().challenge;
  }

  /** The YYYY-MM-DD day the current levels belong to. */
  getPuzzleDate(): string {
    this.getCurrentLevels();
    return this.currentDay;
  }

  private getCurrentLevels(): { standard: Level; challenge: Level } {
    const currentDay = this.postPuzzleDate ?? getCurrentUtcDay();
    if (currentDay !== this.currentDay) {
      this.currentDay = currentDay;
      this.levels = this.createLevels(currentDay);
    }

    return this.levels;
  }

  private createLevels(day: string): { standard: Level; challenge: Level } {
    const standardRandom = createSeededRandom(`${day}:standard`);
    const excludedColorIndex = Math.floor(
      standardRandom() * GAME_COLORS.length
    );
    const standardColors = GAME_COLORS.filter(
      (_, index) => index !== excludedColorIndex
    );

    return {
      standard: this.createRandomLevel(
        4,
        4,
        standardColors,
        standardRandom,
        DEFAULT_LEVEL_PARS.standard
      ),
      challenge: this.createRandomLevel(
        5,
        5,
        GAME_COLORS,
        createSeededRandom(`${day}:challenge`),
        DEFAULT_LEVEL_PARS.challenge
      ),
    };
  }

  private createRandomLevel(
    columns: number,
    rows: number,
    colors: readonly number[],
    random: () => number,
    par: number
  ): Level {
    return new Level(
      new BoardData(columns, rows, colors, undefined, random),
      par
    );
  }
}

function getCurrentUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function createSeededRandom(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state = Math.imul(state ^ seed.charCodeAt(index), 16777619) >>> 0;
  }

  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
