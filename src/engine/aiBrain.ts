export type AiBrainMode = 'action' | 'multi_action' | 'live_search' | 'conversation';
export type AiBrainDepthMode = 'auto' | 'fast' | 'deep' | 'max';
export type AiThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';
export type AiPersonaMode = 'companion' | 'executive' | 'tutor' | 'coder' | 'wellness';
export type DetectedUserEmotion =
  | 'calm'
  | 'happy'
  | 'stressed'
  | 'tired'
  | 'urgent'
  | 'curious'
  | 'playful'
  | 'frustrated';

export type AiActionType =
  | 'call'
  | 'redial'
  | 'whatsapp'
  | 'sms'
  | 'email'
  | 'open_app'
  | 'play_music'
  | 'media_control'
  | 'video_record'
  | 'selfie_or_photo'
  | 'audio_record'
  | 'torch'
  | 'dnd'
  | 'ringer'
  | 'brightness'
  | 'volume'
  | 'auto_rotate'
  | 'open_settings'
  | 'phone_health'
  | 'set_alarm'
  | 'set_timer'
  | 'add_reminder'
  | 'read_reminders'
  | 'add_note'
  | 'read_notes'
  | 'clear_notes'
  | 'navigate'
  | 'web_search'
  | 'read_notifications'
  | 'reply_notification'
  | 'morning_briefing'
  | 'clipboard_copy'
  | 'share_text'
  | 'smart_routine'
  | 'emergency_sos'
  | 'camera_vision'
  | 'remember_fact'
  | 'recall_memory'
  | 'forget_memory'
  | 'schedule_reminder'
  | 'translate'
  | 'log_expense'
  | 'expense_summary'
  | 'track_habit'
  | 'draft_message';

export interface AiPlannedAction {
  type: AiActionType;
  target?: string;
  message?: string;
  subject?: string;
  appName?: string;
  query?: string;
  mood?: string;
  source?: 'youtube' | 'offline' | 'auto';
  enabled?: boolean;
  mode?: string;
  percent?: number;
  amount?: number;
  delayMinutes?: number;
  hour24?: number;
  minute?: number;
  seconds?: number;
  label?: string;
  category?: string;
  panel?: string;
  frontCamera?: boolean;
  speakerphone?: boolean;
  simHint?: string;
  platform?: string;
  nearby?: boolean;
  routine?: string;
  targetLanguage?: string;
}

export interface AiBrainSource {
  title: string;
  url: string;
}

export interface AiAutoMemory {
  key: string;
  fact: string;
  category: string;
}

export interface AiBrainPlan {
  mode: AiBrainMode;
  spokenReply: string;
  statusBadge: string;
  needsLiveSearch: boolean;
  searchQuery: string;
  needsFollowUpMic: boolean;
  quickReplies: string[];
  actions: AiPlannedAction[];
  sources: AiBrainSource[];
  detectedEmotion: DetectedUserEmotion;
  voiceStyleHint: string;
  autoMemories: AiAutoMemory[];
  thinkingLevelUsed?: AiThinkingLevel;
  heardTranscript?: string;
}

export const VALID_AI_ACTION_TYPES = new Set<AiActionType>([
  'call',
  'redial',
  'whatsapp',
  'sms',
  'email',
  'open_app',
  'play_music',
  'media_control',
  'video_record',
  'selfie_or_photo',
  'audio_record',
  'torch',
  'dnd',
  'ringer',
  'brightness',
  'volume',
  'auto_rotate',
  'open_settings',
  'phone_health',
  'set_alarm',
  'set_timer',
  'add_reminder',
  'read_reminders',
  'add_note',
  'read_notes',
  'clear_notes',
  'navigate',
  'web_search',
  'read_notifications',
  'reply_notification',
  'morning_briefing',
  'clipboard_copy',
  'share_text',
  'smart_routine',
  'emergency_sos',
  'camera_vision',
  'remember_fact',
  'recall_memory',
  'forget_memory',
  'schedule_reminder',
  'translate',
  'log_expense',
  'expense_summary',
  'track_habit',
  'draft_message',
]);

