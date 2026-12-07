import { getAudioContext } from './context';

// Drag speeds in tiles per second.
const START_SPEED = 7;
const FULL_SPEED = 17.5;
// A long window keeps the level steady; the short one lets it drop quickly.
const SPEED_WINDOW_MS = 70;
const SLOWDOWN_WINDOW_MS = 30;
const IDLE_MS = 30;

const MIN_FREQUENCY = 250;
const MAX_FREQUENCY = 900;
const MAX_GAIN = 0.3;
// setTargetAtTime time constants, in seconds.
const RISE_SMOOTHING = 0.06;
const FALL_SMOOTHING = 0.015;

type Sample = { time: number; x: number; y: number };

type SwishVoice = {
  setLevel: (level: number) => void;
  stop: () => void;
};

export type DragSwish = {
  start: (sample: Sample, cellStride: number) => void;
  // `step` is the movement along the drag axis since the last move.
  move: (sample: Sample, step: number) => void;
  stop: () => void;
};

let noiseBuffer: AudioBuffer | undefined;

const getNoise = (context: AudioContext): AudioBuffer => {
  if (!noiseBuffer) {
    const length = Math.floor(context.sampleRate * 2);
    noiseBuffer = context.createBuffer(1, length, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return noiseBuffer;
};

const startVoice = (): SwishVoice | undefined => {
  const context = getAudioContext();
  if (!context || context.state !== 'running') {
    return undefined;
  }
  const source = context.createBufferSource();
  source.buffer = getNoise(context);
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.2;
  filter.frequency.value = MIN_FREQUENCY;
  const gain = context.createGain();
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(context.destination);
  source.start();

  let currentLevel = 0;
  return {
    setLevel: (level) => {
      const now = context.currentTime;
      const smoothing = level < currentLevel ? FALL_SMOOTHING : RISE_SMOOTHING;
      currentLevel = level;
      filter.frequency.setTargetAtTime(
        MIN_FREQUENCY + (MAX_FREQUENCY - MIN_FREQUENCY) * level,
        now,
        smoothing
      );
      gain.gain.setTargetAtTime(MAX_GAIN * level, now, smoothing);
    },
    stop: () => {
      const now = context.currentTime;
      gain.gain.setTargetAtTime(0, now, FALL_SMOOTHING);
      source.stop(now + FALL_SMOOTHING * 6);
    },
  };
};

// 0..1: a ramp times a quarter sine between START_SPEED and FULL_SPEED.
const getLevel = (speed: number): number => {
  const t = Math.min(
    1,
    Math.max(0, (speed - START_SPEED) / (FULL_SPEED - START_SPEED))
  );
  return t * Math.sin((Math.PI / 2) * t);
};

// A filtered-noise swish whose pitch and volume follow drag speed.
export const createDragSwish = (): DragSwish => {
  let voice: SwishVoice | undefined;
  let idleTimer: number | undefined;
  let samples: Sample[] = [];
  let direction = 0;
  let cellStride = 1;

  const speedOver = (latest: Sample, windowMs: number): number => {
    const oldest =
      samples.find(({ time }) => time >= latest.time - windowMs) ?? latest;
    const elapsed = Math.max(latest.time - oldest.time, windowMs / 2);
    const distance = Math.hypot(latest.x - oldest.x, latest.y - oldest.y);
    return (distance * 1000) / elapsed / cellStride;
  };

  return {
    start: (sample, stride) => {
      samples = [sample];
      direction = 0;
      cellStride = stride;
    },
    move: (sample, step) => {
      samples = [...samples, sample].filter(
        ({ time }) => time >= sample.time - SPEED_WINDOW_MS
      );
      // Measure only from a turnaround so the old direction doesn't linger.
      if (Math.abs(step) >= 1) {
        if (direction !== 0 && Math.sign(step) !== direction) {
          samples = samples.slice(-2);
        }
        direction = Math.sign(step);
      }
      const speed = Math.min(
        speedOver(sample, SPEED_WINDOW_MS),
        speedOver(sample, SLOWDOWN_WINDOW_MS)
      );
      voice ??= startVoice();
      voice?.setLevel(getLevel(speed));
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => voice?.setLevel(0), IDLE_MS);
    },
    stop: () => {
      window.clearTimeout(idleTimer);
      voice?.stop();
      voice = undefined;
    },
  };
};
