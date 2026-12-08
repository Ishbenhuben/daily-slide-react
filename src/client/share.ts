import { context, showShareSheet } from '@devvit/web/client';
import type { LeaderboardMode, LeaderboardStanding } from '../shared/api';
import { encodeChallenge } from '../shared/challenge';

const MODE_LABELS: Record<LeaderboardMode, string> = {
  standard: 'Standard',
  challenge: 'Challenge',
};

export type ShareDetails = {
  /** Days since launch; below 1 is left out. */
  puzzleNumber: number;
  /** Puzzle day (YYYY-MM-DD). */
  day: string;
  mode: LeaderboardMode;
  player: LeaderboardStanding;
  totalPlayers: number;
  /**
   * A link that opens the post with the score as a challenge (from the
   * server). Without one, the copied text links to the plain post.
   */
  challengeLink?: string | undefined;
};

/**
 * A short, Wordle-style summary to paste into a comment or a chat, e.g.
 *
 *   Twistie #62 · Standard
 *   🔀 11 swipes
 *   📊 Better than 47% of players
 *   https://www.reddit.com/r/twistie/comments/abc123
 */
export function buildShareText(
  { puzzleNumber, mode, player, totalPlayers, challengeLink }: ShareDetails,
  withLink = true
): string {
  const title = puzzleNumber >= 1 ? `Twistie #${puzzleNumber}` : 'Twistie';
  const swipes = `${player.moves} ${player.moves === 1 ? 'swipe' : 'swipes'}`;
  return [
    `${title} · ${MODE_LABELS[mode]}`,
    `🔀 ${swipes}`,
    describeStanding(player, totalPlayers),
    withLink ? (challengeLink ?? getPostUrl()) : undefined,
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export type ShareOutcome = 'shared' | 'copied' | 'failed';

/**
 * Shares the player's result. In the Reddit apps that's the phone's share
 * sheet, with a link to this post carrying the score as a challenge. On the
 * web it copies the text with the challenge link (made by the server), which
 * pastes cleanly into a comment; Devvit's sheet may only copy the bare link
 * there.
 */
export async function shareResult(
  details: ShareDetails
): Promise<ShareOutcome> {
  if (isNativeApp()) {
    await copyToClipboard(buildShareText(details));
    try {
      await showShareSheet({
        title: 'Twistie',
        // The sheet adds the post link itself.
        text: buildShareText(details, false),
        data: encodeChallenge({
          username: details.player.username,
          mode: details.mode,
          moves: details.player.moves,
          day: details.day,
        }),
      });
      return 'shared';
    } catch (error: unknown) {
      console.error('Share sheet failed, copying instead:', error);
    }
  }
  return (await copyToClipboard(buildShareText(details))) ? 'copied' : 'failed';
}

/** Running inside the Reddit Android or iOS app (not a browser). */
export function isNativeApp(): boolean {
  try {
    return context.client !== undefined;
  } catch {
    return false;
  }
}

/**
 * The share of everyone else who did worse, rounded down (so 100 only when
 * nobody did as well). Undefined while the player is the only one.
 */
export function getBetterThanPercent(
  player: LeaderboardStanding,
  totalPlayers: number
): number | undefined {
  const others = totalPlayers - 1;
  return others < 1
    ? undefined
    : Math.floor((player.playersBehind / others) * 100);
}

function describeStanding(
  player: LeaderboardStanding,
  totalPlayers: number
): string {
  const percent = getBetterThanPercent(player, totalPlayers);
  if (percent === undefined) {
    return '📊 First to finish today';
  }
  if (player.rank === 1) {
    return '👑 Top score today';
  }
  return `📊 Better than ${percent}% of players`;
}

/**
 * A link to today's post, so whoever sees the result can play it too.
 * Only available on Reddit; the local dev server has no post.
 */
function getPostUrl(): string | undefined {
  try {
    const { postId, subredditName } = context;
    if (!postId) {
      return undefined;
    }
    const id = postId.replace(/^t3_/, '');
    // Reddit resolves /comments/<id> without the subreddit, too.
    return subredditName
      ? `https://www.reddit.com/r/${subredditName}/comments/${id}`
      : `https://www.reddit.com/comments/${id}`;
  } catch {
    // No Devvit context (e.g. the local dev server).
    return undefined;
  }
}

/** Copies text, falling back to a hidden textarea where the API is blocked. */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    try {
      // Deprecated, but still the only option where the async API is denied.
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
    }
  }
}
