import { showToast } from '@devvit/web/client';
import { DailyLevelManager } from './daily_level_manager';
import {
  LeaderboardManager,
  ScoreSubmissionError,
} from './leaderboard_manager';
import { ParManager } from './par_manager';
import { StreakManager } from './streak_manager';
import type { LeaderboardMode, LeaderboardResponse } from '../../shared/api';
import { getChallenge, type Challenge } from '../challenge';
import { isNativeApp, shareResult } from '../share';
import { getPuzzleNumber } from '../../shared/post_puzzle_date';
import type { Level } from './game_manager';
import { createGameScreen } from '../screens/game_screen';
import {
  createLeaderboardScreen,
  type LeaderboardResults,
} from '../screens/leaderboard_screen';
import { riseOver } from '../screens/juice';
import {
  createMenuScreen,
  setStreakCardMessage,
  updateChallengePar,
  updateDailyPuzzlePar,
  updateStreakCard,
} from '../screens/menu_screen';
import {
  animateMenuEntrance,
  animateStreakCard,
  renderCountdown,
  setPlayNudge,
  startMenuAmbience,
} from '../screens/menu_motion';

type ScreenTransition = 'none' | 'rise';

export class ScreenManager {
  private readonly dailyLevelManager: DailyLevelManager;
  private readonly leaderboardManager = new LeaderboardManager();
  /** Challenge links by mode and score, fetched ahead of a Share click. */
  private readonly challengeLinks = new Map<
    string,
    Promise<string | undefined>
  >();
  private readonly parManager = new ParManager();
  private readonly streakManager = new StreakManager();
  private countdownInterval: number | undefined;
  /** A score to beat, when the post was opened from someone's share. */
  private readonly challenge: Challenge | undefined;
  /** Whether this player may skip targets while testing. */
  private readonly canSkip: Promise<boolean>;

