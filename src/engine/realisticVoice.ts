import type { AssistantGender } from './voiceProfile';

export type VoiceEngineMode = 'neural_hd' | 'device_offline';
export type GeminiPrebuiltVoice = 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';

export interface RealisticVoicePreset {
  id: string;
  gender: AssistantGender;
  label: string;
  tagline: string;
  geminiVoice: GeminiPrebuiltVoice;
  styleInstruction: string;
}

export const REALISTIC_VOICE_PRESETS: readonly RealisticVoicePreset[] = [
  // Male (Jarvis) human-like neural voices
  {
    id: 'jarvis_charon_natural',
    gender: 'male',
    label: 'Aarav · Deep & Warm',
    tagline: 'Natural human male — calm, composed Jarvis tone',
    geminiVoice: 'Charon',
    styleInstruction:
      'Natural warm human male personal assistant speaking relaxed conversational Hinglish and English, smooth human breath and phrasing, zero robotic tone',
  },
  {
    id: 'jarvis_fenrir_studio',
    gender: 'male',
    label: 'Kabir · Clear & Confident',
    tagline: 'Crisp studio male — sharp, articulate delivery',
    geminiVoice: 'Fenrir',
    styleInstruction:
      'Confident, clear, grounded human male voice speaking natural Hinglish and English with crisp everyday conversational cadence',
  },
  {
    id: 'jarvis_puck_friendly',
    gender: 'male',
    label: 'Rohan · Friendly & Lively',
    tagline: 'Expressive everyday male — upbeat companion vibe',
    geminiVoice: 'Puck',
    styleInstruction:
      'Friendly, expressive, upbeat human male voice speaking casual everyday Hinglish and English naturally and cheerfully',
  },
  // Female (Friday) human-like neural voices
  {
    id: 'friday_kore_natural',
    gender: 'female',
    label: 'Ananya · Warm & Natural',
    tagline: 'Lifelike human female — smooth, attentive Friday tone',
    geminiVoice: 'Kore',
    styleInstruction:
      'Natural warm human female personal assistant speaking relaxed conversational Hinglish and English, soft human warmth and phrasing, zero robotic tone',
  },
  {
    id: 'friday_zephyr_gentle',
    gender: 'female',
    label: 'Meera · Soft & Calm',
    tagline: 'Gentle, soothing female — relaxed human delivery',
    geminiVoice: 'Zephyr',
    styleInstruction:
      'Soft, calm, soothing human female voice speaking natural everyday Hinglish and English with warm conversational flow',
  },
  {
    id: 'friday_kore_expressive',
    gender: 'female',
    label: 'Kavya · Crisp & Expressive',
    tagline: 'Lively studio female — smart, bright assistant tone',
    geminiVoice: 'Kore',
    styleInstruction:
      'Lively, articulate, expressive human female personal assistant with natural pacing and friendly human inflection',
  },
] as const;

export const DEFAULT_MALE_VOICE_PRESET_ID = 'jarvis_charon_natural';
export const DEFAULT_FEMALE_VOICE_PRESET_ID = 'friday_kore_natural';

export const ALLOWED_GEMINI_VOICES: readonly GeminiPrebuiltVoice[] = [
  'Charon',
  'Fenrir',
  'Puck',
  'Kore',
  'Zephyr',
];

export function getVoicePresetsForGender(gender: AssistantGender): RealisticVoicePreset[] {
  return REALISTIC_VOICE_PRESETS.filter((preset) => preset.gender === gender);
}

export function resolveRealisticVoicePreset(
  gender: AssistantGender,
  presetId?: string | null
): RealisticVoicePreset {
  const genderPresets = getVoicePresetsForGender(gender);
  if (presetId) {
    const exact = genderPresets.find((preset) => preset.id === presetId);
    if (exact) return exact;
  }
  return genderPresets[0] ?? REALISTIC_VOICE_PRESETS[0];
}

export function resolvePresetById(presetId?: string | null): RealisticVoicePreset | null {
  if (!presetId) return null;
  return REALISTIC_VOICE_PRESETS.find((preset) => preset.id === presetId) ?? null;
}

export function sanitizeTtsText(rawText: string, maxLength = 420): string {
  return rawText
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_`~#<>[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function resolveTtsLanguageTag(locale?: string | null): string {
  const cleaned = (locale ?? '').trim();
  if (cleaned === 'hi-IN' || cleaned === 'en-IN' || cleaned === 'en-US' || cleaned === 'en-GB') {
    return cleaned;
  }
  return 'en-IN';
}

export function buildTtsCacheKey(params: {
  text: string;
  presetId: string;
  locale: string;
}): string {
  return `${params.presetId}|${resolveTtsLanguageTag(params.locale)}|${sanitizeTtsText(params.text).toLowerCase()}`;
}

export function buildVoiceTestSentence(params: {
  assistantName: string;
  assistantGender: AssistantGender;
  greetingPrefix: string;
  greetingMode: 'always' | 'wake_only' | 'off';
}): string {
  const cleanName = params.assistantName.trim() || (params.assistantGender === 'female' ? 'Friday' : 'Jarvis');
  const body =
    params.assistantGender === 'female'
      ? `Main ${cleanName} hoon. Meri awaaz ab bilkul natural aur human lag rahi hai na? Bataiye aaj kya help karu?`
      : `Main ${cleanName} hoon. Meri awaaz ab bilkul natural aur human lag rahi hai na? Bataiye aaj kya kaam karna hai?`;

  if (params.greetingMode === 'off') {
    return body;
  }
  const prefix = params.greetingPrefix.trim().replace(/[,!.:;]+$/, '') || 'Yes Boss';
  return `${prefix}, ${body}`;
}
