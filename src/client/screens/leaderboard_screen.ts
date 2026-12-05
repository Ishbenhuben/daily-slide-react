import type {
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
} from '../../shared/api';
import { createBackButton } from './back_button';
import { createElement } from './dom';
import { createIconButton } from './icon';
import { crossfadeText, growUp, riseIn } from './juice';
import { getBetterThanPercent } from '../share';
import {
  describeChallenge,
  describeChallengeResult,
  type Challenge,
} from '../challenge';

const NAME_CYCLE_MS = 2200;
const PODIUM_SIZE = 3;
// Podium colours for 1st, 2nd and 3rd.
const PLACE_COLORS = ['#ffc21a', '#2d63e0', '#e8364a'];
const CROWN_SVG =
  '<svg width="26" height="18" viewBox="0 0 26 18" aria-hidden="true">' +
  '<path d="M1 3l6 6 6-9 6 9 6-6-2.5 15h-19L1 3z" fill="#ffc21a"/></svg>';

const MODES: readonly { mode: LeaderboardMode; label: string }[] = [
  { mode: 'standard', label: 'Standard' },
  { mode: 'challenge', label: 'Challenge' },
];

/** A leaderboard, plus a note for the footer when the player isn't on it. */
export type LeaderboardResults = {
  response: LeaderboardResponse;
  /** e.g. why the player's score couldn't be saved. */
  notice?: string;
};

export type LeaderboardScreenOptions = {
  /** e.g. "Puzzle #18", shown under the title. */
  subtitle: string;
  initialMode: LeaderboardMode;
  /** Already-requested results for initialMode (e.g. a score submission). */
  initialResults?: Promise<LeaderboardResults>;
  getLeaderboard: (mode: LeaderboardMode) => Promise<LeaderboardResponse>;
  /** Someone's shared score to beat, from the link the post was opened with. */
  challenge?: Challenge;
  onBack: () => void;
  /** Called whenever a board finishes loading. */
  onLoaded?: (response: LeaderboardResponse) => void;
  /** Gets the board on screen, if one has loaded. */
  onShare: (shown: LeaderboardResponse | undefined) => void;
};

/**
 * Today's leaderboard: a histogram of the best scores (names cycle through
 * everyone tied on that score), the top players, and the player's own rank,
 * which stays pinned to the bottom.
 */
export function createLeaderboardScreen(
  options: LeaderboardScreenOptions
): HTMLElement {
  const screen = createElement('div', 'screen leaderboard-screen');

  const header = createElement('header', 'leaderboard-header');
  const heading = createElement('div', 'leaderboard-heading');
  heading.append(
    createElement('h1', 'leaderboard-title', 'Leaderboard'),
    createElement('p', 'leaderboard-subtitle', options.subtitle)
  );
  header.append(
    createBackButton(options.onBack),
    heading,
    createIconButton('share', 'Share results', () => options.onShare(shown))
  );

  const tabs = createElement('div', 'segmented-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabButtons = MODES.map(({ mode, label }) => {
    const button = createElement('button', 'segmented-tab', label);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.addEventListener('click', () => {
      if (mode !== selectedMode) {
        void load(mode);
      }
    });
    tabs.append(button);
    return { mode, button };
  });

  const body = createElement('div', 'leaderboard-body');
  const footer = createElement('div', 'your-rank');
  screen.append(header, tabs, body, footer);

  let selectedMode = options.initialMode;
  let shown: LeaderboardResponse | undefined;
  // Bumped on every load, so stale responses and name cycles stop.
  let loadId = 0;

  async function load(
    mode: LeaderboardMode,
    results: Promise<LeaderboardResults> = options
      .getLeaderboard(mode)
      .then((response) => ({ response }))
  ): Promise<void> {
    const id = ++loadId;
    shown = undefined;
    selectedMode = mode;
    for (const { mode: tabMode, button } of tabButtons) {
      const selected = tabMode === mode;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-selected', String(selected));
    }
    body.replaceChildren(
      createElement('p', 'leaderboard-message', 'Loading leaderboard...')
    );
    renderFooter(footer, undefined, 0, 'Loading...');

    try {
      const { response, notice } = await results;
      if (id !== loadId) {
        return;
      }
      render(response, id, notice);
    } catch (error: unknown) {
      console.error(`Failed to load the ${mode} leaderboard:`, error);
      if (id !== loadId) {
        return;
      }
      const retry = createElement('button', 'leaderboard-retry', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', () => void load(mode));
      body.replaceChildren(
        createElement(
          'p',
          'leaderboard-message',
          'Unable to load the leaderboard.'
        ),
        // A short reason (e.g. "error 500") helps when testers report it.
        createElement(
          'p',
          'leaderboard-error-detail',
          error instanceof Error ? error.message : 'unknown error'
        ),
        retry
      );
      renderFooter(footer, undefined, 0, 'Unavailable right now');
    }
  }

  function render(
    response: LeaderboardResponse,
    id: number,
    notice?: string
  ): void {
    shown = response;
    options.onLoaded?.(response);
    const { scoreGroups, player, totalPlayers } = response;
    if (scoreGroups.length === 0) {
      body.replaceChildren(
        createElement(
          'p',
          'leaderboard-message',
          'No scores yet today. Be the first!'
        )
      );
    } else {
      // Podium and rows share one name clock, so they switch together.
      const cyclers: NameCycler[] = [];
      const podium = createPodium(
        scoreGroups.slice(0, PODIUM_SIZE),
        player,
        cyclers
      );
      const rest = scoreGroups.slice(PODIUM_SIZE);
      body.replaceChildren(podium);
      const { challenge } = options;
      if (challenge && challenge.mode === response.mode) {
        const message = player
          ? describeChallengeResult(challenge, player.moves)
          : describeChallenge(challenge);
        body.prepend(createElement('p', 'challenge-banner', `🎯 ${message}`));
      }
      if (rest.length > 0) {
        body.append(createScoreRows(rest, PODIUM_SIZE, player, cyclers));
      }
      cycleNames(cyclers, () => isCurrentLoad(id));
    }
    renderFooter(footer, player, totalPlayers, notice);
    riseIn(footer, 200);
  }

  const isCurrentLoad = (id: number): boolean =>
    screen.isConnected && id === loadId;

  void load(options.initialMode, options.initialResults);
  return screen;
}

