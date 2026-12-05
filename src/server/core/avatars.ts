import { redis, reddit } from '@devvit/web/server';
import type { LeaderboardResponse } from '../../shared/api';

// '' is cached for users without a snoovatar, so they aren't looked up again.
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const MISSING_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 1500;
// Uncached names past this wait for a later load, to keep the response fast.
const MAX_FETCHES = 25;

function getAvatarKey(username: string): string {
  return `avatar:v1:${username.toLowerCase()}`;
}

/** Adds each shown player's snoovatar URL; never fails the leaderboard. */
export async function withAvatars<T extends LeaderboardResponse>(
  response: T
): Promise<T> {
  try {
    const avatars = await getAvatars(namesIn(response));
    return { ...response, avatars };
  } catch (error) {
    console.error('Avatar lookup failed:', error);
    return response;
  }
}

function namesIn(response: LeaderboardResponse): string[] {
  const names = response.scoreGroups.flatMap(({ usernames }) => usernames);
  if (response.player) {
    names.unshift(response.player.username);
  }
  return [...new Set(names)].filter((name) => /^[\w-]{3,20}$/.test(name));
}

async function getAvatars(names: string[]): Promise<Record<string, string>> {
  if (names.length === 0) {
    return {};
  }
  const cached = await redis.mGet(names.map(getAvatarKey));
  const avatars: Record<string, string> = {};
  const misses: string[] = [];
  names.forEach((name, index) => {
    const url = cached[index];
    if (url === null || url === undefined) {
      misses.push(name);
    } else if (url) {
      avatars[name] = url;
    }
  });

  await Promise.all(
    misses.slice(0, MAX_FETCHES).map(async (name) => {
      const url = await fetchSnoovatar(name);
      if (url === undefined) {
        return;
      }
      if (url) {
        avatars[name] = url;
      }
      await redis.set(getAvatarKey(name), url, {
        expiration: new Date(
          Date.now() + (url ? FOUND_TTL_MS : MISSING_TTL_MS)
        ),
      });
    })
  );
  return avatars;
}

/** The URL, '' when the user has none, or undefined if the lookup failed. */
async function fetchSnoovatar(username: string): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), FETCH_TIMEOUT_MS);
    });
    const url = await Promise.race([
      reddit.getSnoovatarUrl(username).then((found) => found ?? ''),
      timeout,
    ]);
    return url === undefined || url === '' || url.startsWith('https://')
      ? url
      : '';
  } catch {
    // Deleted or suspended accounts throw; treat them as having no avatar.
    return '';
  } finally {
    clearTimeout(timer);
  }
}
