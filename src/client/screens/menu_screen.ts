import { createElement, toCssColor } from './dom';
import { createIconButton, ICONS } from './icon';
import { getPuzzleNumber } from '../../shared/post_puzzle_date';
import { DEFAULT_LEVEL_PARS } from '../../shared/api';
import type { StreakResponse } from '../../shared/api';
import { describeChallenge, type Challenge } from '../challenge';

const LOGO_COLORS: readonly number[] = [0xffcd38, 0xff4d61, 0x3c79ff, 0x2ecf7d];

export function createMenuScreen(
  onStandardMode: () => void,
  onChallengeMode: () => void,
  onLeaderboard: () => void,
  puzzleDate: string | undefined,
  onCommunityChallenges: () => void,
  onCreateBoard: () => void,
  challenge?: Challenge
): HTMLElement {
  const screen = createElement('div', 'screen menu-screen');

  const header = createElement('header', 'menu-header');
  const brand = createElement('div', 'brand');
  const logo = createElement('div', 'brand-logo');
  logo.setAttribute('aria-hidden', 'true');
  for (const color of LOGO_COLORS) {
    logo.append(createTile(color));
  }
  brand.append(logo, createElement('h1', 'brand-title', 'twistie'));

  // Top-right icon buttons, ordered left to right as in the mockup.
  const actions = createElement('div', 'header-actions');
  actions.append(createIconButton('leaderboard', 'Leaderboard', onLeaderboard));
  header.append(brand, actions);

  const body = createElement('div', 'menu-body');
  const heading = createElement('div', 'menu-heading');
  heading.append(
    createElement(
      'h2',
      'menu-title',
      "Pick your twist"
    )
  );

  const buttons = createElement('div', 'menu-buttons');
  buttons.append(
    createDailyPuzzleCard(puzzleDate, onStandardMode),
    createStreakCard(),
    createChallengeButton(onChallengeMode),
    createCommunityChallengesButton(onCommunityChallenges),
    createMakeYourOwnCard(onCreateBoard)
  );

  if (challenge) {
    buttons.prepend(
      createElement('p', 'challenge-banner', `🎯 ${describeChallenge(challenge)}`)
    );
  }

  const countdown = createElement(
    'p',
    'menu-countdown',
    'Next twistie in --:--:--'
  );

  body.append(heading, buttons);
  screen.append(body, header, countdown);
  return screen;
}

function createTile(color: number): HTMLSpanElement {
  const tile = createElement('span');
  tile.style.backgroundColor = toCssColor(color);
  return tile;
}

function createChallengeButton(
  onClick: () => void
): HTMLButtonElement {
  const button = createElement('button', 'mode-button challenge-mode-button');
  button.type = 'button';
  button.style.backgroundColor = toCssColor(0xe8364a);
  const copy = createElement('span', 'challenge-button-copy');
  const heading = createElement('span', 'challenge-button-heading');
  heading.append(createElement('span', 'challenge-button-title', 'Hard'));
  const subtitle = createElement('span', 'challenge-button-subtitle');
  subtitle.append(
    createElement(
      'span',
      'challenge-button-par',
      `Par : ${DEFAULT_LEVEL_PARS.challenge}`
    ),
    createElement('span', 'par-separator', '·'),
    createElement('span', undefined, 'Are you up for a challenge?')
  );
  copy.append(
    heading,
    subtitle
  );
  button.append(
    copy,
    createChevronIcon('challenge-button-arrow')
  );
  button.addEventListener('click', onClick);
  return button;
}

export function updateChallengePar(menu: HTMLElement, par: number): void {
  const label = menu.querySelector<HTMLElement>('.challenge-button-par');
  if (!label) {
    throw new Error('Challenge par label was not found');
  }
  label.textContent = `Par : ${par}`;
}

function createDailyPuzzleCard(
  puzzleDate: string | undefined,
  onPlay: () => void
): HTMLElement {
  const card = createElement('section', 'daily-puzzle-card');
  const details = createElement('div', 'daily-puzzle-details');
  details.append(
    createElement(
      'span',
      'daily-puzzle-number',
      puzzleDate ? `PUZZLE #${getPuzzleNumber(puzzleDate)}` : 'DAILY PUZZLE'
    ),
    createElement('h2', 'daily-puzzle-title', 'Daily Twist'),
  );
  const subtitle = createElement('p', 'daily-puzzle-subtitle');
  subtitle.append(
    createElement(
      'span',
      'daily-puzzle-par',
      `Par : ${DEFAULT_LEVEL_PARS.standard}`
    ),
    createElement('span', 'par-separator', '·'),
    createElement('span', undefined, '3 targets')
  );
  details.append(subtitle);

  const playButton = createElement('button', 'daily-puzzle-play-button');
  playButton.type = 'button';
  playButton.append(
    createElement('span', undefined, 'Play this day'),
    createChevronIcon('daily-puzzle-arrow')
  );
  playButton.addEventListener('click', onPlay);
  details.append(playButton);

  const dateCard = createElement('div', 'daily-puzzle-date');
  dateCard.setAttribute('aria-hidden', 'true');
  if (puzzleDate) {
    const date = new Date(`${puzzleDate}T00:00:00.000Z`);
    dateCard.append(
      createElement(
        'span',
        'daily-puzzle-day',
        new Intl.DateTimeFormat('en-US', {
          day: 'numeric',
          timeZone: 'UTC',
        }).format(date)
      ),
      createElement(
        'span',
        'daily-puzzle-month',
        new Intl.DateTimeFormat('en-US', {
          month: 'short',
          timeZone: 'UTC',
        })
          .format(date)
          .toUpperCase()
      ),
      createElement(
        'span',
        'daily-puzzle-year',
        new Intl.DateTimeFormat('en-US', {
          year: 'numeric',
          timeZone: 'UTC',
        }).format(date)
      )
    );
  }

  card.append(details, dateCard);
  return card;
}

