import type { LevelParResponse, LeaderboardMode } from '../../shared/api';

export class ParManager {
  async getPar(mode: LeaderboardMode): Promise<number> {
    const response = await fetch(`/api/par?mode=${mode}`);
    if (!response.ok) {
      throw new Error(`Par request failed (${response.status})`);
    }

    const result: unknown = await response.json();
    if (!isLevelParResponse(result, mode)) {
      throw new Error('Par request returned an invalid response');
    }

    return result.par;
  }
}

function isLevelParResponse(
  value: unknown,
  mode: LeaderboardMode
): value is LevelParResponse {
  return (
    isRecord(value) &&
    typeof value.day === 'string' &&
    value.mode === mode &&
    typeof value.par === 'number' &&
    Number.isSafeInteger(value.par) &&
    value.par > 0
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
