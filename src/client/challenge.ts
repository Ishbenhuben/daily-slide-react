import { getShareData } from '@devvit/web/client';
import { decodeChallenge, type Challenge } from '../shared/challenge';

export type { Challenge } from '../shared/challenge';

/**
 * The challenge this post was opened with, if any, for the given puzzle day
 * (a link to another day's post doesn't count).
 */
export function getChallenge(day: string): Challenge | undefined {
  const challenge = decodeChallenge(readShareData());
  return challenge?.day === day ? challenge : undefined;
}

function readShareData(): string | undefined {
  try {
    return getShareData();
  } catch {
    // Not running on Reddit.
    return undefined;
  }
}

/** e.g. "u/name solved Standard in 11 swipes. Can you beat it?" */
export function describeChallenge({
  username,
  mode,
  moves,
}: Challenge): string {
  const modeLabel = mode === 'standard' ? 'Standard' : 'Challenge';
  return `u/${username} solved ${modeLabel} in ${swipesLabel(moves)}. Can you beat it?`;
}

/** How the player's own score compares, once they have one. */
export function describeChallengeResult(
  { username, moves }: Challenge,
  playerMoves: number
): string {
  if (playerMoves < moves) {
    return `You beat u/${username}'s ${swipesLabel(moves)}!`;
  }
  if (playerMoves === moves) {
    return `You tied u/${username} at ${swipesLabel(moves)}`;
  }
  return `u/${username} still leads with ${swipesLabel(moves)}`;
}

function swipesLabel(moves: number): string {
  return `${moves} ${moves === 1 ? 'swipe' : 'swipes'}`;
}
