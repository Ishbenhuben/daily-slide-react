import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type {
  LeaderboardMode,
  SubmitLeaderboardScoreResponse,
} from '../../src/shared/api.ts';
import {
  createChallengeLink,
  getLeaderboardKey,
  getUsernamesKey,
  readLeaderboard,
  saveScore,
  type LeaderboardStore,
} from '../../src/shared/leaderboard.ts';

// In-memory copy of `/api/leaderboard` for local runs. Scores reset when the
// dev server restarts and never touch Reddit or Redis. Reads go through the
// same readLeaderboard as the server, against a tiny in-memory "Redis".

const LOCAL_USER_ID = 't2_local';
// A valid Reddit-style name, so shared challenges round-trip locally.
const LOCAL_USERNAME = 'you_local';
const SEED_NAMES = [
  'snoo',
  'twistfan',
  'rowslider',
  'colmaster',
  'tilewiz',
  'gridlock',
  'swipequeen',
  'cubeling',
  'shiftkey',
  'wraparound',
  'hueshifter',
  'a_really_long_reddit_username',
  'tilt',
  'pixelpush',
  'slidewell',
  'loopdeloop',
  'colorblock',
  'rubikish',
  'dailygrinder',
  'moveminder',
  'edgewrap',
  'quadrant',
  'patternpal',
  'boardgamer',
  'zenslider',
  'quickfingers',
  'tidytiles',
  'snapback',
  'midnightmover',
  'earlybird',
  'latecomer',
  'lucky7',
  'tryhard',
  'casualcarl',
  'puzzlepanda',
  'gridiron',
  'swirly',
  'hexless',
  'flipflop',
  'onemore',
];

// Players per score, from the seeded best score down.
const SEED_DISTRIBUTION = [1, 2, 4, 7, 11, 14, 12, 9, 6, 4, 2, 1, 0, 1];

// Names repeat with a number once the list runs out (snoo, snoo2, ...).
function seedName(index: number): string {
  const name = SEED_NAMES[index % SEED_NAMES.length] ?? 'redditor';
  const round = Math.floor(index / SEED_NAMES.length);
  return round === 0 ? name : `${name}${round + 1}`;
}

const sortedSets = new Map<string, Map<string, number>>();
const hashes = new Map<string, Map<string, string>>();

const sortedMembers = (key: string): { member: string; score: number }[] =>
  [...(sortedSets.get(key) ?? new Map<string, number>())]
    .map(([member, score]) => ({ member, score }))
    .sort((a, b) => a.score - b.score || (a.member < b.member ? -1 : 1));

const store: LeaderboardStore = {
  async zRange(key, start, stop, { by, limit }) {
    const members = sortedMembers(key);
    const inRange =
      by === 'rank'
        ? // Like Redis, a negative stop counts from the end (-1 = last).
          members.slice(start, stop < 0 ? members.length + stop + 1 : stop + 1)
        : members.filter(({ score }) => score >= start && score <= stop);
    return limit
      ? inRange.slice(limit.offset, limit.offset + limit.count)
      : inRange;
  },
  async zCard(key) {
    return sortedSets.get(key)?.size ?? 0;
  },
  async zScore(key, member) {
    return sortedSets.get(key)?.get(member);
  },
  async zAdd(key, ...members) {
    const set = sortedSets.get(key) ?? new Map<string, number>();
    sortedSets.set(key, set);
    let added = 0;
    for (const { member, score } of members) {
      added += set.has(member) ? 0 : 1;
      set.set(member, score);
    }
    return added;
  },
  async hMGet(key, fields) {
    const hash = hashes.get(key);
    return fields.map((field) => hash?.get(field) ?? null);
  },
  async hGetAll(key) {
    return Object.fromEntries(hashes.get(key) ?? []);
  },
  async hSet(key, fieldValues) {
    const hash = getHash(key);
    const entries = Object.entries(fieldValues);
    for (const [field, value] of entries) {
      hash.set(field, value);
    }
    return entries.length;
  },
  async hIncrBy(key, field, value) {
    const hash = getHash(key);
    const next = Number(hash.get(field) ?? 0) + value;
    hash.set(field, String(next));
    return next;
  },
  async expire() {},
};

function getHash(key: string): Map<string, string> {
  const hash = hashes.get(key) ?? new Map<string, string>();
  hashes.set(key, hash);
  return hash;
}