export function updateDailyPuzzlePar(menu: HTMLElement, par: number): void {
  const label = menu.querySelector<HTMLElement>('.daily-puzzle-par');
  if (!label) {
    throw new Error('Daily puzzle par label was not found');
  }
  label.textContent = `Par : ${par}`;
}

function createStreakCard(): HTMLElement {
  const card = createElement('section', 'streak-card');
  const summary = createElement('div', 'streak-summary');
  const iconBackground = createElement('span', 'streak-icon-background');
  iconBackground.setAttribute('aria-hidden', 'true');
  const flame = createElement('img', 'streak-flame');
  flame.src = ICONS.streakFlame;
  flame.alt = '';
  flame.width = 24;
  flame.height = 24;
  iconBackground.append(flame);

  const details = createElement('div', 'streak-details');
  details.append(
    createElement('h2', 'streak-title', 'Loading streak...'),
    createElement('p', 'streak-subtitle', 'Your daily puzzle progress')
  );

  const best = createElement('div', 'streak-best');
  best.append(
    createElement('span', 'streak-best-label', 'Best'),
    createElement('span', 'streak-best-value', '—')
  );
  summary.append(iconBackground, details, best);

  const week = createElement('div', 'streak-week');
  week.setAttribute('aria-label', 'Weekly streak progress');
  card.append(summary, week);
  return card;
}

export function updateStreakCard(
  card: HTMLElement,
  streak: StreakResponse
): void {
  const title = getStreakCardElement(card, '.streak-title');
  const subtitle = getStreakCardElement(card, '.streak-subtitle');
  const best = getStreakCardElement(card, '.streak-best-value');
  const week = getStreakCardElement(card, '.streak-week');
  const completedDays = new Set(streak.completedDaysThisWeek);
  const completedToday = completedDays.has(streak.today);

  title.textContent = `${streak.currentStreak}-day streak`;
  best.textContent = String(streak.bestStreak);
  subtitle.textContent = completedToday
    ? 'Come back tomorrow to keep going'
    : streak.currentStreak > 0
      ? 'Play a twist from today to keep going'
      : 'Play a twist from today to start your streak';

  const todayNumber = new Date(`${streak.today}T00:00:00.000Z`).getTime();
  const weekday = new Date(todayNumber).getUTCDay();
  const sunday = todayNumber - weekday * 24 * 60 * 60 * 1000;
  week.replaceChildren();

  for (let index = 0; index < 7; index += 1) {
    const date = new Date(sunday + index * 24 * 60 * 60 * 1000);
    const dateString = date.toISOString().slice(0, 10);
    const day = createElement('div', 'streak-week-day');
    const weekdayLabel = new Intl.DateTimeFormat('en-US', {
      weekday: 'narrow',
      timeZone: 'UTC',
    }).format(date);
    const marker = createElement('span', 'streak-day-marker');

    if (completedDays.has(dateString)) {
      marker.classList.add('is-complete');
    } else if (dateString === streak.today) {
      marker.classList.add('is-today');
    }

    day.append(createElement('span', 'streak-weekday', weekdayLabel), marker);
    week.append(day);
  }
}

export function setStreakCardMessage(
  card: HTMLElement,
  message: string
): void {
  getStreakCardElement(card, '.streak-title').textContent = message;
  getStreakCardElement(card, '.streak-subtitle').textContent = '';
  getStreakCardElement(card, '.streak-best-value').textContent = '—';
  getStreakCardElement(card, '.streak-week').replaceChildren();
}

function getStreakCardElement(
  card: HTMLElement,
  selector: string
): HTMLElement {
  const element = card.querySelector<HTMLElement>(selector);
  if (!element) {
    throw new Error(`Streak card element ${selector} was not found`);
  }
  return element;
}

function createCommunityChallengesButton(
  onClick: () => void
): HTMLButtonElement {
  const button = createElement(
    'button',
    'community-challenges-card'
  );
  button.type = 'button';
  const copy = createElement('span', 'community-challenges-copy');
  copy.append(
    createElement('span', 'community-challenges-title', 'Community Challenges'),
    createElement(
      'span',
      'community-challenges-subtitle',
      'Twists made by the community'
    )
  );
  button.append(copy, createChevronIcon('community-challenges-arrow'));
  button.addEventListener('click', onClick);
  return button;
}

function createChevronIcon(className: string): HTMLImageElement {
  const icon = createElement('img', className);
  icon.src = ICONS.chevron;
  icon.alt = '';
  icon.width = 7;
  icon.height = 12;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

function createMakeYourOwnCard(onCreate: () => void): HTMLElement {
  const card = createElement('div', 'make-your-own-card');
  card.hidden = true;
  const copy = createElement('div', 'make-your-own-copy');
  copy.append(
    createElement('span', 'make-your-own-title', 'Make your own'),
    createElement(
      'span',
      'make-your-own-subtitle',
      'Paint a board and share it'
    )
  );

  const createButton = createElement('button', 'make-your-own-button', 'Create');
  createButton.type = 'button';
  createButton.addEventListener('click', onCreate);
  card.append(copy, createButton);
  return card;
}
