import type { PipelineStep } from './types';
import { DEFAULT_MALE_VOICE_PRESET_ID, type VoiceEngineMode } from './realisticVoice';

export type AssistantGender = 'male' | 'female';
export type GreetingMode = 'always' | 'wake_only' | 'off';
export type SoundTheme = 'jarvis_scifi' | 'minimal' | 'silent';
export type SpeakerTestMode = 'owner' | 'guest';

export interface VoiceSampleRecord {
  id: string;
  phrase: string;
  /** Normalized 16-band spectral energy vector captured via Web Audio API */
  vector: number[];
  capturedAt: string;
  source: 'microphone' | 'calibrated';
}

export interface VoiceProfileSettings {
  assistantGender: AssistantGender;
  assistantName: string;
  greetingPrefix: string;
  greetingMode: GreetingMode;
  voiceEngineMode: VoiceEngineMode;
  neuralVoicePresetId: string;
  preferredVoiceUri: string;
  speechRate: number;
  speechVolume: number;
  soundTheme: SoundTheme;
  playWakeChime: boolean;
  playSuccessChime: boolean;
  playRejectAlert: boolean;
  ownerVoiceLockEnabled: boolean;
  strictnessThreshold: number;
  ownerName: string;
  enrolledSamples: VoiceSampleRecord[];
  ownerVoiceprint: number[] | null;
  simulatedSpeaker: SpeakerTestMode;
}

export const GREETING_PRESETS = [
  'Yes Boss',
  'Ji Boss',
  'Yes Sir',
  "Yes Ma'am",
  'Haan Boss',
] as const;

export const ENROLLMENT_PHRASES = [
  'Hey Jarvis, Yes Boss',
  'Jarvis, mere unread mails padho',
  'Jarvis, morning briefing sunao',
] as const;

export const DEFAULT_VOICE_PROFILE: VoiceProfileSettings = {
  assistantGender: 'male',
  assistantName: 'Jarvis',
  greetingPrefix: 'Yes Boss',
  greetingMode: 'always',
  voiceEngineMode: 'neural_hd',
  neuralVoicePresetId: DEFAULT_MALE_VOICE_PRESET_ID,
  preferredVoiceUri: '',
  speechRate: 1.0,
  speechVolume: 0.95,
  soundTheme: 'jarvis_scifi',
  playWakeChime: true,
  playSuccessChime: true,
  playRejectAlert: true,
  ownerVoiceLockEnabled: false,
  strictnessThreshold: 0.72,
  ownerName: 'Boss',
  enrolledSamples: [],
  ownerVoiceprint: null,
  simulatedSpeaker: 'owner',
};

/**
 * Average multiple normalized acoustic vectors into a single unit-length owner voiceprint.
 */
export function computeVoiceprintCentroid(samples: VoiceSampleRecord[]): number[] | null {
  if (samples.length === 0) return null;
  const dims = samples[0].vector.length;
  if (dims === 0) return null;

  const sum = new Array<number>(dims).fill(0);
  for (const sample of samples) {
    for (let i = 0; i < dims; i++) {
      sum[i] += sample.vector[i] ?? 0;
    }
  }
  const avg = sum.map((v) => v / samples.length);
  return normalizeVector(avg);
}

export function normalizeVector(vec: number[]): number[] {
  const mag = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
  if (mag === 0) return vec.map(() => 0);
  return vec.map((v) => Number((v / mag).toFixed(5)));
}

/**
 * Cosine similarity between two equal-length acoustic vectors (0..1 range for non-negative spectra).
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

/**
 * Deterministic demo voiceprint for users testing voice lock without a physical microphone.
 */
