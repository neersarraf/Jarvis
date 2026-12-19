import type {
  DeviceLockMode,
  DeviceSnapshot,
  MediaActionType,
  VoiceCommand,
} from '../engine/types';
import { normalizeAiBrainPlan, type AiBrainPlan } from '../engine/aiBrain';

export interface JarvisApiResponse {
  command: VoiceCommand;
  spokenReply: string;
}

interface RawGeminiIntent {
  intent?: string;
  recipientOrSender?: string;
  channel?: string;
  messageBody?: string;
  appName?: string;
  time24?: string;
  reminderTime?: string;
  titleOrLabel?: string;
  mediaAction?: string;
  unreadOnly?: boolean;
  spokenReply?: string;
}

function mapGeminiResultToCommand(raw: RawGeminiIntent, originalUtterance: string): VoiceCommand {
  const intent = (raw.intent ?? '').trim();
  const recipient = (raw.recipientOrSender ?? '').trim();
  const message = (raw.messageBody ?? '').trim();
  const appName = (raw.appName ?? '').trim();
  const channelRaw = (raw.channel ?? 'all').toLowerCase();

  switch (intent) {
    case 'ReadInbox': {
      const channel =
        channelRaw === 'gmail' ||
        channelRaw === 'whatsapp' ||
        channelRaw === 'sms' ||
        channelRaw === 'missed_call'
          ? channelRaw
          : 'all';
      return {
        type: 'ReadInbox',
        channel,
        senderQuery: recipient || undefined,
        unreadOnly: Boolean(raw.unreadOnly),
      };
    }
    case 'ReplyMessage': {
      const channel =
        channelRaw === 'gmail' || channelRaw === 'whatsapp' || channelRaw === 'sms'
          ? channelRaw
          : 'auto';
      if (!recipient || !message) {
        return {
          type: 'ConversationalReply',
          replyText:
            raw.spokenReply ||
            'Kisko aur kya reply bhejna hai? Naam aur message dono boliye.',
        };
      }
      return { type: 'ReplyMessage', senderQuery: recipient, channel, message };
    }
    case 'MorningBriefing':
      return { type: 'MorningBriefing' };
    case 'SetAlarm':
      return {
        type: 'SetAlarm',
        time24: (raw.time24 ?? '').trim() || '07:00',
        label: (raw.titleOrLabel ?? '').trim() || 'Voice Alarm',
      };
    case 'AddReminder':
      return {
        type: 'AddReminder',
        timeLabel: (raw.reminderTime ?? '').trim() || 'Today',
        title: (raw.titleOrLabel ?? '').trim() || message || 'Voice Reminder',
      };
    case 'MediaControl': {
      const m = (raw.mediaAction ?? 'toggle').toLowerCase();
      const action: MediaActionType =
        m === 'play' || m === 'pause' || m === 'next' || m === 'previous' ? m : 'toggle';
      return { type: 'MediaControl', action };
    }
    case 'MakeCall':
      return recipient
        ? { type: 'MakeCall', recipientQuery: recipient }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'Kisko call lagana hai?',
          };
    case 'SendSms':
      return recipient && message
        ? { type: 'SendSms', recipientQuery: recipient, message }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'SMS ke liye recipient aur message boliye.',
          };
    case 'SendWhatsApp':
      return recipient && message
        ? { type: 'SendWhatsApp', recipientQuery: recipient, message }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'WhatsApp ke liye naam aur message boliye.',
          };
    case 'OpenApp':
      return appName
        ? { type: 'OpenApp', appNameQuery: appName }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'Kaunsa app open karna hai?',
          };
    case 'ConfirmAction':
      return { type: 'ConfirmAction' };
    case 'CancelAction':
      return { type: 'CancelAction' };
    case 'ConversationalReply':
      return {
        type: 'ConversationalReply',
        replyText:
          raw.spokenReply ||
          'Main sun raha hoon. Aap call, SMS, WhatsApp, unread mails, ya alarm ke baare me bol sakte hain.',
      };
    default:
      return { type: 'Unknown', rawText: originalUtterance };
  }
}

