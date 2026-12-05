const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export function calculateStreak(
  completedDays: readonly string[],
  today: string
): { currentStreak: number; bestStreak: number } {
  const todayNumber = getUtcDayNumber(today);
  const completedDayNumbers = [
    ...new Set(completedDays.map(getUtcDayNumber)),
  ].sort((first, second) => first - second);

  let bestStreak = 0;
  let runningStreak = 0;
  let previousDay: number | undefined;

  for (const day of completedDayNumbers) {
    runningStreak =
      previousDay !== undefined && day === previousDay + 1
        ? runningStreak + 1
        : 1;
    bestStreak = Math.max(bestStreak, runningStreak);
    previousDay = day;
  }

  let currentStreak = 0;
  const latestCompletedDay =
    completedDayNumbers[completedDayNumbers.length - 1];
  if (
    latestCompletedDay !== undefined &&
    latestCompletedDay >= todayNumber - 1 &&
    latestCompletedDay <= todayNumber
  ) {
    let expectedDay = latestCompletedDay;
    for (let index = completedDayNumbers.length - 1; index >= 0; index -= 1) {
      if (completedDayNumbers[index] !== expectedDay) {
        break;
      }
      currentStreak += 1;
      expectedDay -= 1;
    }
  }

  return { currentStreak, bestStreak };
}

export function getUtcDayNumber(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Error(`Invalid UTC calendar date: ${day}`);
  }

  const timestamp = new Date(`${day}T00:00:00.000Z`).getTime();
  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== day
  ) {
    throw new Error(`Invalid UTC calendar date: ${day}`);
  }

  return Math.floor(timestamp / MILLISECONDS_PER_DAY);
}
