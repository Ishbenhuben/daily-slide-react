let audioContext: AudioContext | undefined;

export const getAudioContext = (): AudioContext | undefined => {
  if (!audioContext && typeof AudioContext !== 'undefined') {
    audioContext = new AudioContext();
  }
  return audioContext;
};

// Browsers keep audio suspended until a user gesture; call from pointerdown.
export const unlockAudio = (): void => {
  const context = getAudioContext();
  if (context?.state === 'suspended') {
    void context.resume();
  }
};