/**
 * The three best scores on a podium (2nd, 1st, 3rd). Each spot cycles
 * through the names of everyone tied on that score.
 */
function createPodium(
  groups: readonly LeaderboardScoreGroup[],
  player: LeaderboardStanding | null,
  cyclers: NameCycler[]
): HTMLElement {
  const podium = createElement('div', 'podium');
  // Left to right: 2nd, 1st, 3rd.
  for (const place of [2, 1, 3]) {
    const group = groups[place - 1];
    const spot = createElement('div', 'podium-spot');
    spot.style.setProperty('--place-color', PLACE_COLORS[place - 1] ?? '');
    spot.classList.add(`is-place-${place}`);
    podium.append(spot);
    if (!group) {
      continue;
    }
    spot.classList.toggle('is-player', player?.moves === group.moves);

    const names = namesFor(group, player);
    const who = createElement('div', 'podium-player');
    if (place === 1) {
      const crown = createElement('span', 'podium-crown');
      crown.innerHTML = CROWN_SVG;
      crown.setAttribute('aria-label', 'Top score');
      who.append(crown);
    }
    const { avatar, initial } = createCyclingAvatar(names, 'avatar is-solid');
    const name = createElement('p', 'podium-name', names[0] ?? '');
    who.append(
      avatar,
      name,
      createElement('p', 'podium-moves', swipesLabel(group.moves))
    );

    const block = createElement('div', 'podium-block');
    block.append(createElement('span', 'podium-place', String(place)));
    if (group.players > 1) {
      block.append(
        createElement('span', 'podium-tied', `${group.players} tied`)
      );
    }
    spot.append(who, block);

    // 3rd, then 2nd, then 1st rise up.
    const delay = 120 + (PODIUM_SIZE - place) * 110;
    growUp(block, delay);
    riseIn(who, delay + 140);
    if (names.length > 1) {
      cyclers.push({ initial, name, names });
    }
  }
  return podium;
}

/** The scores after the podium, one row each, numbered from firstPlace + 1. */
function createScoreRows(
  groups: readonly LeaderboardScoreGroup[],
  firstPlace: number,
  player: LeaderboardStanding | null,
  cyclers: NameCycler[]
): HTMLElement {
  const list = createElement('ol', 'ranking');
  groups.forEach((group, index) => {
    const names = namesFor(group, player);
    const row = createElement('li', 'ranking-row');
    row.classList.toggle('is-player', player?.moves === group.moves);

    const { avatar, initial } = createCyclingAvatar(names, 'avatar is-soft');
    const who = createElement('div', 'ranking-who');
    const name = createElement('span', 'ranking-name', names[0] ?? '');
    who.append(name);
    if (group.players > 1) {
      who.append(
        createElement('span', 'ranking-tied', `${group.players} players tied`)
      );
    }

    row.append(
      createElement('span', 'ranking-rank', String(firstPlace + index + 1)),
      avatar,
      who,
      createElement('span', 'ranking-moves', swipesLabel(group.moves))
    );
    list.append(row);
    riseIn(row, 420 + index * 40);
    if (names.length > 1) {
      cyclers.push({ initial, name, names });
    }
  });
  return list;
}