export async function converseWithJarvis(params: {
  utterance: string;
  lockMode: DeviceLockMode;
  hasPendingConfirmation: boolean;
  recentTurns: { utterance: string; reply: string }[];
  snapshot: DeviceSnapshot;
  greetingPrefix: string;
  greetingMode: string;
  assistantName: string;
  assistantGender: 'male' | 'female';
}): Promise<JarvisApiResponse> {
  const response = await fetch('/api/assistant/converse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      utterance: params.utterance,
      lockMode: params.lockMode,
      hasPendingConfirmation: params.hasPendingConfirmation,
      greetingPrefix: params.greetingPrefix,
      greetingMode: params.greetingMode,
      assistantName: params.assistantName,
      assistantGender: params.assistantGender,
      recentTurns: params.recentTurns.slice(0, 4),
      deviceContext: {
        contacts: params.snapshot.contacts.map((c) => ({
          name: c.displayName,
          hasWhatsApp: c.hasWhatsApp,
          relation: c.relation,
        })),
        inbox: params.snapshot.inbox.slice(0, 8).map((m) => ({
          channel: m.channel,
          sender: m.senderName,
          subject: m.subject ?? '',
          body: m.body.slice(0, 140),
          unread: m.unread,
          time: m.timestamp,
        })),
        apps: params.snapshot.apps.map((a) => a.label),
        utilities: {
          alarms: params.snapshot.alarms.map((a) => `${a.time24} ${a.label} (${a.enabled ? 'on' : 'off'})`),
          reminders: params.snapshot.reminders
            .filter((r) => !r.completed)
            .map((r) => `${r.timeLabel}: ${r.title}`),
          media: {
            isPlaying: params.snapshot.media.isPlaying,
            track: params.snapshot.media.tracks[params.snapshot.media.trackIndex]?.title,
          },
        },
      },
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: RawGeminiIntent;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.result) {
    throw new Error(payload.error || `Assistant request failed (${response.status}).`);
  }

  return {
    command: mapGeminiResultToCommand(payload.result, params.utterance),
    spokenReply: (payload.result.spokenReply ?? '').trim(),
  };
}

export interface SynthesizedSpeechResult {
  audioUrl: string;
  mimeType: string;
  voice: string;
  presetId: string;
  fromCache: boolean;
}