  constructor(
    private readonly host: HTMLElement,
    postPuzzleDate?: string
  ) {
    this.dailyLevelManager = new DailyLevelManager(postPuzzleDate);
    this.challenge = getChallenge(this.dailyLevelManager.getPuzzleDate());
    this.canSkip = import.meta.env.DEV
      ? Promise.resolve(true)
      : this.leaderboardManager.getCanSkip();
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
      () => showToast('Board creation is coming soon'),
      this.challenge
    );
    this.showScreen(menu);
    animateMenuEntrance(menu);
    startMenuAmbience(menu);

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
          animateStreakCard(streakCard, streak);
        } else {
          setStreakCardMessage(streakCard, 'Sign in to track your streak');
        }
        // Nudge Play until today's puzzle is done.
        setPlayNudge(
          menu,
          !streak?.completedDaysThisWeek.includes(streak.today)
        );
      })
      .catch((error: unknown) => {
        console.error('Failed to load streak:', error);
        if (streakCard.isConnected) {
          setStreakCardMessage(streakCard, 'Unable to load your streak');
          setPlayNudge(menu, true);
        }
      });
  }

  private showLeaderboard(
    mode: LeaderboardMode = 'standard',
    initialResults?: Promise<LeaderboardResults>,
    transition: ScreenTransition = 'none'
  ): void {
    const puzzleNumber = getPuzzleNumber(
      this.dailyLevelManager.getPuzzleDate()
    );
    this.showScreen(
      createLeaderboardScreen({
        subtitle: puzzleNumber >= 1 ? `Puzzle #${puzzleNumber}` : 'Today',
        initialMode: mode,
        ...(initialResults ? { initialResults } : {}),
        getLeaderboard: (selectedMode) =>
          this.leaderboardManager.getLeaderboard(selectedMode),
        ...(this.challenge ? { challenge: this.challenge } : {}),
        // Fetch the challenge link early: Safari only lets a click copy if
        // it doesn't wait on the network first.
        onLoaded: (response) => {
          if (response.player) {
            void this.getChallengeLink(response.mode, response.player.moves);
          }
        },
        onBack: () => this.showMenu(),
        onShare: (shown) => void this.shareResult(puzzleNumber, shown),
      }),
      transition
    );
  }

  private showGame(
    level: Level,
    mode: LeaderboardMode,
    personalBest?: number
  ): void {
    this.showScreen(
      createGameScreen(
        level,
        this.dailyLevelManager.getPuzzleDate(),
        () => this.showMenu(),
        (moves, skipped) => this.submitScore(mode, moves, skipped),
        // The finished game gives way to the leaderboard, rising over it.
        (results) => this.showLeaderboard(mode, results, 'rise'),
        this.canSkip,
        personalBest
      )
    );
  }

  private async openGame(mode: LeaderboardMode): Promise<void> {
    const level =
      mode === 'standard'
        ? this.dailyLevelManager.getStandardLevel()
        : this.dailyLevelManager.getChallengeLevel();

    const [parResult, leaderboardResult] = await Promise.allSettled([
      this.parManager.getPar(mode),
      this.leaderboardManager.getLeaderboard(mode),
    ]);
    if (parResult.status === 'fulfilled') {
      level.par = parResult.value;
    } else {
      console.error(`Failed to load ${mode} par:`, parResult.reason);
      showToast('Could not load the updated par; using the current value');
    }

    let personalBest: number | undefined;
    if (leaderboardResult.status === 'fulfilled') {
      personalBest = leaderboardResult.value.player?.moves;
    } else {
      console.error(
        `Failed to load ${mode} personal best:`,
        leaderboardResult.reason
      );
      showToast('Could not load your personal best');
    }

    this.showGame(level, mode, personalBest);
  }

  /** Shares a Wordle-style summary of the player's result. */
  private async shareResult(
    puzzleNumber: number,
    shown: LeaderboardResponse | undefined
  ): Promise<void> {
    if (!shown) {
      showToast('Wait for the leaderboard to load');
      return;
    }
    if (!shown.player) {
      showToast("Finish today's puzzle to share your score");
      return;
    }
    const outcome = await shareResult({
      challengeLink: await this.getChallengeLink(
        shown.mode,
        shown.player.moves
      ),
      puzzleNumber,
      day: shown.day,
      mode: shown.mode,
      player: shown.player,
      totalPlayers: shown.totalPlayers,
    });
    if (outcome === 'copied') {
      showToast('Copied your result');
    } else if (outcome === 'failed') {
      showToast("Couldn't copy your result");
    }
  }

  /**
   * A web link carrying the player's score as a challenge. The app's share
   * sheet attaches the challenge itself, so it isn't needed there.
   */
  private getChallengeLink(
    mode: LeaderboardMode,
    moves: number
  ): Promise<string | undefined> {
    if (isNativeApp()) {
      return Promise.resolve(undefined);
    }
    const key = `${mode}:${moves}`;
    let link = this.challengeLinks.get(key);
    if (!link) {
      link = this.leaderboardManager.getShareLink(mode);
      this.challengeLinks.set(key, link);
    }
    return link;
  }

  /**
   * Submits the score, falling back to the plain leaderboard (with a note
   * for the footer) if it can't be saved, e.g. when signed out.
   */
  private async submitScore(
    mode: LeaderboardMode,
    moves: number,
    skipped: boolean
  ): Promise<LeaderboardResults> {
    // A skipped (tester) run records a random 70-100 moves, so it sits low
    // on the leaderboard. A real run later still replaces it if better.
    const score = skipped ? 70 + Math.floor(Math.random() * 31) : moves;
    try {
      return {
        response: await this.leaderboardManager.submitScore(mode, score),
      };
    } catch (error: unknown) {
      console.error('Failed to submit score:', error);
      const notice =
        error instanceof ScoreSubmissionError && error.status === 401
          ? 'Sign in to Reddit to save your score'
          : "Your score couldn't be saved";
      return {
        response: await this.leaderboardManager.getLeaderboard(mode),
        notice,
      };
    }
  }

  private showScreen(
    next: HTMLElement,
    transition: ScreenTransition = 'none'
  ): void {
    if (this.countdownInterval !== undefined) {
      window.clearInterval(this.countdownInterval);
      this.countdownInterval = undefined;
    }
    const previous = this.host.firstElementChild;
    if (transition === 'rise' && previous) {
      // Keep the old screen visible (but inert) underneath while the new
      // one slides up, then drop it.
      previous.setAttribute('inert', '');
      this.host.append(next);
      const animated = riseOver(next, previous, () => {
        if (next.isConnected) {
          previous.remove();
        }
      });
      if (animated) {
        return;
      }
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

      renderCountdown(
        label,
        `Next twistie in ${formatTimePart(hours)}:${formatTimePart(minutes)}:${formatTimePart(seconds)}`
      );
    };

    updateCountdown();
    this.countdownInterval = window.setInterval(updateCountdown, 1000);
  }
}

function formatTimePart(value: number): string {
  return String(value).padStart(2, '0');
}
