import { normalizeVector, type SoundTheme } from '../engine/voiceProfile';

export type ChimeKind = 'wake' | 'success' | 'reject';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Synthesizes crisp, zero-dependency Jarvis UI chimes via Web Audio API.
 */
export function playAssistantChime(
  kind: ChimeKind,
  theme: SoundTheme,
  volume = 0.85
): void {
  if (theme === 'silent' || volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const gainLevel = Math.min(0.28, Math.max(0.02, volume * 0.22));

  const playTone = (
    freqStart: number,
    freqEnd: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = 'sine'
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now + startOffset);
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOffset + duration);

    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(gainLevel, now + startOffset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.02);
  };

  if (theme === 'minimal') {
    if (kind === 'wake') {
      playTone(620, 740, 0, 0.12, 'sine');
    } else if (kind === 'success') {
      playTone(780, 880, 0, 0.14, 'sine');
    } else {
      playTone(280, 220, 0, 0.18, 'triangle');
    }
    return;
  }

  // Jarvis Sci-Fi harmonic tones
  if (kind === 'wake') {
    playTone(520, 780, 0, 0.11, 'sine');
    playTone(780, 1040, 0.09, 0.15, 'triangle');
  } else if (kind === 'success') {
    playTone(660, 880, 0, 0.1, 'sine');
    playTone(990, 1320, 0.08, 0.16, 'sine');
  } else {
    playTone(320, 240, 0, 0.14, 'sawtooth');
    playTone(240, 180, 0.15, 0.18, 'sawtooth');
  }
}

/**
 * Records a short real microphone sample via Web Audio API and computes a normalized
 * 16-band spectral energy vector (voiceprint fingerprint) while streaming live audio level.
 */
export async function captureMicrophoneVoiceVector(
  durationMs = 2400,
  onLevel?: (level0to1: number) => void
): Promise<number[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is not available in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const ctx = getAudioContext();
  if (!ctx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.7;
  source.connect(analyser);

  const freqBins = new Uint8Array(analyser.frequencyBinCount);
  const logBandSums = new Array<number>(20).fill(0);
  let activeFrames = 0;
  let peakLevel = 0;

  return new Promise<number[]>((resolve, reject) => {
    const startTime = performance.now();
    let rafId = 0;

    const sampleFrame = () => {
      analyser.getByteFrequencyData(freqBins);

      // Focus on human speech spectrum (bins 2..102 -> ~180Hz to ~4.7kHz)
      const startBin = 2;
      const binsPerBand = 5;
      const frameBands = new Array<number>(20).fill(0);
      let frameEnergy = 0;

      for (let b = 0; b < 20; b++) {
        let bandVal = 0;
        for (let k = 0; k < binsPerBand; k++) {
          bandVal += freqBins[startBin + b * binsPerBand + k] ?? 0;
        }
        const avgBand = bandVal / (binsPerBand * 255);
        frameBands[b] = avgBand;
        frameEnergy += avgBand;
      }

      const normalizedLevel = Math.min(1, (frameEnergy / 20) * 2.4);
      if (normalizedLevel > peakLevel) peakLevel = normalizedLevel;

      // Only accumulate frames with genuine speech energy above ambient room floor
      if (normalizedLevel > 0.085) {
        activeFrames++;
        for (let b = 0; b < 20; b++) {
          logBandSums[b] += Math.log(frameBands[b] + 1e-4);
        }
      }
      onLevel?.(normalizedLevel);

      if (performance.now() - startTime >= durationMs) {
        cancelAnimationFrame(rafId);
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        onLevel?.(0);

        if (activeFrames < 8 || peakLevel < 0.14) {
          reject(new Error('Koi clear voice nahi suni (0%). Mic ke paas clear bolkar dobara try karein.'));
          return;
        }

        // Convert averaged log-spectrum into 16 zero-mean SIGNED DCT-II cepstral coefficients (c1..c16)
        // so silence/different speakers never collapse into a 90% positive-orthant cluster.
        const avgLog = logBandSums.map((s) => s / activeFrames);
        const cepstra = new Array<number>(16).fill(0);
        for (let c = 1; c <= 16; c++) {
          let sum = 0;
          for (let m = 0; m < 20; m++) {
            sum += avgLog[m] * Math.cos((Math.PI * c * (m + 0.5)) / 20);
          }
          // Sinusoidal liftering for vocal-tract formant sensitivity
          cepstra[c - 1] = sum * (1 + 8 * Math.sin((Math.PI * c) / 16));
        }

        resolve(normalizeVector(cepstra));
        return;
      }

      rafId = requestAnimationFrame(sampleFrame);
    };

    rafId = requestAnimationFrame(sampleFrame);
  });
}

/**
 * Opens a live Web Audio AnalyserNode stream on the browser microphone and invokes
 * `onFrequencyFrame` on every animation frame. Returns an idempotent stop/cleanup handle.
 */
export async function startLiveMicrophoneAnalyser(
  onFrequencyFrame: (freqBins: Uint8Array) => void
): Promise<() => void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone stream API is unavailable.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const ctx = getAudioContext();
  if (!ctx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Web Audio API is unavailable.');
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.65;
  source.connect(analyser);

  const freqBins = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(freqBins);
    onFrequencyFrame(freqBins);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    try {
      source.disconnect();
    } catch {
      // Ignore disconnect errors if node already torn down
    }
    stream.getTracks().forEach((t) => t.stop());
  };
}