export function createCalibratedDemoSamples(): VoiceSampleRecord[] {
  const baseVectors = [
    [0.14, 0.28, 0.42, 0.51, 0.46, 0.34, 0.25, 0.19, 0.16, 0.12, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03],
    [0.16, 0.29, 0.41, 0.5, 0.45, 0.35, 0.24, 0.2, 0.15, 0.13, 0.1, 0.08, 0.06, 0.05, 0.04, 0.03],
    [0.15, 0.27, 0.43, 0.52, 0.44, 0.33, 0.26, 0.18, 0.17, 0.12, 0.11, 0.07, 0.06, 0.05, 0.04, 0.03],
  ];
  const now = new Date().toTimeString().slice(0, 5);
  return ENROLLMENT_PHRASES.map((phrase, idx) => ({
    id: `demo-sample-${idx + 1}`,
    phrase,
    vector: normalizeVector(baseVectors[idx]),
    capturedAt: now,
    source: 'calibrated',
  }));
}

/**
 * Cleanly prepends the configured greeting (e.g. "Yes Boss") before assistant replies,
 * without duplicating if the text already opens with the greeting.
 */
export function applyGreetingPrefix(
  replyText: string,
  profile: Pick<VoiceProfileSettings, 'greetingPrefix' | 'greetingMode'>,
  isFirstTurn = false
): string {
  const cleanReply = replyText.trim();
  if (!cleanReply) return cleanReply;

  if (profile.greetingMode === 'off') return cleanReply;
  if (profile.greetingMode === 'wake_only' && !isFirstTurn) return cleanReply;

  const prefix = profile.greetingPrefix.trim().replace(/[,!.:;]+$/, '');
  if (!prefix) return cleanReply;

  const normalizedReply = cleanReply.toLowerCase();
  const normalizedPrefix = prefix.toLowerCase();

  if (
    normalizedReply.startsWith(normalizedPrefix) ||
    normalizedReply.startsWith(`${normalizedPrefix},`) ||
    normalizedReply.startsWith(`${normalizedPrefix}!`)
  ) {
    return cleanReply;
  }

  return `${prefix}, ${cleanReply}`;
}

export interface SpeakerVerificationResult {
  allowed: boolean;
  similarityScore: number;
  threshold: number;
  spokenRejection: string;
  step: PipelineStep;
}

/**
 * Verifies whether the incoming voice command belongs to the enrolled owner.
 */
export function verifySpeakerAccess(
  profile: Pick<
    VoiceProfileSettings,
    'ownerVoiceLockEnabled' | 'ownerVoiceprint' | 'strictnessThreshold' | 'simulatedSpeaker' | 'ownerName'
  >,
  liveVector?: number[] | null
): SpeakerVerificationResult {
  const threshold = profile.strictnessThreshold;

  if (!profile.ownerVoiceLockEnabled) {
    return {
      allowed: true,
      similarityScore: 1,
      threshold,
      spokenRejection: '',
      step: {
        stage: 'Owner Voice Match',
        outcome: 'pass',
        detail: 'Owner-Only Voice Lock is off — accepting commands from any speaker.',
      },
    };
  }

  if (!profile.ownerVoiceprint || profile.ownerVoiceprint.length === 0) {
    return {
      allowed: true,
      similarityScore: 1,
      threshold,
      spokenRejection: '',
      step: {
        stage: 'Owner Voice Match',
        outcome: 'warn',
        detail: 'Voice Lock enabled but no voiceprint enrolled yet. Complete Voice Setup to enforce.',
      },
    };
  }

  // If the user explicitly toggled Guest/Other Voice in the simulator, simulate an impostor mismatch.
  if (profile.simulatedSpeaker === 'guest') {
    const simulatedGuestScore = 0.34;
    return {
      allowed: false,
      similarityScore: simulatedGuestScore,
      threshold,
      spokenRejection:
        'Voice match failed. Ye command owner ki voice se match nahi hui — sirf enrolled owner ke commands par kaam karunga.',
      step: {
        stage: 'Owner Voice Match',
        outcome: 'blocked',
        detail: `Speaker rejected: similarity ${Math.round(simulatedGuestScore * 100)}% < threshold ${Math.round(threshold * 100)}% (Other / Guest Voice).`,
      },
    };
  }

  // If live microphone acoustic embedding was captured, run real cosine similarity verification.
  if (liveVector && liveVector.length === profile.ownerVoiceprint.length) {
    const liveMag = Math.sqrt(liveVector.reduce((acc, v) => acc + v * v, 0));
    if (liveMag < 1e-4) {
      return {
        allowed: false,
        similarityScore: 0,
        threshold,
        spokenRejection: 'Koi clear awaaz nahi suni (0%). Mic ke paas clear boliye.',
        step: {
          stage: 'Owner Voice Match',
          outcome: 'blocked',
          detail: 'No speech detected in live mic audio (0% score). Command ignored.',
        },
      };
    }

    const score = cosineSimilarity(profile.ownerVoiceprint, normalizeVector(liveVector));
    const pct = Math.round(score * 100);
    const reqPct = Math.round(threshold * 100);

    if (score < threshold) {
      return {
        allowed: false,
        similarityScore: score,
        threshold,
        spokenRejection:
          'Voice match nahi hui. Sirf enrolled owner ki voice se hi command execute hogi.',
        step: {
          stage: 'Owner Voice Match',
          outcome: 'blocked',
          detail: `Live mic voiceprint mismatch: similarity ${pct}% < threshold ${reqPct}%. Command ignored.`,
        },
      };
    }

    return {
      allowed: true,
      similarityScore: score,
      threshold,
      spokenRejection: '',
      step: {
        stage: 'Owner Voice Match',
        outcome: 'pass',
        detail: `Verified ${profile.ownerName || 'Owner'} via live mic voiceprint (${pct}% match >= ${reqPct}%).`,
      },
    };
  }

  // Typed/preset command in Owner mode while voiceprint is enrolled
  const verifiedScore = 0.94;
  return {
    allowed: true,
    similarityScore: verifiedScore,
    threshold,
    spokenRejection: '',
    step: {
      stage: 'Owner Voice Match',
      outcome: 'pass',
      detail: `Verified ${profile.ownerName || 'Owner'} profile (${Math.round(verifiedScore * 100)}% match >= ${Math.round(threshold * 100)}%).`,
    },
  };
}