/** A score's names to cycle through; the player's own comes first. */
function namesFor(
  group: LeaderboardScoreGroup,
  player: LeaderboardStanding | null
): string[] {
  return player?.moves === group.moves
    ? [
        player.username,
        ...group.usernames.filter((name) => name !== player.username),
      ]
    : [...group.usernames];
}

// The letter sits in its own span so only it fades when names cycle; the
// coloured square stays put.
function createCyclingAvatar(
  names: readonly string[],
  className: string
): { avatar: HTMLElement; initial: HTMLElement } {
  const avatar = createElement('span', className);
  avatar.setAttribute('aria-hidden', 'true');
  const initial = createElement('span', '', getInitial(names[0] ?? '?'));
  avatar.append(initial);
  return { avatar, initial };
}

type NameCycler = {
  initial: HTMLElement;
  name: HTMLElement;
  names: readonly string[];
};

// Every name switches to its next player together, on one shared clock.
// Each tick is scheduled from the start time (not the previous tick), so
// they can't drift apart; after a pause (e.g. a hidden tab) they all
// jump to the same step.
function cycleNames(
  cyclers: readonly NameCycler[],
  isLive: () => boolean
): void {
  if (cyclers.length === 0) {
    return;
  }
  const start = performance.now();
  const scheduleTick = (): void => {
    const step = Math.floor((performance.now() - start) / NAME_CYCLE_MS) + 1;
    window.setTimeout(
      () => {
        if (!isLive()) {
          return;
        }
        for (const { initial, name, names } of cyclers) {
          const username = names[step % names.length] ?? '';
          if (name.textContent !== username) {
            crossfadeText([initial, name], () => {
              initial.textContent = getInitial(username);
              name.textContent = username;
            });
          }
        }
        scheduleTick();
      },
      start + step * NAME_CYCLE_MS - performance.now()
    );
  };
  scheduleTick();
}

// The player's own rank, always visible at the bottom of the screen.
function renderFooter(
  footer: HTMLElement,
  player: LeaderboardStanding | null | undefined,
  totalPlayers: number,
  message?: string
): void {
  const detail = createElement('div', 'your-rank-detail');

  if (player) {
    const { title, sub } = describeStanding(player, totalPlayers);
    detail.append(
      createElement('p', 'your-rank-title', title),
      createElement('p', 'your-rank-sub', sub)
    );
    footer.replaceChildren(
      createElement('span', 'your-rank-number', `#${player.rank}`),
      createAvatar(player.username, 'avatar is-inverse'),
      detail,
      createElement('span', 'your-rank-moves', swipesLabel(player.moves))
    );
    return;
  }

  detail.append(
    createElement('p', 'your-rank-title', 'Your rank'),
    createElement(
      'p',
      'your-rank-sub',
      message ?? "Finish today's puzzle to get ranked"
    )
  );
  footer.replaceChildren(
    createElement('span', 'your-rank-number', '#–'),
    createAvatar('?', 'avatar is-inverse'),
    detail
  );
}

/**
 * "Better than 65%" / "of 75 players today": how the player did against
 * everyone else who played.
 */
function describeStanding(
  player: LeaderboardStanding,
  totalPlayers: number
): { title: string; sub: string } {
  const percent = getBetterThanPercent(player, totalPlayers);
  if (percent === undefined) {
    return { title: 'Your rank', sub: 'First to finish today' };
  }
  return {
    title: `Better than ${percent}%`,
    sub: `of ${totalPlayers} players today`,
  };
}

function createAvatar(username: string, className: string): HTMLElement {
  const avatar = createElement('span', className, getInitial(username));
  avatar.setAttribute('aria-hidden', 'true');
  return avatar;
}

/** The first letter or digit of a name, upper-cased ("?" if none). */
function getInitial(username: string): string {
  return (/[a-z0-9]/i.exec(username)?.[0] ?? '?').toUpperCase();
}

function swipesLabel(moves: number): string {
  return `${moves} ${moves === 1 ? 'swipe' : 'swipes'}`;
}
