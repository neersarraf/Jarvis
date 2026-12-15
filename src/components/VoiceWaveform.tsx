import { useEffect, useRef, useState } from 'react';
import {
  computeAmbientListeningBars,
  computeWaveformBarsFromFrequency,
  computeWaveformIntensity,
  DEFAULT_WAVEFORM_BAR_COUNT,
  type WaveformMode,
} from '../engine/audioWaveform';
import { startLiveMicrophoneAnalyser } from '../services/soundEffects';

interface VoiceWaveformProps {
  mode: WaveformMode;
  connectLiveMic?: boolean;
  barCount?: number;
}

const SVG_HEIGHT = 36;
const BAR_WIDTH = 3.5;
const BAR_GAP = 6.5;

export function VoiceWaveform({
  mode,
  connectLiveMic = true,
  barCount = DEFAULT_WAVEFORM_BAR_COUNT,
}: VoiceWaveformProps) {
  const [bars, setBars] = useState<number[]>(() =>
    computeAmbientListeningBars(0, barCount, mode)
  );
  const [sourceKind, setSourceKind] = useState<'mic' | 'ambient'>('ambient');
  const prevBarsRef = useRef<number[]>(bars);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      const calm = computeAmbientListeningBars(250, barCount, 'thinking');
      prevBarsRef.current = calm;
      setBars(calm);
      setSourceKind('ambient');
      return;
    }

    let cancelled = false;
    let stopMic: (() => void) | null = null;
    let ambientRafId = 0;

    const startAmbientLoop = () => {
      setSourceKind('ambient');
      const tick = (now: number) => {
        if (cancelled) return;
        const next = computeAmbientListeningBars(now, barCount, mode);
        prevBarsRef.current = next;
        setBars(next);
        ambientRafId = requestAnimationFrame(tick);
      };
      ambientRafId = requestAnimationFrame(tick);
    };

    if (mode === 'listening' && connectLiveMic) {
      startLiveMicrophoneAnalyser((freqBins) => {
        if (cancelled) return;
        const next = computeWaveformBarsFromFrequency(freqBins, barCount, prevBarsRef.current);
        prevBarsRef.current = next;
        setBars(next);
      })
        .then((cleanup) => {
          if (cancelled) {
            cleanup();
            return;
          }
          stopMic = cleanup;
          setSourceKind('mic');
        })
        .catch(() => {
          if (!cancelled) {
            startAmbientLoop();
          }
        });
    } else {
      startAmbientLoop();
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(ambientRafId);
      stopMic?.();
    };
  }, [barCount, connectLiveMic, mode]);

  const intensityPct = Math.round(computeWaveformIntensity(bars) * 100);
  const totalWidth = barCount * BAR_WIDTH + (barCount - 1) * BAR_GAP;
  const centerIndex = (barCount - 1) / 2;

  return (
    <div
      data-testid="voice-waveform"
      data-waveform-mode={mode}
      data-waveform-source={sourceKind}
      className="mt-3 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5"
    >
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
        <span className={mode === 'listening' ? 'text-emerald-300' : 'text-sky-300'}>
          {mode === 'thinking'
            ? 'Processing speech'
            : sourceKind === 'mic'
              ? 'Live microphone input'
              : 'Voice capture active'}
        </span>
        <span>{mode === 'thinking' ? 'Analyzing' : `${intensityPct}% level`}</span>
      </div>

      <svg
        role="img"
        aria-label={
          mode === 'thinking'
            ? 'Assistant processing audio waveform'
            : 'Real-time reactive microphone audio waveform'
        }
        viewBox={`0 0 ${totalWidth} ${SVG_HEIGHT}`}
        className="mt-2 h-9 w-full"
        preserveAspectRatio="none"
      >
        {bars.map((level, idx) => {
          const barHeight = Math.max(4, level * (SVG_HEIGHT - 4));
          const x = idx * (BAR_WIDTH + BAR_GAP);
          const y = (SVG_HEIGHT - barHeight) / 2;
          const distNorm = centerIndex > 0 ? Math.abs(idx - centerIndex) / centerIndex : 0;

          const fillClass =
            mode === 'thinking'
              ? distNorm < 0.45
                ? 'fill-sky-400'
                : 'fill-sky-500/60'
              : distNorm < 0.35
                ? 'fill-emerald-400'
                : distNorm < 0.7
                  ? 'fill-emerald-500/80'
                  : 'fill-teal-500/55';

          return (
            <rect
              key={idx}
              x={x}
              y={y}
              width={BAR_WIDTH}
              height={barHeight}
              rx={BAR_WIDTH / 2}
              ry={BAR_WIDTH / 2}
              className={fillClass}
            />
          );
        })}
      </svg>
    </div>
  );
}
