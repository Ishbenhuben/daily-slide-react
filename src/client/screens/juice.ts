// Small feedback animations ("juice") built on the Web Animations API.
// They animate the individual `scale`/`translate` properties so they layer on
// top of an element's own `transform` (board tiles use it for positioning).

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export function prefersReducedMotion(): boolean {
  return reducedMotion.matches;
}

function play(
  element: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions
): Animation | undefined {
  if (prefersReducedMotion()) {
    return undefined;
  }
  return element.animate(keyframes, options);
}

/** Quick grow-and-settle, e.g. when the swipe counter changes. */
export function bump(element: Element): void {
  play(element, [{ scale: '1' }, { scale: '1.18' }, { scale: '1' }], {
    duration: 220,
    easing: 'ease-out',
  });
}

/** Side-to-side "no" shake, e.g. when a disabled button is tapped. */
export function shake(element: Element): void {
  play(
    element,
    [
      { translate: '0' },
      { translate: '-6px' },
      { translate: '6px' },
      { translate: '-4px' },
      { translate: '3px' },
      { translate: '0' },
    ],
    { duration: 320, easing: 'ease-out' }
  );
}

/**
 * Quick colour swap with a slight dip, from `fromColor` to the element's
 * current background. `fill: backwards` holds the old colour until it starts.
 */
export function swapColor(
  element: Element,
  fromColor: string,
  delayMs: number
): Animation | undefined {
  const toColor = getComputedStyle(element).backgroundColor;
  return play(
    element,
    [
      { backgroundColor: fromColor, scale: '1' },
      { scale: '0.9', offset: 0.5 },
      { backgroundColor: toColor, scale: '1' },
    ],
    { duration: 220, delay: delayMs, easing: 'ease-in-out', fill: 'backwards' }
  );
}

/** Springy pop, e.g. a target card when it's matched. */
export function pulse(element: Element, delayMs = 0): void {
  play(
    element,
    [
      { scale: '1' },
      { scale: '1.08', offset: 0.35 },
      { scale: '0.98', offset: 0.7 },
      { scale: '1' },
    ],
    { duration: 420, delay: delayMs, easing: 'ease-out' }
  );
}

/** Grows in from nothing with a little overshoot, e.g. a check badge. */
export function popIn(element: Element, delayMs = 0): void {
  play(
    element,
    [
      { scale: '0', opacity: '0' },
      { scale: '1.25', opacity: '1', offset: 0.6 },
      { scale: '1', opacity: '1' },
    ],
    { duration: 360, delay: delayMs, easing: 'ease-out', fill: 'backwards' }
  );
}

export const LIFT_MS = 560;

/**
 * One smooth rise and fall with a slight swell, no rebound (e.g. the
 * target-card wave). Each half eases in and out, so it's a single hump.
 */
export function lift(element: Element, delayMs = 0): void {
  play(
    element,
    [
      { translate: '0 0', scale: '1', easing: 'ease-in-out' },
      { translate: '0 -12px', scale: '1.04', easing: 'ease-in-out' },
      { translate: '0 0', scale: '1' },
    ],
    { duration: LIFT_MS, delay: delayMs }
  );
}

/** Fades and rises into place, e.g. the end-game panel. */
export function reveal(element: Element): void {
  play(
    element,
    [
      { opacity: '0', translate: '0 12px', scale: '0.97' },
      { opacity: '1', translate: '0 0', scale: '1' },
    ],
    { duration: 280, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
  );
}

export const RIPPLE_STEP_MS = 45;
const RIPPLE_POP_MS = 300;

/**
 * A wave of tile pops: each tile starts `step` ripple steps after the
 * lowest-step tile.
 * Returns how long the whole wave takes, in milliseconds.
 */
export function ripple(
  tiles: readonly { tile: Element; step: number }[],
  popScale = 1.1
): number {
  if (prefersReducedMotion() || tiles.length === 0) {
    return 0;
  }

  const firstStep = Math.min(...tiles.map(({ step }) => step));
  let longestDelay = 0;
  for (const { tile, step } of tiles) {
    const delay = (step - firstStep) * RIPPLE_STEP_MS;
    longestDelay = Math.max(longestDelay, delay);
    tile.animate(
      [
        { scale: '1', filter: 'brightness(1)' },
        { scale: String(popScale), filter: 'brightness(1.15)', offset: 0.4 },
        { scale: '1', filter: 'brightness(1)' },
      ],
      { duration: RIPPLE_POP_MS, delay, easing: 'ease-out' }
    );
  }
  return longestDelay + RIPPLE_POP_MS;
}

/** Grows up from its bottom edge, e.g. a histogram bar. */
export function growUp(element: Element, delayMs = 0): void {
  play(element, [{ scale: '1 0' }, { scale: '1 1' }], {
    duration: 460,
    delay: delayMs,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    fill: 'backwards',
  });
}

/** Fades in while rising a little, e.g. a list row. */
export function riseIn(element: Element, delayMs = 0): void {
  play(
    element,
    [
      { opacity: '0', translate: '0 10px' },
      { opacity: '1', translate: '0 0' },
    ],
    {
      duration: 320,
      delay: delayMs,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      fill: 'backwards',
    }
  );
}

/**
 * A soft text crossfade: fades the elements' content out, runs update
 * (e.g. new text), then fades it back in. Opacity only, no movement.
 */
export function crossfadeText(
  elements: readonly Element[],
  update: () => void
): void {
  const fadeOuts = elements.map((element) =>
    play(element, [{ opacity: '1' }, { opacity: '0' }], {
      duration: 220,
      easing: 'ease-in-out',
      fill: 'forwards',
    })
  );
  const first = fadeOuts[0];
  if (!first) {
    update();
    return;
  }
  void first.finished.then(() => {
    update();
    for (const [index, element] of elements.entries()) {
      fadeOuts[index]?.cancel();
      play(element, [{ opacity: '0' }, { opacity: '1' }], {
        duration: 280,
        easing: 'ease-in-out',
      });
    }
  });
}

const SCREEN_TRANSITION_MS = 480;
const SCREEN_EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * Slides `next` up over `previous` (both screens in the same host), then
 * calls onDone. Returns false (and does nothing) under reduced motion.
 */
export function riseOver(
  next: Element,
  previous: Element,
  onDone: () => void
): boolean {
  const slide = play(next, [{ translate: '0 100%' }, { translate: '0 0' }], {
    duration: SCREEN_TRANSITION_MS,
    easing: SCREEN_EASING,
  });
  if (!slide) {
    return false;
  }
  play(
    previous,
    [
      { scale: '1', opacity: '1' },
      { scale: '0.94', opacity: '0.3' },
    ],
    { duration: SCREEN_TRANSITION_MS, easing: SCREEN_EASING, fill: 'forwards' }
  );
  void slide.finished.then(onDone, onDone);
  return true;
}