export function localLeaderboardApi(): Plugin {
  return {
    name: 'local-leaderboard-api',
    configureServer(server) {
      server.middlewares.use('/api/share-link', (req, res) => {
        void handleShareLink(req, res).catch((error: unknown) => {
          console.error('Local share link mock failed:', error);
          sendJson(res, 500, { status: 'error', message: 'Mock failure' });
        });
      });
      server.middlewares.use('/api/leaderboard', (req, res) => {
        void handle(req, res).catch((error: unknown) => {
          console.error('Local leaderboard mock failed:', error);
          sendJson(res, 500, { status: 'error', message: 'Mock failure' });
        });
      });
    },
  };
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const day = getDay(req);
  const playerId = isSignedOut(req) ? undefined : LOCAL_USER_ID;
  if (req.method === 'GET') {
    const mode = new URL(req.url ?? '', 'http://local').searchParams.get(
      'mode'
    );
    if (!isMode(mode)) {
      return sendJson(res, 400, { status: 'error', message: 'Invalid mode' });
    }
    return sendJson(res, 200, await read(day, mode, playerId));
  }

  if (req.method === 'POST') {
    if (!playerId) {
      return sendJson(res, 401, {
        status: 'error',
        message: 'Sign in to submit a leaderboard score',
      });
    }
    const body: unknown = JSON.parse(await readBody(req));
    if (
      typeof body !== 'object' ||
      body === null ||
      !('mode' in body) ||
      !('moves' in body) ||
      !isMode(body.mode) ||
      typeof body.moves !== 'number' ||
      !Number.isSafeInteger(body.moves) ||
      body.moves < 1
    ) {
      return sendJson(res, 400, { status: 'error', message: 'Invalid score' });
    }

    getScores(day, body.mode);
    const saved = await saveScore(
      store,
      day,
      body.mode,
      playerId,
      LOCAL_USERNAME,
      body.moves
    );
    const response: SubmitLeaderboardScoreResponse = {
      ...(await read(day, body.mode, playerId)),
      ...saved,
    };
    return sendJson(res, 200, response);
  }

  sendJson(res, 405, { status: 'error', message: 'Method not allowed' });
}

// Like the server, but links back to the local game (no Reddit post, no
// shortening), so opening the link exercises the challenge locally.
async function handleShareLink(req: IncomingMessage, res: ServerResponse) {
  if (isSignedOut(req)) {
    return sendJson(res, 401, { status: 'error', message: 'Sign in to share' });
  }
  const body: unknown = JSON.parse(await readBody(req));
  const mode =
    typeof body === 'object' && body !== null && 'mode' in body
      ? body.mode
      : undefined;
  if (!isMode(mode)) {
    return sendJson(res, 400, { status: 'error', message: 'Invalid mode' });
  }
  const day = getDay(req);
  const origin = req.headers.referer
    ? new URL(req.headers.referer).origin
    : 'http://localhost:5173';
  const url = await createChallengeLink(
    store,
    day,
    mode,
    LOCAL_USER_ID,
    `${origin}/game.html?date=${day}`
  );
  if (!url) {
    return sendJson(res, 404, { status: 'error', message: 'No score yet' });
  }
  sendJson(res, 200, { url });
}

function getScores(day: string, mode: LeaderboardMode): Map<string, number> {
  const key = getLeaderboardKey(day, mode);
  let scores = sortedSets.get(key);
  if (!scores) {
    // Fake players spread like a real day: a bell of tied scores, a gap
    // and a straggler. Only the scores are seeded; the per-score counts get
    // rebuilt from them on the first read, as they would for older data.
    const base = mode === 'standard' ? 6 : 12;
    const seeds = SEED_DISTRIBUTION.flatMap((players, offset) =>
      Array.from({ length: players }, () => base + offset)
    ).map((moves, index) => ({
      id: `t2_seed_${index}`,
      name: seedName(index),
      moves,
    }));
    scores = new Map(seeds.map(({ id, moves }) => [id, moves]));
    sortedSets.set(key, scores);
    hashes.set(
      getUsernamesKey(key),
      new Map([
        [LOCAL_USER_ID, LOCAL_USERNAME],
        ...seeds.map(({ id, name }): [string, string] => [id, name]),
      ])
    );
  }
  return scores;
}

function read(
  day: string,
  mode: LeaderboardMode,
  playerId: string | undefined
) {
  getScores(day, mode);
  return readLeaderboard(store, day, mode, playerId);
}

// The client doesn't send these, so they're read from the page URL.
function getPageParam(req: IncomingMessage, name: string): string | null {
  const referer = req.headers.referer;
  return referer ? new URL(referer).searchParams.get(name) : null;
}

/** `?signedOut=1` plays as a logged-out visitor: submits get a 401. */
function isSignedOut(req: IncomingMessage): boolean {
  return getPageParam(req, 'signedOut') === '1';
}

// `?date=YYYY-MM-DD` picks the puzzle day.
function getDay(req: IncomingMessage): string {
  const date = getPageParam(req, 'date');
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : new Date().toISOString().slice(0, 10);
}

function isMode(value: unknown): value is LeaderboardMode {
  return value === 'standard' || value === 'challenge';
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => (data += chunk.toString()));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}