const VALID_EMOTIONS = new Set<DetectedUserEmotion>([
  'calm',
  'happy',
  'stressed',
  'tired',
  'urgent',
  'curious',
  'playful',
  'frustrated',
]);

export function chooseAdaptiveThinkingLevel(
  utterance: string,
  depthMode: AiBrainDepthMode = 'auto'
): AiThinkingLevel {
  if (depthMode === 'fast') return 'low';
  if (depthMode === 'deep') return 'high';
  if (depthMode === 'max') return 'xhigh';

  const text = utterance.trim().toLowerCase();
  if (!text) return 'low';

  // Deep reasoning triggers: planning, coding, math, interview prep, career, detailed explanation, multi-step chains
  const deepPattern =
    /\b(plan|itinerary|strategy|roadmap|code|coding|program|debug|algorithm|math|calculate|solve|compare|difference|pros and cons|interview|resume|business|invest|career|essay|speech|script|story|deep think|detail me|samjhao|explain|kyu|kyun|kaise hota|step by step|analyze|review|advice|confused|depressed|tension|stress|help me decide)\b/;

  const multiClausePattern = /\b(aur|and|phir|then|saath me|also|plus|ke baad)\b/g;
  const multiClauseMatches = text.match(multiClausePattern)?.length ?? 0;

  if (deepPattern.test(text) || text.length >= 150) {
    return 'high';
  }
  if (multiClauseMatches >= 2 || text.length >= 85) {
    return 'medium';
  }
  return 'low';
}

