import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type {
  LeaderboardMode,
  SubmitLeaderboardScoreResponse,
} from '../../src/shared/api.ts';
import {
  getLeaderboardKey,
  getUsernamesKey,
  readLeaderboard,
  type LeaderboardStore,
} from '../../src/shared/leaderboard.ts';

// In-memory copy of `/api/leaderboard` for local runs. Scores reset when the
// dev server restarts and never touch Reddit or Redis. Reads go through the
// same readLeaderboard as the server, against a tiny in-memory "Redis".

const LOCAL_USER_ID = 't2_local';
const LOCAL_USERNAME = 'you (local)';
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
        ? members.slice(start, stop + 1)
        : members.filter(({ score }) => score >= start && score <= stop);
    return limit
      ? inRange.slice(limit.offset, limit.offset + limit.count)
      : inRange;
  },
  async zRank(key, member) {
    const index = sortedMembers(key).findIndex((m) => m.member === member);
    return index === -1 ? undefined : index;
  },
  async zCard(key) {
    return sortedSets.get(key)?.size ?? 0;
  },
  async zScore(key, member) {
    return sortedSets.get(key)?.get(member);
  },
  async hMGet(key, fields) {
    const hash = hashes.get(key);
    return fields.map((field) => hash?.get(field) ?? null);
  },
};

export function localLeaderboardApi(): Plugin {
  return {
    name: 'local-leaderboard-api',
    configureServer(server) {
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

    const scores = getScores(day, body.mode);
    const previousBest = scores.get(LOCAL_USER_ID);
    const isPersonalBest =
      previousBest === undefined || body.moves < previousBest;
    if (isPersonalBest) {
      scores.set(LOCAL_USER_ID, body.moves);
    }
    const response: SubmitLeaderboardScoreResponse = {
      ...(await read(day, body.mode, playerId)),
      bestScore: isPersonalBest ? body.moves : (previousBest ?? body.moves),
      isPersonalBest,
    };
    return sendJson(res, 200, response);
  }

  sendJson(res, 405, { status: 'error', message: 'Method not allowed' });
}

function getScores(day: string, mode: LeaderboardMode): Map<string, number> {
  const key = getLeaderboardKey(day, mode);
  let scores = sortedSets.get(key);
  if (!scores) {
    // Fake players with plenty of tied scores, so the histogram and its
    // cycling names have something to show.
    const base = mode === 'standard' ? 6 : 12;
    scores = new Map(
      SEED_NAMES.map((_, index) => [
        `t2_seed_${index}`,
        // Groups of 1, 2, 3, ... players per score.
        base + Math.floor((Math.sqrt(8 * index + 1) - 1) / 2),
      ])
    );
    sortedSets.set(key, scores);
    hashes.set(
      getUsernamesKey(key),
      new Map([
        [LOCAL_USER_ID, LOCAL_USERNAME],
        ...SEED_NAMES.map((name, index): [string, string] => [
          `t2_seed_${index}`,
          name,
        ]),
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