const MAX_TTS_CACHE_ENTRIES = 30;
const ttsBlobUrlCache = new Map<string, SynthesizedSpeechResult>();

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binaryStr = window.atob(base64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export async function synthesizeRealisticSpeech(params: {
  text: string;
  gender: 'male' | 'female';
  presetId: string;
  locale: string;
  voiceStyleHint?: string;
  expressiveMode?: boolean;
  signal?: AbortSignal;
}): Promise<SynthesizedSpeechResult> {
  const cleanText = params.text.trim();
  const styleKey = (params.voiceStyleHint ?? '').trim().toLowerCase().slice(0, 60);
  const expKey = params.expressiveMode ? 'exp' : 'std';
  const cacheKey = `${params.presetId}|${params.locale}|${expKey}|${styleKey}|${cleanText.toLowerCase()}`;
  const cached = ttsBlobUrlCache.get(cacheKey);
  if (cached) {
    ttsBlobUrlCache.delete(cacheKey);
    ttsBlobUrlCache.set(cacheKey, cached);
    return { ...cached, fromCache: true };
  }

  const response = await fetch('/api/assistant/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      text: cleanText,
      gender: params.gender,
      presetId: params.presetId,
      locale: params.locale,
      voiceStyleHint: params.voiceStyleHint,
      expressiveMode: params.expressiveMode,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    audioBase64?: string;
    mimeType?: string;
    voice?: string;
    presetId?: string;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.audioBase64) {
    throw new Error(payload.error || `Speech synthesis failed (${response.status}).`);
  }

  const mimeType = payload.mimeType || 'audio/wav';
  const audioUrl = base64ToBlobUrl(payload.audioBase64, mimeType);
  const result: SynthesizedSpeechResult = {
    audioUrl,
    mimeType,
    voice: payload.voice || '',
    presetId: payload.presetId || params.presetId,
    fromCache: false,
  };

  if (ttsBlobUrlCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = ttsBlobUrlCache.keys().next().value;
    if (oldestKey) {
      const oldest = ttsBlobUrlCache.get(oldestKey);
      if (oldest) URL.revokeObjectURL(oldest.audioUrl);
      ttsBlobUrlCache.delete(oldestKey);
    }
  }
  ttsBlobUrlCache.set(cacheKey, result);
  return result;
}

export interface GroundedSearchSource {
  title: string;
  url: string;
}

export interface GroundedSearchResponse {
  answer: string;
  sources: GroundedSearchSource[];
}

export async function searchLiveWithJarvis(params: {
  query: string;
  assistantName: string;
  locale: string;
}): Promise<GroundedSearchResponse> {
  const response = await fetch('/api/assistant/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: params.query,
      assistantName: params.assistantName,
      locale: params.locale,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    answer?: string;
    sources?: GroundedSearchSource[];
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.answer) {
    throw new Error(payload.error || `Live search failed (${response.status}).`);
  }

  return {
    answer: payload.answer.trim(),
    sources: Array.isArray(payload.sources) ? payload.sources : [],
  };
}

export async function understandWithJarvisAi(params: {
  utterance: string;
  assistantName: string;
  greetingPrefix: string;
  greetingMode: string;
  gender: 'male' | 'female';
  locale: string;
  depthMode?: 'auto' | 'fast' | 'deep' | 'max';
  persona?: 'companion' | 'executive' | 'tutor' | 'coder' | 'wellness';
  recentTurns: { utterance: string; reply: string }[];
  deviceSnapshot: Record<string, unknown>;
}): Promise<AiBrainPlan> {
  const response = await fetch('/api/assistant/understand', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      utterance: params.utterance,
      assistantName: params.assistantName,
      greetingPrefix: params.greetingPrefix,
      greetingMode: params.greetingMode,
      gender: params.gender,
      locale: params.locale,
      depthMode: params.depthMode ?? 'auto',
      persona: params.persona ?? 'companion',
      recentTurns: params.recentTurns.slice(-16),
      deviceSnapshot: params.deviceSnapshot,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    plan?: unknown;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.plan) {
    throw new Error(payload.error || `AI Brain request failed (${response.status}).`);
  }

  return normalizeAiBrainPlan(payload.plan);
}

export async function transcribeAudioWithJarvis(params: {
  audioBase64: string;
  mimeType: string;
  locale: string;
  contextHint?: string;
}): Promise<string> {
  const response = await fetch('/api/assistant/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    transcript?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.transcript) {
    throw new Error(payload.error || `Audio transcription failed (${response.status}).`);
  }
  return payload.transcript.trim();
}

export async function understandAudioWithJarvisAi(params: {
  audioBase64: string;
  mimeType: string;
  assistantName: string;
  greetingPrefix: string;
  greetingMode: string;
  gender: 'male' | 'female';
  locale: string;
  depthMode?: 'auto' | 'fast' | 'deep' | 'max';
  persona?: 'companion' | 'executive' | 'tutor' | 'coder' | 'wellness';
  recentTurns: { utterance: string; reply: string }[];
  deviceSnapshot: Record<string, unknown>;
}): Promise<AiBrainPlan> {
  const response = await fetch('/api/assistant/understand-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      depthMode: params.depthMode ?? 'auto',
      persona: params.persona ?? 'companion',
      recentTurns: params.recentTurns.slice(-16),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    plan?: unknown;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.plan) {
    throw new Error(payload.error || `Audio AI Brain request failed (${response.status}).`);
  }

  return normalizeAiBrainPlan(payload.plan);
}

export interface VisionAnalysisResponse {
  answer: string;
  statusBadge: string;
}

export async function analyzeImageWithJarvisVision(params: {
  imageBase64: string;
  mimeType: string;
  prompt?: string;
  assistantName: string;
  locale: string;
}): Promise<VisionAnalysisResponse> {
  const response = await fetch('/api/assistant/vision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    answer?: string;
    statusBadge?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.answer) {
    throw new Error(payload.error || `Vision request failed (${response.status}).`);
  }
  return {
    answer: payload.answer.trim(),
    statusBadge: payload.statusBadge || 'AI · Vision',
  };
}

export interface TranslationResponse {
  translatedText: string;
  pronunciationHint: string;
  detectedSourceLang: string;
  targetLanguage: string;
  targetLocaleTag: string;
}

export async function translateWithJarvis(params: {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
}): Promise<TranslationResponse> {
  const response = await fetch('/api/assistant/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    translatedText?: string;
    pronunciationHint?: string;
    detectedSourceLang?: string;
    targetLanguage?: string;
    targetLocaleTag?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.translatedText) {
    throw new Error(payload.error || `Translation failed (${response.status}).`);
  }
  return {
    translatedText: payload.translatedText.trim(),
    pronunciationHint: (payload.pronunciationHint ?? '').trim(),
    detectedSourceLang: payload.detectedSourceLang || 'Auto',
    targetLanguage: payload.targetLanguage || params.targetLanguage,
    targetLocaleTag: payload.targetLocaleTag || 'en-US',
  };
}

export interface FileAnalysisResponse {
  documentType: string;
  spokenSummary: string;
  keyPoints: string[];
  actionItems: string[];
  statusBadge: string;
}

export async function analyzeFileWithJarvis(params: {
  fileBase64: string;
  mimeType: string;
  fileName: string;
  prompt?: string;
  assistantName: string;
  locale: string;
}): Promise<FileAnalysisResponse> {
  const response = await fetch('/api/assistant/analyze-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    documentType?: string;
    spokenSummary?: string;
    keyPoints?: string[];
    actionItems?: string[];
    statusBadge?: string;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.spokenSummary) {
    throw new Error(payload.error || `Document analysis failed (${response.status}).`);
  }
  return {
    documentType: payload.documentType || 'Document',
    spokenSummary: payload.spokenSummary.trim(),
    keyPoints: Array.isArray(payload.keyPoints) ? payload.keyPoints : [],
    actionItems: Array.isArray(payload.actionItems) ? payload.actionItems : [],
    statusBadge: payload.statusBadge || 'AI · Document Reader',
  };
}



