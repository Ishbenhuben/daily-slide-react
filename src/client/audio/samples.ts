import { getAudioContext } from './context';

type SampleName = 'lockClick' | 'pop' | 'button' | 'success';
const SAMPLE_NAMES: readonly SampleName[] = [
  'lockClick',
  'pop',
  'button',
  'success',
];

const SAMPLE_URLS: Record<SampleName, string> = {
  lockClick: new URL('../assets/sfx/lock_click.wav', import.meta.url).href,
  pop: new URL('../assets/sfx/click_basic.wav', import.meta.url).href,
  button: new URL('../assets/sfx/button.wav', import.meta.url).href,
  success: new URL('../assets/sfx/success.wav', import.meta.url).href,
};

// Brings each file's peak loudness (loudest 50 ms, RMS) down to the quietest,
// click_basic.wav at -26.3 dB. Re-measure when a file changes.
const SAMPLE_GAIN_DB: Record<SampleName, number> = {
  lockClick: -8.9,
  pop: 0,
  button: -7.1,
  success: -3.9,
};

const BUTTON_PITCH = 1.15;
// Semitones per wave step: a major pentatonic run starting a fifth down.
const POP_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const POP_START_SEMITONES = -7;

const buffers = new Map<SampleName, AudioBuffer>();
let loading = false;

export const preloadSounds = (): void => {
  const context = getAudioContext();
  if (!context || loading) {
    return;
  }
  loading = true;
  for (const name of SAMPLE_NAMES) {
    fetch(SAMPLE_URLS[name])
      .then((response) => response.arrayBuffer())
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        buffers.set(name, buffer);
      })
      .catch(() => {
        loading = false;
      });
  }
};

const playSample = (name: SampleName, rate = 1, delayMs = 0): void => {
  const context = getAudioContext();
  const buffer = buffers.get(name);
  if (!context || !buffer) {
    return;
  }
  if (context.state === 'suspended') {
    void context.resume().then(() => playSample(name, rate, delayMs));
    return;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const gain = context.createGain();
  gain.gain.value = 10 ** (SAMPLE_GAIN_DB[name] / 20);
  source.connect(gain).connect(context.destination);
  source.start(context.currentTime + delayMs / 1000);
};

export const playLockClick = (): void => playSample('lockClick');

export const playButton = (): void => playSample('button', BUTTON_PITCH);

export const playSuccess = (delayMs: number): void =>
  playSample('success', 1, delayMs);

// One rising pop per wave step, scheduled on the audio clock.
export const playPopRun = (stepCount: number, stepMs: number): void => {
  for (let step = 0; step < stepCount; step += 1) {
    const octaves = Math.floor(step / POP_SCALE.length);
    const semitones =
      POP_START_SEMITONES +
      (POP_SCALE[step % POP_SCALE.length] ?? 0) +
      24 * octaves;
    playSample('pop', 2 ** (semitones / 12), step * stepMs);
  }
};
