export type WaveformMode = 'listening' | 'thinking';

export const DEFAULT_WAVEFORM_BAR_COUNT = 21;
const MIN_BAR_HEIGHT = 0.14;
const MAX_BAR_HEIGHT = 1.0;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts Web Audio AnalyserNode frequency bins (0..255) into a symmetric,
 * temporally smoothed array of normalized bar heights in [0.14, 1.0] focused
 * on the human speech spectrum (~150 Hz to ~4.5 kHz).
 */
export function computeWaveformBarsFromFrequency(
  freqBins: ArrayLike<number>,
  barCount = DEFAULT_WAVEFORM_BAR_COUNT,
  prevBars?: ReadonlyArray<number>
): number[] {
  const safeCount = Math.max(5, barCount);
  const halfCount = Math.ceil(safeCount / 2);
  const binLength = freqBins.length;

  // Focus on lower-to-mid speech frequencies (skip DC bin 0..1)
  const startBin = Math.min(2, Math.max(0, binLength - 1));
  const usableBins = Math.max(1, Math.min(binLength - startBin, 64));
  const binsPerBand = Math.max(1, Math.floor(usableBins / halfCount));

  const halfLevels = new Array<number>(halfCount).fill(MIN_BAR_HEIGHT);

  for (let band = 0; band < halfCount; band++) {
    let sum = 0;
    let count = 0;
    const bandStart = startBin + band * binsPerBand;
    const bandEnd = Math.min(binLength, bandStart + binsPerBand);

    for (let i = bandStart; i < bandEnd; i++) {
      sum += freqBins[i] ?? 0;
      count++;
    }

    const avg = count > 0 ? sum / (count * 255) : 0;
    // Slight center-emphasis taper so edge bars stay naturally lower than core speech formants
    const distanceFromCenter = band / Math.max(1, halfCount - 1);
    const taper = 1 - distanceFromCenter * 0.28;
    const boosted = Math.pow(clamp(avg * 1.85, 0, 1), 0.78) * taper;
    halfLevels[band] = clamp(MIN_BAR_HEIGHT + boosted * (MAX_BAR_HEIGHT - MIN_BAR_HEIGHT), MIN_BAR_HEIGHT, MAX_BAR_HEIGHT);
  }

  const mirrored = new Array<number>(safeCount);
  const centerIndex = Math.floor(safeCount / 2);

  for (let i = 0; i < safeCount; i++) {
    const dist = Math.abs(i - centerIndex);
    const target = halfLevels[Math.min(dist, halfCount - 1)] ?? MIN_BAR_HEIGHT;
    const previous = prevBars?.[i];

    if (typeof previous === 'number') {
      // Fast attack when speaking, smooth decay on pauses
      const alpha = target >= previous ? 0.62 : 0.26;
      mirrored[i] = clamp(previous + (target - previous) * alpha, MIN_BAR_HEIGHT, MAX_BAR_HEIGHT);
    } else {
      mirrored[i] = target;
    }
  }

  return mirrored;
}

/**
 * Generates an organic multi-harmonic speech-envelope waveform when live
 * microphone audio is unavailable (or a calmer pulse while Jarvis is thinking).
 */
export function computeAmbientListeningBars(
  timeMs: number,
  barCount = DEFAULT_WAVEFORM_BAR_COUNT,
  mode: WaveformMode = 'listening'
): number[] {
  const safeCount = Math.max(5, barCount);
  const center = (safeCount - 1) / 2;
  const t = timeMs / 1000;
  const bars = new Array<number>(safeCount);

  for (let i = 0; i < safeCount; i++) {
    const normDist = center > 0 ? Math.abs(i - center) / center : 0;
    const envelope = Math.cos(normDist * Math.PI * 0.5);

    if (mode === 'thinking') {
      const travel = (Math.sin(t * 4.2 - i * 0.45) + 1) * 0.5;
      const height = MIN_BAR_HEIGHT + travel * envelope * 0.42;
      bars[i] = clamp(height, MIN_BAR_HEIGHT, MAX_BAR_HEIGHT);
    } else {
      const waveA = (Math.sin(t * 6.4 + i * 0.58) + 1) * 0.5;
      const waveB = (Math.sin(t * 10.7 - i * 0.85) + 1) * 0.5;
      const cadence = 0.55 + 0.45 * Math.sin(t * 2.3);
      const raw = (waveA * 0.6 + waveB * 0.4) * cadence * envelope;
      bars[i] = clamp(MIN_BAR_HEIGHT + raw * 0.82, MIN_BAR_HEIGHT, MAX_BAR_HEIGHT);
    }
  }

  return bars;
}

/**
 * Computes overall normalized speech intensity [0..1] from waveform bar levels.
 */
export function computeWaveformIntensity(bars: ReadonlyArray<number>): number {
  if (bars.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const normalized = (bars[i] - MIN_BAR_HEIGHT) / (MAX_BAR_HEIGHT - MIN_BAR_HEIGHT);
    sum += clamp(normalized, 0, 1);
  }
  return clamp(sum / bars.length, 0, 1);
}
