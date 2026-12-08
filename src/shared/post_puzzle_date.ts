export function getPostPuzzleDate(puzzleDate: unknown): string | undefined {
  if (puzzleDate === undefined) {
    return undefined;
  }

  if (typeof puzzleDate !== 'string') {
    console.error('The current post has an invalid puzzleDate:', puzzleDate);
    return undefined;
  }

  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(puzzleDate.trim());
  if (!match) {
    console.error('The current post has an invalid puzzleDate:', puzzleDate);
    return undefined;
  }

  const [, year, month, day] = match;
  if (!year || !month || !day) {
    return undefined;
  }
  const normalizedDate =
    `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsedDate = new Date(`${normalizedDate}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== normalizedDate
  ) {
    console.error('The current post has an invalid puzzleDate:', puzzleDate);
    return undefined;
  }

  return normalizedDate;
}

export function formatPuzzleDate(puzzleDate: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${puzzleDate}T00:00:00.000Z`));
}

export function getPuzzleNumber(puzzleDate: string): number {
  const epochTime = new Date('2026-12-01T00:00:00.000Z').getTime();
  const puzzleTime = new Date(`${puzzleDate}T00:00:00.000Z`).getTime();
  const millisecondsPerDay = 24 * 60 * 60 * 1000;

  return Math.floor((puzzleTime - epochTime) / millisecondsPerDay) + 1;
}
