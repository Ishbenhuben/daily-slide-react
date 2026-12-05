import type { StreakResponse } from '../../shared/api';

export class StreakManager {
  async getStreak(): Promise<StreakResponse | undefined> {
    const response = await fetch('/api/streak');
    if (response.status === 401) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`Streak request failed (${response.status})`);
    }

    const result: unknown = await response.json();
    if (!isStreakResponse(result)) {
      throw new Error('Streak request returned an invalid response');
    }

    return result;
  }
}

function isStreakResponse(value: unknown): value is StreakResponse {
  return (
    isRecord(value) &&
    typeof value.currentStreak === 'number' &&
    Number.isSafeInteger(value.currentStreak) &&
    value.currentStreak >= 0 &&
    typeof value.bestStreak === 'number' &&
    Number.isSafeInteger(value.bestStreak) &&
    value.bestStreak >= value.currentStreak &&
    isUtcDate(value.today) &&
    Array.isArray(value.completedDaysThisWeek) &&
    value.completedDaysThisWeek.every(isUtcDate)
  );
}

function isUtcDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const timestamp = new Date(`${value}T00:00:00.000Z`).getTime();
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
