import { showToast } from '@devvit/web/client';
import { DailyLevelManager } from './daily_level_manager';
import { LeaderboardManager } from './leaderboard_manager';
import { ParManager } from './par_manager';
import { StreakManager } from './streak_manager';
import type { LeaderboardMode } from '../../shared/api';
import type { Level } from './game_manager';
import { createGameScreen } from '../screens/game_screen';
import { createLeaderboardScreen } from '../screens/leaderboard_screen';
import {
  createMenuScreen,
  setStreakCardMessage,
  updateChallengePar,
  updateDailyPuzzlePar,
  updateStreakCard,
} from '../screens/menu_screen';

export class ScreenManager {
  private readonly dailyLevelManager: DailyLevelManager;
  private readonly leaderboardManager = new LeaderboardManager();
  private readonly parManager = new ParManager();
  private readonly streakManager = new StreakManager();
  private countdownInterval: number | undefined;

  constructor(
    private readonly host: HTMLElement,
    postPuzzleDate?: string
  ) {
    this.dailyLevelManager = new DailyLevelManager(postPuzzleDate);
  }

  start(): void {
    this.showMenu();
  }

  private showMenu(): void {
    const menu = createMenuScreen(
      () => void this.openGame('standard'),
      () => void this.openGame('challenge'),
      () => this.showLeaderboard(),
      this.dailyLevelManager.getPuzzleDate(),
      () => showToast('Community challenges are coming soon'),
      () => showToast('Board creation is coming soon')
    );
    this.showScreen(menu);

    void this.parManager
      .getPar('standard')
      .then((par) => {
        if (menu.isConnected) {
          updateDailyPuzzlePar(menu, par);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load standard par for menu:', error);
      });

    void this.parManager
      .getPar('challenge')
      .then((par) => {
        if (menu.isConnected) {
          updateChallengePar(menu, par);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load challenge par for menu:', error);
      });

    const countdown = menu.querySelector<HTMLElement>('.menu-countdown');
    if (!countdown) {
      throw new Error('Menu countdown was not found');
    }
    this.startCountdown(countdown);

    const streakCard = menu.querySelector<HTMLElement>('.streak-card');
    if (!streakCard) {
      throw new Error('Menu streak card was not found');
    }

    void this.streakManager
      .getStreak()
      .then((streak) => {
        if (!streakCard.isConnected) {
          return;
        }
        if (streak) {
          updateStreakCard(streakCard, streak);
        } else {
          setStreakCardMessage(streakCard, 'Sign in to track your streak');
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to load streak:', error);
        if (streakCard.isConnected) {
          setStreakCardMessage(streakCard, 'Unable to load your streak');
        }
      });
  }

  private showLeaderboard(): void {
    this.showScreen(
      createLeaderboardScreen(
        () => this.showMenu(),
        (mode) => this.leaderboardManager.getLeaderboard(mode)
      )
    );
  }

  private showGame(level: Level, mode: LeaderboardMode): void {
    this.showScreen(
      createGameScreen(
        level,
        mode,
        () => this.showMenu(),
        (moves) => this.leaderboardManager.submitScore(mode, moves)
      )
    );
  }

  private async openGame(mode: LeaderboardMode): Promise<void> {
    const level =
      mode === 'standard'
        ? this.dailyLevelManager.getStandardLevel()
        : this.dailyLevelManager.getChallengeLevel();

    try {
      level.par = await this.parManager.getPar(mode);
    } catch (error) {
      console.error(`Failed to load ${mode} par:`, error);
      showToast('Could not load the updated par; using the current value');
    }

    this.showGame(level, mode);
  }

  private showScreen(next: HTMLElement): void {
    if (this.countdownInterval !== undefined) {
      window.clearInterval(this.countdownInterval);
      this.countdownInterval = undefined;
    }
    this.host.replaceChildren(next);
  }

  private startCountdown(label: HTMLElement): void {
    const updateCountdown = (): void => {
      const now = new Date();
      const nextUtcMidnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1
      );
      const remainingSeconds = Math.max(
        0,
        Math.ceil((nextUtcMidnight - now.getTime()) / 1000)
      );
      const hours = Math.floor(remainingSeconds / 3600);
      const minutes = Math.floor((remainingSeconds % 3600) / 60);
      const seconds = remainingSeconds % 60;

      label.textContent = `Next twistie in ${formatTimePart(hours)}:${formatTimePart(minutes)}:${formatTimePart(seconds)}`;
    };

    updateCountdown();
    this.countdownInterval = window.setInterval(updateCountdown, 1000);
  }
}

function formatTimePart(value: number): string {
  return String(value).padStart(2, '0');
}