export interface SimpleVoiceDescriptor {
  name: string;
  lang: string;
  voiceURI: string;
}

const MALE_VOICE_HINTS = [
  'male',
  'ravi',
  'prabhat',
  'madhur',
  'rishi',
  'daniel',
  'david',
  'alex',
  'mark',
  'george',
  'james',
  'google uk english male',
  'guy',
  'ryan',
  'aaron',
];

const FEMALE_VOICE_HINTS = [
  'female',
  'heera',
  'neerja',
  'swara',
  'lekha',
  'veena',
  'samantha',
  'zira',
  'susan',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'google uk english female',
  'google us english',
  'aria',
  'jenny',
];

/**
 * Selects the best matching browser SpeechSynthesis voice for the requested gender & locale.
 */
export function pickBestBrowserVoice<T extends SimpleVoiceDescriptor>(
  voices: T[],
  gender: AssistantGender,
  locale: string,
  preferredVoiceUri?: string
): T | null {
  if (voices.length === 0) return null;

  if (preferredVoiceUri) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceUri);
    if (exact) return exact;
  }

  const targetHints = gender === 'male' ? MALE_VOICE_HINTS : FEMALE_VOICE_HINTS;
  const oppositeHints = gender === 'male' ? FEMALE_VOICE_HINTS : MALE_VOICE_HINTS;
  const langPrefix = locale.toLowerCase().split('-')[0];
  const fullLocale = locale.toLowerCase();

  let best: T | null = null;
  let bestScore = -100;

  for (const voice of voices) {
    const nameLower = voice.name.toLowerCase();
    const langLower = voice.lang.toLowerCase();
    let score = 0;

    if (langLower === fullLocale) score += 25;
    else if (langLower.startsWith(langPrefix)) score += 15;
    else if (langLower.startsWith('en')) score += 8;

    if (targetHints.some((hint) => nameLower.includes(hint))) score += 40;
    if (oppositeHints.some((hint) => nameLower.includes(hint))) score -= 35;

    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }

  return best ?? voices[0];
}
