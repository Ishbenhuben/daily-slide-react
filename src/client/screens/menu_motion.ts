import type { StreakResponse } from '../../shared/api';
import { prefersReducedMotion, riseIn } from './juice';

// Motion for the main menu: a staggered entrance, the streak card filling
// in when its data arrives, and slow idle touches that take turns (logo
// twist, calendar flutter), plus a nudge on Play and a pulse on the streak
// icon until today's puzzle is done. Everything
// respects reduced motion and stops once the menu leaves the page.

const CARD_STAGGER_MS = 60;
// One idle beat every few seconds; each comes round again about every 13s.
const BEAT_INTERVAL_MS = 4500;
const FIRST_BEAT_MS = 2500;
const STREAK_COUNT_MS = 600;

/** Header, title, then each card rising in one after another. */
export function animateMenuEntrance(menu: HTMLElement): void {
  const header = menu.querySelector('.menu-header');
  const title = menu.querySelector('.menu-title');
  const cards = [...(menu.querySelector('.menu-buttons')?.children ?? [])];
  const countdown = menu.querySelector('.menu-countdown');

  if (header) {
    riseIn(header);
  }
  if (title) {
    riseIn(title, 40);
  }
  cards.forEach((card, index) => riseIn(card, 100 + index * CARD_STAGGER_MS));
  if (countdown) {
    riseIn(countdown, 100 + cards.length * CARD_STAGGER_MS);
  }

  // The date tile turns over like a calendar page once its card is in.
  const date = menu.querySelector('.daily-puzzle-date');
  if (date && !prefersReducedMotion()) {
    date.animate(
      [
        { rotate: '1 0 0 -95deg', opacity: '0' },
        { rotate: '1 0 0 12deg', opacity: '1', offset: 0.7 },
        { rotate: '1 0 0 0deg', opacity: '1' },
      ],
      {
        duration: 560,
        delay: 260,
        easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)',
        fill: 'backwards',
      }
    );
  }
}

/**
 * Brings the streak card to life once loaded: the count ticks up, and the
 * flame icon pulses until today's puzzle is played (a gentle "keep it
 * going"), then just flickers while there's a streak. The day tiles stay
 * still.
 */
export function animateStreakCard(
  card: HTMLElement,
  streak: StreakResponse
): void {
  const completedToday = streak.completedDaysThisWeek.includes(streak.today);
  card.classList.toggle('is-due', !completedToday);
  card.classList.toggle('is-lit', streak.currentStreak > 0);

  const title = card.querySelector('.streak-title');
  if (title && streak.currentStreak > 1) {
    countUp(title, streak.currentStreak, (n) => `${n}-day streak`);
  }
}

/** Ticks a number up from 0, rewriting the label each frame. */
function countUp(
  element: Element,
  target: number,
  format: (value: number) => string
): void {
  if (prefersReducedMotion()) {
    return;
  }
  const start = performance.now();
  const tick = (now: number): void => {
    if (!element.isConnected) {
      return;
    }
    const progress = Math.min(1, (now - start) / STREAK_COUNT_MS);
    // Ease out, so it slows into the final number.
    const eased = 1 - (1 - progress) ** 3;
    element.textContent = format(Math.round(eased * target));
    if (progress < 1) {
      requestAnimationFrame(tick);
    }
  };
  element.textContent = format(0);
  requestAnimationFrame(tick);
}

/** Nudges the Play arrow until today's puzzle is done. */
export function setPlayNudge(menu: HTMLElement, isNudging: boolean): void {
  menu
    .querySelector('.daily-puzzle-play-button')
    ?.classList.toggle('is-nudging', isNudging);
}

type Beat = (menu: HTMLElement) => boolean;

/**
 * Small idle touches that take turns, one every few seconds, so something
 * gently moves without the screen ever getting busy. Each beat returns
 * false if it had nothing to animate, and the next one plays instead.
 */
// Only things that add life without asking for a tap: arrows and buttons
// stay still, so Play's nudge is the one call to action.
const BEATS: readonly Beat[] = [twistLogo, flutterCalendar];

/** Runs the idle beats until the menu leaves the page. */
export function startMenuAmbience(menu: HTMLElement): void {
  if (prefersReducedMotion()) {
    return;
  }
  let next = 0;
  const playNextBeat = (): void => {
    for (let tries = 0; tries < BEATS.length; tries += 1) {
      const beat = BEATS[next];
      next = (next + 1) % BEATS.length;
      if (beat?.(menu)) {
        return;
      }
    }
  };
  let interval: number | undefined;
  // The first beat comes soon after the entrance settles, then evenly.
  window.setTimeout(() => {
    if (!menu.isConnected) {
      return;
    }
    playNextBeat();
    interval = window.setInterval(() => {
      if (!menu.isConnected) {
        window.clearInterval(interval);
        return;
      }
      if (!document.hidden) {
        playNextBeat();
      }
    }, BEAT_INTERVAL_MS);
  }, FIRST_BEAT_MS);
}

/** A quarter turn of the 2×2 logo, like a twist on the board. */
function twistLogo(menu: HTMLElement): boolean {
  const logo = menu.querySelector<HTMLElement>('.brand-logo');
  if (!logo) {
    return false;
  }
  const turns = Number(logo.dataset.turns ?? 0) + 1;
  logo.dataset.turns = String(turns);
  logo.style.rotate = `${turns * 90}deg`;
  return true;
}

/** The date tile flutters like a calendar page in a breeze. */
function flutterCalendar(menu: HTMLElement): boolean {
  const date = menu.querySelector('.daily-puzzle-date');
  if (!date) {
    return false;
  }
  date.animate(
    [
      { rotate: '0deg', translate: '0 0' },
      { rotate: '-8deg', translate: '0 -3px', offset: 0.25 },
      { rotate: '5deg', translate: '0 -1px', offset: 0.55 },
      { rotate: '-2deg', translate: '0 0', offset: 0.8 },
      { rotate: '0deg', translate: '0 0' },
    ],
    { duration: 1200, easing: 'ease-in-out' }
  );
  return true;
}

/**
 * Writes the countdown text one character per span, rolling in only the
 * digits that changed (usually just the last second).
 */
export function renderCountdown(label: HTMLElement, text: string): void {
  const chars = [...text];
  const spans = [...label.children];
  if (spans.length !== chars.length) {
    label.replaceChildren(
      ...chars.map((char) => {
        const span = document.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.textContent = char;
        return span;
      })
    );
    label.setAttribute('role', 'timer');
    label.setAttribute('aria-label', text);
    return;
  }
  label.setAttribute('aria-label', text);
  chars.forEach((char, index) => {
    const span = spans[index];
    if (!span || span.textContent === char) {
      return;
    }
    span.textContent = char;
    if (!prefersReducedMotion()) {
      span.animate(
        [
          { translate: '0 -0.45em', opacity: '0' },
          { translate: '0 0', opacity: '1' },
        ],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
      );
    }
  });
}
