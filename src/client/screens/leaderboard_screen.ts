import type {
  LeaderboardEntry,
  LeaderboardMode,
  LeaderboardResponse,
  LeaderboardScoreGroup,
  LeaderboardStanding,
} from '../../shared/api';
import { createBackButton } from './back_button';
import { createElement } from './dom';
import { createIconButton } from './icon';
import { crossfadeText, growUp, riseIn } from './juice';

// The top score is gold; the rest take the other tile colours in turn.
const TOP_SCORE_COLOR = '#ffc21a';
const COLUMN_COLORS = ['#2d63e0', '#e8364a', '#16b364'];
const NAME_CYCLE_MS = 2200;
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
  onBack: () => void;
  onShare: () => void;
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
    createIconButton('share', 'Share results', options.onShare)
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
  // Bumped on every load, so stale responses and name cycles stop.
  let loadId = 0;

  async function load(
    mode: LeaderboardMode,
    results: Promise<LeaderboardResults> = options
      .getLeaderboard(mode)
      .then((response) => ({ response }))
  ): Promise<void> {
    const id = ++loadId;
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
    const { scoreGroups, entries, player, totalPlayers } = response;
    if (scoreGroups.length === 0) {
      body.replaceChildren(
        createElement(
          'p',
          'leaderboard-message',
          'No scores yet today. Be the first!'
        )
      );
    } else {
      const histogram = createHistogram(scoreGroups, player, () =>
        isCurrentLoad(id)
      );
      const ranking = createRanking(entries);
      body.replaceChildren(histogram, ranking);
    }
    renderFooter(footer, player, totalPlayers, notice);
    riseIn(footer, 200);
  }

  const isCurrentLoad = (id: number): boolean =>
    screen.isConnected && id === loadId;

  void load(options.initialMode, options.initialResults);
  return screen;
}

function createHistogram(
  groups: readonly LeaderboardScoreGroup[],
  player: LeaderboardStanding | null,
  isLive: () => boolean
): HTMLElement {
  const histogram = createElement('div', 'histogram');
  histogram.style.setProperty('--columns', String(groups.length));
  const mostPlayers = Math.max(...groups.map(({ players }) => players));
  const cyclers: NameCycler[] = [];

  // Best score on the right, so the chart builds up to it.
  const columns = groups.map((group, rankIndex) => ({ group, rankIndex }));
  columns.reverse();
  columns.forEach(({ group, rankIndex }, index) => {
    const isPlayerScore = player?.moves === group.moves;
    const color =
      rankIndex === 0
        ? TOP_SCORE_COLOR
        : (COLUMN_COLORS[(rankIndex - 1) % COLUMN_COLORS.length] ??
          TOP_SCORE_COLOR);
    const column = createElement('div', 'histogram-column');
    column.classList.toggle('is-player', isPlayerScore);
    column.style.setProperty('--column-color', color);
    // Bars scale with how many players share the score.
    column.style.setProperty('--fill', String(group.players / mostPlayers));

    // The player's own name comes first when they share this score.
    const names =
      isPlayerScore && player
        ? [
            player.username,
            ...group.usernames.filter((name) => name !== player.username),
          ]
        : [...group.usernames];

    const who = createElement('div', 'histogram-player');
    // The letter sits in its own span so only it fades when names cycle;
    // the coloured square stays put.
    const avatar = createElement('span', 'avatar is-solid');
    avatar.setAttribute('aria-hidden', 'true');
    const initial = createElement('span', '', getInitial(names[0] ?? '?'));
    avatar.append(initial);
    const name = createElement('p', 'histogram-name', names[0] ?? '');
    if (rankIndex === 0) {
      const crown = createElement('span', 'histogram-crown');
      crown.innerHTML = CROWN_SVG;
      crown.setAttribute('aria-label', 'Top score');
      who.append(crown);
    }
    who.append(avatar, name);

    const count = createElement(
      'p',
      'histogram-count',
      group.players === 1 ? '1 player' : `${group.players} players`
    );

    const bar = createElement('div', 'histogram-bar');
    bar.append(
      createElement('span', 'histogram-moves', String(group.moves)),
      createElement('span', 'histogram-unit', swipesLabel(group.moves, false))
    );

    column.append(who, count, bar);
    histogram.append(column);

    growUp(bar, 120 + index * 70);
    riseIn(who, 220 + index * 70);
    if (names.length > 1) {
      cyclers.push({ initial, name, names });
    }
  });

  cycleNames(cyclers, isLive);
  return histogram;
}

type NameCycler = {
  initial: HTMLElement;
  name: HTMLElement;
  names: readonly string[];
};

// Every column switches to its next player together, on one shared clock.
// Each tick is scheduled from the start time (not the previous tick), so
// the columns can't drift apart; after a pause (e.g. a hidden tab) they all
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

function createRanking(entries: readonly LeaderboardEntry[]): HTMLElement {
  const list = createElement('ol', 'ranking');
  entries.forEach((entry, index) => {
    const row = createElement('li', 'ranking-row');
    row.classList.toggle('is-player', entry.isCurrentPlayer);
    row.append(
      createElement('span', 'ranking-rank', String(entry.rank)),
      createAvatar(entry.username, 'avatar is-soft'),
      createElement('span', 'ranking-name', entry.username),
      createElement('span', 'ranking-moves', swipesLabel(entry.moves))
    );
    list.append(row);
    riseIn(row, 300 + index * 40);
  });
  return list;
}

// The player's own rank, always visible at the bottom of the screen.
function renderFooter(
  footer: HTMLElement,
  player: LeaderboardStanding | null | undefined,
  totalPlayers: number,
  message?: string
): void {
  const detail = createElement('div', 'your-rank-detail');
  detail.append(createElement('p', 'your-rank-title', 'Your rank'));

  if (player) {
    // At least "Top 1%", so the best player never reads "Top 0%".
    const topPercent = Math.max(
      1,
      Math.ceil((player.rank / Math.max(1, totalPlayers)) * 100)
    );
    detail.append(
      createElement(
        'p',
        'your-rank-sub',
        `Top ${topPercent}% · of ${totalPlayers} ${totalPlayers === 1 ? 'player' : 'players'}`
      )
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

function createAvatar(username: string, className: string): HTMLElement {
  const avatar = createElement('span', className, getInitial(username));
  avatar.setAttribute('aria-hidden', 'true');
  return avatar;
}

/** The first letter or digit of a name, upper-cased ("?" if none). */
function getInitial(username: string): string {
  return (/[a-z0-9]/i.exec(username)?.[0] ?? '?').toUpperCase();
}

function swipesLabel(moves: number, withNumber = true): string {
  const unit = moves === 1 ? 'swipe' : 'swipes';
  return withNumber ? `${moves} ${unit}` : unit;
}
