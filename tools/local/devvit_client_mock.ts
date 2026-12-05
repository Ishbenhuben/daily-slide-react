// Stand-in for `@devvit/web/client` when running the client locally with
// `npm run dev:local`. Only the exports the client uses are mocked.
// URL params:
// - `?date=YYYY-MM-DD` plays a specific day's puzzle.
// - `?devvitshare={"userData":"..."}` is what shared links carry (copied
//   links from the local Share button use it), read back by getShareData.
// - `?challenge=<json>` is a shorthand for the same userData, e.g.
//   {"v":1,"u":"speedy_snoo","m":"standard","s":5,"d":"2026-12-06"}.
// - `?app=ios` (or `android`) acts like the Reddit app, so Share opens the
//   (mock) share sheet instead of copying.

const params = new URLSearchParams(window.location.search);
const puzzleDate = params.get('date') ?? undefined;
const app = params.get('app')?.toUpperCase();

export const context = {
  postData: puzzleDate === undefined ? undefined : { puzzleDate },
  // A stand-in post, so shared links have something to point at.
  postId: 't3_localpost',
  subredditName: 'twistie_local',
  client:
    app === 'IOS' || app === 'ANDROID'
      ? { name: app, version: { yyyy: 2026, release: 12 } }
      : undefined,
};

export function getShareData(): string | undefined {
  const share = params.get('devvitshare');
  if (share) {
    try {
      const parsed: unknown = JSON.parse(share);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'userData' in parsed &&
        typeof parsed.userData === 'string'
      ) {
        return parsed.userData;
      }
    } catch {
      // Ignore a malformed param, like Reddit would.
    }
  }
  return params.get('challenge') ?? undefined;
}

// Reddit opens the phone's share sheet; locally, log what it would share.
export async function showShareSheet(options: {
  title?: string;
  text?: string;
  data?: string;
}): Promise<void> {
  console.info('[mock share sheet]', JSON.stringify(options));
  showToast('Share sheet opened (mock)');
}

// Reddit shows toasts in its own UI; locally, show a simple DOM toast.
export function showToast(text: string | { text: string }): void {
  const message = typeof text === 'string' ? text : text.text;
  const toast = document.createElement('div');
  toast.textContent = message;
  toast.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
    'padding:10px 16px;border-radius:999px;background:#1c1c1c;color:#fff;' +
    'font:500 14px Rubik,sans-serif;z-index:10;pointer-events:none;';
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2000);
}

export function requestExpandedMode(_event: Event, entry: string): void {
  window.location.assign(`/${entry}.html${window.location.search}`);
}