export const AI_BRAIN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    mode: {
      type: 'string',
      enum: ['action', 'multi_action', 'live_search', 'conversation'],
      description:
        'Use action for 1 device action, multi_action for 2-5 chained actions, live_search when real-time internet search is needed, conversation for advice/chat/knowledge.',
    },
    heardTranscript: {
      type: 'string',
      description:
        'When audio input was provided, the clean verbatim transcript of what the user actually spoke (in Roman Hinglish or English). Empty string if input was text.',
    },
    spokenReply: {
      type: 'string',
      description:
        'Natural, deeply intelligent, warm, human-like spoken response in the user language (natural conversational Hinglish if Hindi/Hinglish, crisp natural English if English). Keep crisp and voice-friendly (1 to 4 natural sentences, longer only if user asked for a detailed explanation). No markdown, bullets, asterisks, or emojis.',
    },
    statusBadge: {
      type: 'string',
      description: 'Short 2-3 word label like "AI · Torch ON" or "AI · Deep Answer".',
    },
    detectedEmotion: {
      type: 'string',
      enum: ['calm', 'happy', 'stressed', 'tired', 'urgent', 'curious', 'playful', 'frustrated'],
      description: 'Detected emotional tone of the user from their words or voice.',
    },
    voiceStyleHint: {
      type: 'string',
      description:
        'Short vocal delivery style instruction for Neural TTS matching the moment (e.g. "Warm, empathetic and comforting", "Bright, enthusiastic and cheerful", "Calm, sharp and executive", "Playful and witty").',
    },
    needsLiveSearch: {
      type: 'boolean',
      description:
        'True if answering accurately requires live/current web data (weather, news, sports scores, stock/gold/crypto rates, current events, live timings).',
    },
    searchQuery: {
      type: 'string',
      description: 'Clean web search query if needsLiveSearch is true, else empty string.',
    },
    needsFollowUpMic: {
      type: 'boolean',
      description:
        'True when spokenReply asks a follow-up question, proposes a draft for confirmation, or keeps an active human-like conversation going.',
    },
    quickReplies: {
      type: 'array',
      items: { type: 'string' },
      description: 'Up to 3 short natural next-step voice suggestions.',
    },
    autoMemories: {
      type: 'array',
      description:
        'Up to 2 genuinely useful long-term personal facts the user casually shared (name, city, birthday, vehicle, preference, upcoming trip/interview) that are NOT already saved. Empty array most turns.',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          fact: { type: 'string' },
          category: { type: 'string' },
        },
        required: ['key', 'fact'],
      },
    },
    actions: {
      type: 'array',
      description: '0 to 5 concrete phone actions to execute right now in logical order.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: Array.from(VALID_AI_ACTION_TYPES),
          },
          target: { type: 'string' },
          message: { type: 'string' },
          subject: { type: 'string' },
          appName: { type: 'string' },
          query: { type: 'string' },
          mood: { type: 'string' },
          source: { type: 'string', enum: ['youtube', 'offline', 'auto'] },
          enabled: { type: 'boolean' },
          mode: { type: 'string' },
          percent: { type: 'integer' },
          amount: { type: 'number' },
          delayMinutes: { type: 'integer' },
          hour24: { type: 'integer' },
          minute: { type: 'integer' },
          seconds: { type: 'integer' },
          label: { type: 'string' },
          category: { type: 'string' },
          panel: { type: 'string' },
          frontCamera: { type: 'boolean' },
          speakerphone: { type: 'boolean' },
          simHint: { type: 'string' },
          platform: { type: 'string' },
          nearby: { type: 'boolean' },
          routine: { type: 'string' },
          targetLanguage: { type: 'string' },
        },
        required: ['type'],
      },
    },
  },
  required: [
    'mode',
    'spokenReply',
    'statusBadge',
    'detectedEmotion',
    'voiceStyleHint',
    'needsLiveSearch',
    'searchQuery',
    'needsFollowUpMic',
    'quickReplies',
    'actions',
  ],
};

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[*`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanId(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampNum(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}

export function normalizeAiBrainPlan(raw: unknown, fallbackReply = ''): AiBrainPlan {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawActions = Array.isArray(obj.actions) ? obj.actions : [];
  const actions: AiPlannedAction[] = [];

  for (const item of rawActions.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = cleanId(rec.type, 40) as AiActionType;
    if (!VALID_AI_ACTION_TYPES.has(type)) continue;

    const sourceRaw = cleanId(rec.source, 16).toLowerCase();
    const source: 'youtube' | 'offline' | 'auto' | undefined =
      sourceRaw === 'youtube' || sourceRaw === 'offline' || sourceRaw === 'auto'
        ? sourceRaw
        : undefined;

    const action: AiPlannedAction = { type };
    const target = cleanText(rec.target, 120);
    const message = cleanText(rec.message, 600);
    const subject = cleanText(rec.subject, 120);
    const appName = cleanText(rec.appName, 80);
    const query = cleanText(rec.query, 200);
    const mood = cleanText(rec.mood, 40);
    const mode = cleanId(rec.mode, 32);
    const label = cleanText(rec.label, 100);
    const category = cleanId(rec.category, 32);
    const panel = cleanId(rec.panel, 32);
    const simHint = cleanId(rec.simHint, 24);
    const platform = cleanId(rec.platform, 24);
    const routine = cleanId(rec.routine, 24);
    const targetLanguage = cleanText(rec.targetLanguage, 40);

    if (target) action.target = target;
    if (message) action.message = message;
    if (subject) action.subject = subject;
    if (appName) action.appName = appName;
    if (query) action.query = query;
    if (mood) action.mood = mood;
    if (source) action.source = source;
    if (typeof rec.enabled === 'boolean') action.enabled = rec.enabled;
    if (mode) action.mode = mode;
    const pct = clampInt(rec.percent, 0, 100);
    if (pct !== undefined) action.percent = pct;
    const amount = clampNum(rec.amount, 0.01, 10000000);
    if (amount !== undefined) action.amount = amount;
    const delayMinutes = clampInt(rec.delayMinutes, 1, 10080);
    if (delayMinutes !== undefined) action.delayMinutes = delayMinutes;
    const hour24 = clampInt(rec.hour24, 0, 23);
    if (hour24 !== undefined) action.hour24 = hour24;
    const minute = clampInt(rec.minute, 0, 59);
    if (minute !== undefined) action.minute = minute;
    const seconds = clampInt(rec.seconds, 1, 86400);
    if (seconds !== undefined) action.seconds = seconds;
    if (label) action.label = label;
    if (category) action.category = category;
    if (panel) action.panel = panel;
    if (typeof rec.frontCamera === 'boolean') action.frontCamera = rec.frontCamera;
    if (typeof rec.speakerphone === 'boolean') action.speakerphone = rec.speakerphone;
    if (simHint) action.simHint = simHint;
    if (platform) action.platform = platform;
    if (typeof rec.nearby === 'boolean') action.nearby = rec.nearby;
    if (routine) action.routine = routine;
    if (targetLanguage) action.targetLanguage = targetLanguage;

    actions.push(action);
  }

  const rawMode = cleanId(obj.mode, 24);
  const needsLiveSearch = Boolean(obj.needsLiveSearch);
  const mode: AiBrainMode =
    rawMode === 'action' ||
    rawMode === 'multi_action' ||
    rawMode === 'live_search' ||
    rawMode === 'conversation'
      ? rawMode
      : actions.length > 1
        ? 'multi_action'
        : actions.length === 1
          ? 'action'
          : needsLiveSearch
            ? 'live_search'
            : 'conversation';

  const quickReplies = Array.isArray(obj.quickReplies)
    ? obj.quickReplies
        .map((q) => cleanText(q, 48))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const rawSources = Array.isArray(obj.sources) ? obj.sources : [];
  const sources: AiBrainSource[] = rawSources
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const rec = s as Record<string, unknown>;
      const title = cleanText(rec.title, 80);
      const url = typeof rec.url === 'string' ? rec.url.trim() : '';
      return title && url.startsWith('http') ? { title, url } : null;
    })
    .filter((s): s is AiBrainSource => Boolean(s))
    .slice(0, 4);

  const rawAutoMemories = Array.isArray(obj.autoMemories) ? obj.autoMemories : [];
  const autoMemories: AiAutoMemory[] = rawAutoMemories
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const rec = m as Record<string, unknown>;
      const key = cleanText(rec.key, 60);
      const fact = cleanText(rec.fact, 200);
      const category = cleanId(rec.category, 24) || 'personal';
      return key && fact ? { key, fact, category } : null;
    })
    .filter((m): m is AiAutoMemory => Boolean(m))
    .slice(0, 2);

  const rawEmotion = cleanId(obj.detectedEmotion, 20).toLowerCase() as DetectedUserEmotion;
  const detectedEmotion: DetectedUserEmotion = VALID_EMOTIONS.has(rawEmotion)
    ? rawEmotion
    : 'calm';

  const voiceStyleHint = cleanText(obj.voiceStyleHint, 160);
  const heardTranscript = cleanText(obj.heardTranscript, 500);

  const spokenReply =
    cleanText(obj.spokenReply, 900) ||
    fallbackReply ||
    'Ji Boss, main sun raha hoon. Bataiye kya madad karoon?';

  const statusBadge =
    cleanText(obj.statusBadge, 36) ||
    (actions.length > 1
      ? `AI · ${actions.length} Actions`
      : actions.length === 1
        ? 'AI · Action'
        : needsLiveSearch
          ? 'AI · Live Search'
          : 'AI · Assistant');

  const rawThinking = cleanId(obj.thinkingLevelUsed, 12).toLowerCase();
  const thinkingLevelUsed: AiThinkingLevel | undefined =
    rawThinking === 'low' ||
    rawThinking === 'medium' ||
    rawThinking === 'high' ||
    rawThinking === 'xhigh'
      ? rawThinking
      : undefined;

  return {
    mode,
    spokenReply,
    statusBadge,
    needsLiveSearch,
    searchQuery: cleanText(obj.searchQuery, 200),
    needsFollowUpMic: Boolean(obj.needsFollowUpMic),
    quickReplies,
    actions,
    sources,
    detectedEmotion,
    voiceStyleHint,
    autoMemories,
    thinkingLevelUsed,
    heardTranscript: heardTranscript || undefined,
  };
}
