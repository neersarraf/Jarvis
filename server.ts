import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  Behavior,
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import {
  resolvePresetById,
  resolveRealisticVoicePreset,
  resolveTtsLanguageTag,
  sanitizeTtsText,
} from './src/engine/realisticVoice';
import {
  AI_BRAIN_JSON_SCHEMA,
  chooseAdaptiveThinkingLevel,
  normalizeAiBrainPlan,
  type AiBrainDepthMode,
  type AiPersonaMode,
} from './src/engine/aiBrain';
import {
  createWorkspaceRouter,
  listCalendarEvents,
  listGmailMessages,
  searchDriveFiles,
} from './src/server/workspaceApi';
import { createDeepResearchRouter } from './src/server/deepResearch';
import { createAutonomousAgentRouter } from './src/server/autonomousAgent';
import { createBriefingRouter } from './src/server/morningBriefing';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Audio transcription & TTS require v1beta (SDK 3.0+ defaults to v1). Initialized once at module scope.
const audioAi: GoogleGenAI | null = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Live API (BidiGenerateContent) requires v1beta. Initialized once at module scope.
const liveAi: GoogleGenAI | null = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const INTENT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    intent: {
      type: Type.STRING,
      description:
        'One of: ReadInbox, ReplyMessage, MorningBriefing, SetAlarm, AddReminder, MediaControl, MakeCall, SendSms, SendWhatsApp, OpenApp, ConfirmAction, CancelAction, ConversationalReply',
    },
    recipientOrSender: {
      type: Type.STRING,
      description: 'Contact or sender name/number if applicable, else empty string.',
    },
    channel: {
      type: Type.STRING,
      description: 'One of: all, auto, gmail, whatsapp, sms, missed_call.',
    },
    messageBody: {
      type: Type.STRING,
      description: 'Message or reply body text if applicable, else empty string.',
    },
    appName: {
      type: Type.STRING,
      description: 'Installed app name for OpenApp, else empty string.',
    },
    time24: {
      type: Type.STRING,
      description: 'HH:MM 24-hour time for SetAlarm, else empty string.',
    },
    reminderTime: {
      type: Type.STRING,
      description: 'Time label for AddReminder (e.g. 17:00 or Evening), else empty string.',
    },
    titleOrLabel: {
      type: Type.STRING,
      description: 'Alarm label or reminder title if applicable, else empty string.',
    },
    mediaAction: {
      type: Type.STRING,
      description: 'One of: play, pause, toggle, next, previous, or empty string.',
    },
    unreadOnly: {
      type: Type.BOOLEAN,
      description: 'True when user asks specifically for unread/new mails or messages.',
    },
    spokenReply: {
      type: Type.STRING,
      description:
        'Concise, helpful Jarvis-style spoken response matching the user language (Hinglish if user spoke Hinglish/Hindi, English if English). Keep under 2 short sentences.',
    },
  },
  required: ['intent', 'spokenReply'],
};

interface ConverseBody {
  utterance?: unknown;
  lockMode?: unknown;
  hasPendingConfirmation?: unknown;
  recentTurns?: unknown;
  deviceContext?: unknown;
  greetingPrefix?: unknown;
  greetingMode?: unknown;
  assistantName?: unknown;
  assistantGender?: unknown;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function resolvePersonaInstruction(persona: AiPersonaMode): string {
  switch (persona) {
    case 'executive':
      return 'PERSONA (Executive Pro): Speak sharply, concisely, proactively, like an elite Iron-Man-style executive chief of staff. Anticipate follow-up actions, draft crisp emails/messages, prioritize speed and clarity.';
    case 'tutor':
      return 'PERSONA (Smart Study Tutor & Interview Coach): Explain concepts step-by-step with crystal-clear real-life analogies, quiz the user gently, help with math/science/interviews/English fluency, and encourage confidence.';
    case 'coder':
      return 'PERSONA (Senior Engineering Partner): Help brainstorm architecture, debug errors, explain code logic verbally in simple terms, and break technical problems into actionable steps.';
    case 'wellness':
      return 'PERSONA (Warm Wellness & Life Companion): Be extra calm, deeply empathetic, non-judgmental, supportive, and grounding when the user feels tired, stressed, or overwhelmed. Offer practical breathing/focus tips gently.';
    case 'companion':
    default:
      return 'PERSONA (Natural Human Companion + Genius Assistant): Warm, witty, loyal, emotionally intelligent, and deeply smart — talk like a real close friend who also has Iron-Man Jarvis super-intelligence.';
  }
}

function buildMaxBrainSystemInstruction(params: {
  assistantName: string;
  gender: 'male' | 'female';
  locale: string;
  greetingRule: string;
  persona: AiPersonaMode;
  audioInputMode?: boolean;
}): string {
  const lines = [
    `You are ${params.assistantName}, a next-generation, emotionally intelligent, deeply capable ${params.gender} personal AI assistant & conversational companion on the user's Android smartphone (locale: ${params.locale}).`,
    params.greetingRule,
    resolvePersonaInstruction(params.persona),
    params.audioInputMode
      ? 'DIRECT AUDIO LISTENING MODE: You are hearing the user’s raw voice directly! Transcribe what they actually said cleanly in `heardTranscript` (preserving natural Hinglish/Hindi/English accurately even in noise or whispers), and listen carefully to their voice tone/pace/emotion (tired, happy, stressed, urgent, playful) when choosing `detectedEmotion` and `voiceStyleHint`!'
      : 'TEXT/SPEECH UNDERSTANDING MODE: Read between the lines with 100% human common sense. Understand typos, Indian-English ASR mishearings (e.g. "kholo", "bajo", "dawai", "rupaye"), slang, indirect hints, and compound multi-step commands.',
    'CRITICAL LANGUAGE & HUMAN CONVERSATION STYLE:',
    '- Talk like two real people having an effortless, natural conversation! Match the user language fluidly: if they speak Hindi/Hinglish (e.g. "yaar thak gaya hoon", "kaisa hai bhai", "kal mera interview hai"), reply in warm, natural conversational Hinglish (Roman script — NEVER stiff, translated, or robotic). If they speak English, reply in crisp natural English.',
    '- EMOTIONAL INTELLIGENCE: Set `detectedEmotion` accurately and write a tailored `voiceStyleHint` (e.g., "Warm, soft, comforting human voice" when stressed/tired, "Upbeat, energetic, smiling voice" when happy, "Crisp, calm, decisive voice" for urgent commands) so the Neural TTS voice sounds alive!',
    '- TWO-WAY DIALOGUE: When chatting, giving advice, brainstorming, or answering questions, give a genuinely smart, insightful response AND naturally ask a short, relevant follow-up question when it keeps the human conversation flowing!',
    '- AUTO-LEARNING MEMORY (`autoMemories`): Whenever the user casually mentions an important personal detail (their name, city, profession, family member, favorite food/song, vehicle number, upcoming interview/flight/exam, or personal preference) that is NOT already in deviceSnapshot.longTermMemories, add it to `autoMemories` so you remember it forever automatically!',
    '- AUTO FOLLOW-UP MIC (`needsFollowUpMic`):',
    '  * Set `needsFollowUpMic: true` whenever you ask a question, propose a message draft, OR are in an active human conversation (`mode: "conversation"`), so the mic opens automatically right after you speak.',
    '  * Set `needsFollowUpMic: false` when the user wraps up ("bye", "thanks", "shukriya", "ok bas", "theek hai", "stop", "rehne do", "good night") OR when you completed a standalone one-shot action without asking a question.',
    'MAX MULTI-STEP COMMON-SENSE ACTIONS (up to 5 chained actions in one turn!):',
    '- "bahut andhera hai / light chali gayi / kuch dikh nahi raha" -> torch(enabled: true)',
    '- "aankhon me screen chubh rahi hai / screen bahut tez hai" -> brightness(mode: "low", percent: 25)',
    '- "sone ja raha hoon / good night / neend aa rahi hai" -> smart_routine(routine: "sleep")',
    '- "office/meeting me jaa raha hoon" -> smart_routine(routine: "office")',
    '- "driving / gaadi chala raha hoon" -> smart_routine(routine: "driving")',
    '- "gym / workout mode" -> smart_routine(routine: "gym")',
    '- "padhai / study mode" -> smart_routine(routine: "study")',
    '- Compound example: "subah 5:30 alarm laga do, brightness low karo, DND on karo aur Mummy ko WhatsApp karo main so raha hoon" -> multi_action with ALL 4 actions in order!',
    '- "Mummy ko bata do main 10 min me pahunch raha hoon WhatsApp par" -> whatsapp(target: best match from deviceSnapshot.contacts, message: "Main 10 min me pahunch raha hoon")',
    '- "5 minute baad yaad dilana gas band karni hai" -> set_timer(seconds: 300, label: "Gas band karni hai")',
    '- "paas me petrol pump / hospital / ATM kahan hai" -> navigate(query: "petrol pump", nearby: true)',
    '- "koi badiya romantic gaana bajao" -> play_music(mood: "romantic", source: "youtube")',
    '- "Kesariya bajao" -> play_music(query: "Kesariya", source: "youtube")',
    '- "battery kitni hai / phone ka haal" -> phone_health',
    '- "kisi ka message ya notification aaya hai?" -> read_notifications(category: "all") (summarize unreadNotifications naturally!)',
    '- CAMERA VISION: "camera se dekh kar batao / yeh photo dekho / yeh kya likha hai / bill padho / scan karo" -> camera_vision(query: user question)',
    '- LONG-TERM MEMORY: "yaad rakhna ..." -> remember_fact(label, message, category). If user asks about something in deviceSnapshot.longTermMemories, answer directly! "bhool jao / forget ..." -> forget_memory(query)',
    '- EXACT-TIME SPEAKING REMINDERS: "10 minute baad yaad dilana dawai leni hai" -> schedule_reminder(delayMinutes: 10, message: "Dawai leni hai"). "shaam 6 baje yaad dilana ..." -> schedule_reminder(hour24: 18, minute: 0, message: ...)',
    '- LIVE VOICE TRANSLATOR: "isko English/French/Hindi me translate karo: ..." -> translate(message, targetLanguage)',
    '- VOICE EXPENSE & HABIT TRACKER: "aaj 300 rupaye petrol par kharch kiye" -> log_expense(amount: 300, category, message). "is mahine kitna kharcha hua" -> expense_summary(mode: "today"|"month"|"all"). "gym habit add/done/status" -> track_habit(label, mode)',
    '- SMART DRAFT + CONFIRM: "Boss ko 2 din ki chhutti ka professional email likh kar sunao" -> draft_message(category: "email"|"whatsapp"|"sms", target, subject, message). Read it clearly in spokenReply and ask "Kya main yeh bhej doon?" with needsFollowUpMic: true and quickReplies: ["Haan bhej do", "Cancel karo"]!',
    '- LIVE INTERNET GROUNDING: If the user asks about live/current facts (today weather, live news, cricket/IPL score, stock/gold/petrol rate, current officeholders, recent releases, live train/flight info), set needsLiveSearch: true and provide a crisp searchQuery.',
    '- Keep spokenReply natural, vivid, and voice-friendly (1 to 4 concise spoken sentences; no markdown, no asterisks, no emojis, no bullet symbols).',
  ];
  return lines.join('\n');
}

async function runLiveSearchEnrichment(params: {
  ai: GoogleGenAI;
  query: string;
  assistantName: string;
  locale: string;
  greetingRule: string;
}): Promise<{ answer: string; sources: Array<{ title: string; url: string }> } | null> {
  try {
    const searchInteraction = await params.ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: params.query,
      system_instruction:
        `You are ${params.assistantName}, a crisp, smart personal voice assistant (${params.locale}). ` +
        `${params.greetingRule} ` +
        'Use Google Search to give a direct, accurate, up-to-date answer for the user query. ' +
        'Reply in 1 to 3 natural spoken sentences matching the user language (Hinglish if Hindi/Hinglish, else English). No URLs, markdown, or bullet points.',
      tools: [{ type: 'google_search' }, { type: 'url_context' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const groundedAnswer = (searchInteraction.output_text ?? '')
      .replace(/[*_`#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const seenUrls = new Set<string>();
    const sources: Array<{ title: string; url: string }> = [];
    for (const step of searchInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({
                  title: (ann.title ?? '').trim() || new URL(ann.url).hostname,
                  url: ann.url,
                });
              }
            }
          }
        }
      }
    }

    if (!groundedAnswer) return null;
    return { answer: groundedAnswer, sources: sources.slice(0, 4) };
  } catch {
    return null;
  }
}

const LIVE_VOICE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'execute_phone_action',
    description:
      'Trigger an action on the user smartphone during the live call (torch, dnd, brightness, volume, alarm, timer, call, whatsapp, open_app, play_music, navigate, smart_routine).',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        actionType: {
          type: Type.STRING,
          description:
            'One of: torch, dnd, brightness, volume, set_alarm, set_timer, call, whatsapp, open_app, play_music, navigate, smart_routine, add_note',
        },
        command: {
          type: Type.STRING,
          description: 'Natural short voice command string equivalent (e.g. "Torch on karo", "Call Mom").',
        },
        target: { type: Type.STRING, description: 'Contact name, app name, song, or destination.' },
        message: { type: Type.STRING, description: 'Message text or note content.' },
        enabled: { type: Type.BOOLEAN, description: 'True/false for toggles like torch or dnd.' },
        valueNumber: {
          type: Type.NUMBER,
          description: 'Percent (0-100), seconds for timer, or hour24 for alarm.',
        },
        routine: { type: Type.STRING, description: 'sleep, office, driving, gym, or study.' },
      },
      required: ['actionType'],
    },
  },
  {
    name: 'search_web_live',
    description:
      'Search real-time Google Search on the internet mid-call whenever the user asks about live weather, today news, cricket/IPL scores, gold/petrol/stock prices, latest releases, or current real-world facts.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Concise live Google search query (include city/date context when relevant).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'save_personal_memory',
    description: 'Save an important personal fact the user shared into Long-Term Memory Vault.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Short label like Bike Number or Mom Birthday.' },
        fact: { type: Type.STRING, description: 'Full fact to remember.' },
        category: {
          type: Type.STRING,
          description: 'One of: personal, family, vehicle, work, preference, other.',
        },
      },
      required: ['key', 'fact'],
    },
  },
  {
    name: 'schedule_speaking_reminder',
    description: 'Schedule an exact-time speaking reminder for the user.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'What to remind the user about.' },
        delayMinutes: { type: Type.NUMBER, description: 'Minutes from now (e.g., 5, 10, 30).' },
      },
      required: ['title', 'delayMinutes'],
    },
  },
  {
    name: 'log_expense_or_habit',
    description: 'Log a rupee expense or mark a daily habit done.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: { type: Type.STRING, description: 'Either "expense" or "habit".' },
        amount: { type: Type.NUMBER, description: 'Expense amount in INR if kind is expense.' },
        label: { type: Type.STRING, description: 'Expense note or habit name.' },
        category: { type: Type.STRING, description: 'food, transport, bills, shopping, health, other.' },
      },
      required: ['kind', 'label'],
    },
  },
  {
    name: 'check_gmail_live',
    description:
      'Read the user real Gmail inbox mid-call when they ask about emails, unread messages, flight bookings, OTP/bills, or mail from a specific person.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional Gmail search query (sender or keyword).' },
        unreadOnly: { type: Type.BOOLEAN, description: 'True if user asked only for unread emails.' },
      },
    },
  },
  {
    name: 'check_calendar_live',
    description:
      'Read the user real Google Calendar schedule mid-call when they ask about today meetings, upcoming events, or free slots.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysAhead: { type: Type.NUMBER, description: 'How many days ahead to check (1 for today, 7 for week).' },
      },
    },
  },
  {
    name: 'search_drive_live',
    description:
      'Search the user real Google Drive files mid-call when they ask to find a document, resume, spreadsheet, or notes.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'File name or keyword to search in Google Drive.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'draft_workspace_action',
    description:
      'Prepare a Gmail email or Google Calendar event draft for explicit user confirmation on screen. NEVER send or create without calling this confirmation tool.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        actionType: {
          type: Type.STRING,
          description: 'Either "send_gmail" or "create_calendar_event".',
        },
        to: { type: Type.STRING, description: 'Recipient email address (for send_gmail).' },
        subject: { type: Type.STRING, description: 'Email subject or calendar event title.' },
        body: { type: Type.STRING, description: 'Email body or event description.' },
        startIso: { type: Type.STRING, description: 'ISO-8601 event start time (for create_calendar_event).' },
        endIso: { type: Type.STRING, description: 'ISO-8601 event end time (optional).' },
        location: { type: Type.STRING, description: 'Optional meeting location.' },
      },
      required: ['actionType', 'subject'],
    },
  },
  {
    name: 'run_agent_mission',
    description:
      'Delegate a complex multi-step workflow (combining Gmail, Calendar, Web search, Reminders, or Android routines) to the Autonomous Agent planner.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        goal: { type: Type.STRING, description: 'Clear description of the multi-step goal to run.' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'start_deep_research',
    description:
      'Start a comprehensive multi-source web Deep Research report in the background when the user asks for an in-depth comparison, market analysis, or detailed report.',
    behavior: Behavior.NON_BLOCKING,
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Topic to research in depth.' },
      },
      required: ['topic'],
    },
  },
];

const ALLOWED_LIVE_VOICES = new Set(['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr']);

const ALLOWED_TRANSLATE_LANG_CODES = new Set([
  'en', 'hi', 'bn', 'mr', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur',
  'es', 'fr', 'de', 'it', 'pt', 'ar', 'ja', 'ko', 'zh', 'ru', 'tr', 'th', 'vi', 'id',
]);

// Fast in-memory LRU cache for repeated neural TTS phrases (sub-40ms playback on cache hit)
interface CachedTtsAudio {
  audioBase64: string;
  voice: string;
  presetId: string;
  model: string;
  cachedAt: number;
}
const ttsAudioCache = new Map<string, CachedTtsAudio>();
const TTS_CACHE_MAX_ITEMS = 64;
const TTS_CACHE_TTL_MS = 15 * 60 * 1000;

function getCachedTts(key: string): CachedTtsAudio | null {
  const hit = ttsAudioCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > TTS_CACHE_TTL_MS) {
    ttsAudioCache.delete(key);
    return null;
  }
  // Refresh LRU order
  ttsAudioCache.delete(key);
  ttsAudioCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, value: CachedTtsAudio): void {
  if (ttsAudioCache.size >= TTS_CACHE_MAX_ITEMS) {
    const oldestKey = ttsAudioCache.keys().next().value;
    if (oldestKey) ttsAudioCache.delete(oldestKey);
  }
  ttsAudioCache.set(key, value);
}

async function startServer() {
  const app = express();
  const smallJson = express.json({ limit: '128kb' });
  const largeMediaJson = express.json({ limit: '16mb' });
  app.use((req, res, next) => {
    if (
      req.path === '/api/assistant/vision' ||
      req.path === '/api/assistant/transcribe' ||
      req.path === '/api/assistant/understand-audio' ||
      req.path === '/api/assistant/analyze-file'
    ) {
      largeMediaJson(req, res, next);
    } else {
      smallJson(req, res, next);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      capabilities: {
        adaptiveThinking: true,
        directAudioBrain: true,
        studioTranscription: true,
        expressiveTts: true,
        liveDuplexCall: Boolean(liveAi),
        liveWebSearchInCall: Boolean(liveAi),
        liveSpeechTranslator: Boolean(liveAi),
        documentPdfReader: true,
      },
    });
  });

  // 1) STUDIO NEURAL SPEECH-TO-TEXT (gemini-3.5-transcribe on v1beta)
  app.post('/api/assistant/transcribe', async (req, res) => {
    const body = (req.body ?? {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      locale?: unknown;
      contextHint?: unknown;
    };

    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanedBase64 = rawAudio.replace(/^data:audio\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (!cleanedBase64 || cleanedBase64.length < 100) {
      res.status(400).json({ error: 'Valid base64 audio is required.' });
      return;
    }

    if (!audioAi) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const mimeRaw = sanitizeString(body.mimeType, 48).toLowerCase().split(';')[0] ?? '';
    const allowedAudioMimes = new Set([
      'audio/wav',
      'audio/wave',
      'audio/x-wav',
      'audio/webm',
      'audio/mp3',
      'audio/mpeg',
      'audio/ogg',
      'audio/mp4',
      'audio/aac',
    ]);
    const mimeType = allowedAudioMimes.has(mimeRaw) ? mimeRaw : 'audio/wav';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const contextHint = sanitizeString(body.contextHint, 240);

    try {
      const promptText = [
        `Transcribe this spoken voice command cleanly and accurately (speaker locale: ${locale}, fluent in Hindi, Hinglish, and Indian English).`,
        'Output ONLY the exact spoken words in clean Roman script (natural Hinglish/English) with zero commentary, timestamps, or quotes.',
        'Filter out background fan/traffic noise and preserve Indian contact names, numbers, and times accurately.',
        contextHint ? `Likely contact/app hints: ${contextHint}` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const runTranscribe = () =>
        audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: cleanedBase64,
              mime_type: mimeType === 'audio/wave' || mimeType === 'audio/x-wav' ? 'audio/wav' : mimeType,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          store: false,
        });

      let interaction;
      try {
        interaction = await runTranscribe();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          interaction = await runTranscribe();
        } else {
          throw firstErr;
        }
      }

      const transcript = (interaction.output_text ?? '')
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!transcript) {
        res.status(422).json({ error: 'No clear speech was heard in the audio clip.' });
        return;
      }

      res.json({
        ok: true,
        transcript,
        model: 'gemini-3.5-transcribe',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to transcribe audio right now.';
      const status = message.includes('429') ? 429 : message.includes('503') ? 503 : 502;
      res.status(status).json({ error: message });
    }
  });

  // 2) DIRECT MULTIMODAL AUDIO-TO-BRAIN (Hears raw voice + tone + emotion + Hinglish in ONE call!)
  app.post('/api/assistant/understand-audio', async (req, res) => {
    const body = (req.body ?? {}) as {
      audioBase64?: unknown;
      mimeType?: unknown;
      assistantName?: unknown;
      greetingPrefix?: unknown;
      greetingMode?: unknown;
      gender?: unknown;
      locale?: unknown;
      depthMode?: unknown;
      persona?: unknown;
      recentTurns?: unknown;
      deviceSnapshot?: unknown;
    };

    const rawAudio = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const cleanedBase64 = rawAudio.replace(/^data:audio\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (!cleanedBase64 || cleanedBase64.length < 100) {
      res.status(400).json({ error: 'Valid base64 audio is required.' });
      return;
    }

    const mimeRaw = sanitizeString(body.mimeType, 48).toLowerCase().split(';')[0] ?? '';
    const allowedAudioMimes = new Set([
      'audio/wav',
      'audio/webm',
      'audio/mp3',
      'audio/mpeg',
      'audio/ogg',
      'audio/mp4',
    ]);
    const mimeType = allowedAudioMimes.has(mimeRaw) ? mimeRaw : 'audio/wav';

    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const greetingPrefix = sanitizeString(body.greetingPrefix, 40) || 'Yes Boss';
    const greetingMode = sanitizeString(body.greetingMode, 20) || 'always';
    const gender = sanitizeString(body.gender, 12) === 'female' ? 'female' : 'male';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const rawDepth = sanitizeString(body.depthMode, 12).toLowerCase();
    const depthMode: AiBrainDepthMode =
      rawDepth === 'fast' || rawDepth === 'deep' || rawDepth === 'max' ? rawDepth : 'auto';
    const rawPersona = sanitizeString(body.persona, 20).toLowerCase();
    const persona: AiPersonaMode =
      rawPersona === 'executive' ||
      rawPersona === 'tutor' ||
      rawPersona === 'coder' ||
      rawPersona === 'wellness'
        ? rawPersona
        : 'companion';

    const recentTurns = Array.isArray(body.recentTurns)
      ? body.recentTurns
          .slice(-16)
          .map((t) => {
            if (!t || typeof t !== 'object') return '';
            const rec = t as Record<string, unknown>;
            const u = sanitizeString(rec.utterance, 180);
            const r = sanitizeString(rec.reply, 260);
            return u ? `User: ${u}\n${assistantName}: ${r}` : '';
          })
          .filter(Boolean)
          .join('\n')
      : '';

    const snapshotObj =
      body.deviceSnapshot && typeof body.deviceSnapshot === 'object'
        ? (body.deviceSnapshot as Record<string, unknown>)
        : {};
    const snapshotJson = sanitizeString(JSON.stringify(snapshotObj), 4000);

    const isOngoingChat = recentTurns.length > 0;
    const greetingRule =
      greetingMode === 'off'
        ? 'Do NOT add any greeting prefix before replies.'
        : isOngoingChat
          ? `This is an ongoing conversation — speak naturally like a human without repeating "${greetingPrefix}" every turn.`
          : `Start spokenReply naturally with "${greetingPrefix}, " on the first greeting or action.`;

    const systemInstruction = buildMaxBrainSystemInstruction({
      assistantName,
      gender,
      locale,
      greetingRule,
      persona,
      audioInputMode: true,
    });

    const thinkingLevel =
      depthMode === 'max' ? 'xhigh' : depthMode === 'deep' ? 'high' : depthMode === 'fast' ? 'low' : 'medium';

    const contextPrompt = [
      `Device Snapshot: ${snapshotJson}`,
      recentTurns ? `Recent Conversation (oldest to newest):\n${recentTurns}` : '',
      'Listen carefully to the attached user voice recording, accurately fill `heardTranscript` with what they said, detect their emotion/tone from their voice, and return the complete structured JSON plan.',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const ai = createGeminiClient();
      const runAudioBrain = () =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: [
            {
              type: 'audio',
              mime_type: mimeType,
              data: cleanedBase64,
            },
            {
              type: 'text',
              text: contextPrompt,
            },
          ],
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinkingLevel },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_BRAIN_JSON_SCHEMA,
          },
          store: false,
        });

      let interaction;
      try {
        interaction = await runAudioBrain();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 700));
          interaction = await runAudioBrain();
        } else {
          throw firstErr;
        }
      }

      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Audio AI Brain returned an empty response.' });
        return;
      }

      let parsedRaw: unknown;
      try {
        parsedRaw = JSON.parse(rawText);
      } catch {
        const firstBrace = rawText.indexOf('{');
        const lastBrace = rawText.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsedRaw = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
        } else {
          throw new Error('Audio AI Brain returned malformed JSON.');
        }
      }

      const plan = normalizeAiBrainPlan(parsedRaw);
      plan.thinkingLevelUsed = thinkingLevel;

      if (plan.needsLiveSearch) {
        const liveQuery = plan.searchQuery || plan.heardTranscript || '';
        if (liveQuery) {
          const enriched = await runLiveSearchEnrichment({
            ai,
            query: liveQuery,
            assistantName,
            locale,
            greetingRule,
          });
          if (enriched) {
            plan.spokenReply = enriched.answer;
            plan.mode = plan.actions.length > 0 ? 'action' : 'live_search';
            plan.statusBadge = 'AI · Live Search';
            plan.sources = enriched.sources;
          }
        }
      }

      res.json({ ok: true, plan });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to process voice audio right now.';
      const status = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('429')
          ? 429
          : 502;
      res.status(status).json({ error: message });
    }
  });

  // 3) UPGRADED MAX AI BRAIN (Adaptive Thinking low -> xhigh, 16-turn memory, 5-action chaining, emotion + auto-memory!)
  app.post('/api/assistant/understand', async (req, res) => {
    const body = (req.body ?? {}) as {
      utterance?: unknown;
      assistantName?: unknown;
      greetingPrefix?: unknown;
      greetingMode?: unknown;
      gender?: unknown;
      locale?: unknown;
      depthMode?: unknown;
      persona?: unknown;
      recentTurns?: unknown;
      deviceSnapshot?: unknown;
    };

    const utterance = sanitizeString(body.utterance, 800);
    if (!utterance) {
      res.status(400).json({ error: 'Utterance is required.' });
      return;
    }

    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const greetingPrefix = sanitizeString(body.greetingPrefix, 40) || 'Yes Boss';
    const greetingMode = sanitizeString(body.greetingMode, 20) || 'always';
    const gender = sanitizeString(body.gender, 12) === 'female' ? 'female' : 'male';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const rawDepth = sanitizeString(body.depthMode, 12).toLowerCase();
    const depthMode: AiBrainDepthMode =
      rawDepth === 'fast' || rawDepth === 'deep' || rawDepth === 'max' ? rawDepth : 'auto';
    const rawPersona = sanitizeString(body.persona, 20).toLowerCase();
    const persona: AiPersonaMode =
      rawPersona === 'executive' ||
      rawPersona === 'tutor' ||
      rawPersona === 'coder' ||
      rawPersona === 'wellness'
        ? rawPersona
        : 'companion';

    const thinkingLevel = chooseAdaptiveThinkingLevel(utterance, depthMode);

    const recentTurns = Array.isArray(body.recentTurns)
      ? body.recentTurns
          .slice(-16)
          .map((t) => {
            if (!t || typeof t !== 'object') return '';
            const rec = t as Record<string, unknown>;
            const u = sanitizeString(rec.utterance, 200);
            const r = sanitizeString(rec.reply, 280);
            return u ? `User: ${u}\n${assistantName}: ${r}` : '';
          })
          .filter(Boolean)
          .join('\n')
      : '';

    const snapshotObj =
      body.deviceSnapshot && typeof body.deviceSnapshot === 'object'
        ? (body.deviceSnapshot as Record<string, unknown>)
        : {};
    const snapshotJson = sanitizeString(JSON.stringify(snapshotObj), 4000);

    const isOngoingChat = recentTurns.length > 0;
    const greetingRule =
      greetingMode === 'off'
        ? 'Do NOT add any greeting prefix before replies.'
        : isOngoingChat
          ? `This is an ongoing conversation — speak naturally like a human without repeating "${greetingPrefix}" every turn (only use "${greetingPrefix}" when acknowledging a fresh phone action).`
          : `Start spokenReply naturally with "${greetingPrefix}, " on the first greeting or action.`;

    const systemInstruction = buildMaxBrainSystemInstruction({
      assistantName,
      gender,
      locale,
      greetingRule,
      persona,
      audioInputMode: false,
    });

    const prompt = [
      `Device Snapshot: ${snapshotJson}`,
      recentTurns ? `Recent Conversation (oldest to newest):\n${recentTurns}` : '',
      `User just said: "${utterance}"`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const ai = createGeminiClient();

      const runUnderstand = () =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinkingLevel },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: AI_BRAIN_JSON_SCHEMA,
          },
          store: false,
        });

      let interaction;
      try {
        interaction = await runUnderstand();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          interaction = await runUnderstand();
        } else {
          throw firstErr;
        }
      }

      const rawText = (interaction.output_text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI Brain returned an empty response.' });
        return;
      }

      let parsedRaw: unknown;
      try {
        parsedRaw = JSON.parse(rawText);
      } catch {
        const firstBrace = rawText.indexOf('{');
        const lastBrace = rawText.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
          parsedRaw = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
        } else {
          throw new Error('AI Brain returned malformed JSON.');
        }
      }

      const plan = normalizeAiBrainPlan(parsedRaw);
      plan.thinkingLevelUsed = thinkingLevel;

      if (plan.needsLiveSearch) {
        const liveQuery = plan.searchQuery || utterance;
        const enriched = await runLiveSearchEnrichment({
          ai,
          query: liveQuery,
          assistantName,
          locale,
          greetingRule,
        });
        if (enriched) {
          plan.spokenReply = enriched.answer;
          plan.mode = plan.actions.length > 0 ? 'action' : 'live_search';
          plan.statusBadge = 'AI · Live Search';
          plan.sources = enriched.sources;
        }
      }

      res.json({ ok: true, plan });
    } catch (err) {
      let message =
        err instanceof Error ? err.message : 'Unable to reach Jarvis Online AI Brain.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw error message
      }
      const status =
        message.includes('GEMINI_API_KEY') || message.includes('high demand')
          ? 503
          : message.includes('429')
            ? 429
            : 502;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/vision', async (req, res) => {
    const body = (req.body ?? {}) as {
      imageBase64?: unknown;
      mimeType?: unknown;
      prompt?: unknown;
      assistantName?: unknown;
      locale?: unknown;
    };

    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const cleanedBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (!cleanedBase64 || cleanedBase64.length < 100) {
      res.status(400).json({ error: 'Valid base64 image is required.' });
      return;
    }

    const mimeRaw = sanitizeString(body.mimeType, 40).toLowerCase();
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const mimeType = allowedMimes.has(mimeRaw) ? mimeRaw : 'image/jpeg';
    const userPrompt =
      sanitizeString(body.prompt, 320) ||
      'Is photo mein kya dikh raha hai? Agar koi text, bill, dawai, ya sawaal hai to clearly explain karo.';
    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';

    try {
      const ai = createGeminiClient();
      const runVision = () =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: cleanedBase64,
            },
            {
              type: 'text',
              text: userPrompt,
            },
          ],
          system_instruction:
            `You are ${assistantName}, a sharp visual AI assistant (${locale}) helping the user understand what their phone camera sees. ` +
            'Identify objects, read text/bills/documents/labels accurately, solve math or explain concepts clearly. ' +
            'Reply in natural conversational Hinglish if the prompt is in Hindi/Hinglish, otherwise crisp English. ' +
            'Keep the answer clear and spoken-friendly (2 to 4 short sentences, no markdown or asterisks).',
          generation_config: { thinking_level: 'medium' },
          store: false,
        });

      let interaction;
      try {
        interaction = await runVision();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          interaction = await runVision();
        } else {
          throw firstErr;
        }
      }

      const answer = (interaction.output_text ?? '')
        .replace(/[*`#]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!answer) {
        res.status(502).json({ error: 'Vision AI returned an empty analysis.' });
        return;
      }

      res.json({
        ok: true,
        answer,
        statusBadge: 'AI · Vision',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to analyze camera photo right now.';
      const status = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('429')
          ? 429
          : 502;
      res.status(status).json({ error: message });
    }
  });

  // 4) AI DOCUMENT, PDF, BILL, AUDIO & IMAGE READER (/api/assistant/analyze-file)
  app.post('/api/assistant/analyze-file', async (req, res) => {
    const body = (req.body ?? {}) as {
      fileBase64?: unknown;
      mimeType?: unknown;
      fileName?: unknown;
      prompt?: unknown;
      assistantName?: unknown;
      locale?: unknown;
    };

    const rawFile = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
    const cleanedBase64 = rawFile.replace(/^data:[a-zA-Z0-9/+.-]+;base64,/, '');
    if (!cleanedBase64 || cleanedBase64.length < 32) {
      res.status(400).json({ error: 'Valid base64 document or media file is required.' });
      return;
    }

    const mimeRaw = sanitizeString(body.mimeType, 64).toLowerCase().split(';')[0] ?? '';
    const fileName = sanitizeString(body.fileName, 120) || 'document';
    const userPrompt =
      sanitizeString(body.prompt, 400) ||
      'Is file/document ko dhyaan se padh kar simple Hinglish/English me summary, key points, aur important action items batao.';
    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';

    const FILE_ANALYSIS_SCHEMA = {
      type: 'object',
      properties: {
        documentType: {
          type: 'string',
          description: 'Short label like PDF Report, Invoice/Bill, Resume, Study Notes, Medical Prescription, Screenshot, Audio Note, etc.',
        },
        spokenSummary: {
          type: 'string',
          description: 'Clear, natural spoken summary (2 to 5 concise sentences, zero markdown/asterisks) answering the user prompt.',
        },
        keyPoints: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 5 crisp, high-value bullet takeaways extracted from the file.',
        },
        actionItems: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 4 concrete next steps, deadlines, amounts due, or tasks found in the file.',
        },
      },
      required: ['documentType', 'spokenSummary', 'keyPoints', 'actionItems'],
    };

    let inputBlocks: Array<Record<string, unknown>>;
    if (mimeRaw === 'application/pdf') {
      inputBlocks = [
        { type: 'document', mime_type: 'application/pdf', data: cleanedBase64 },
        { type: 'text', text: `File: ${fileName}\nUser request: ${userPrompt}` },
      ];
    } else if (mimeRaw.startsWith('image/')) {
      const safeImageMime = new Set(['image/jpeg', 'image/png', 'image/webp']).has(mimeRaw)
        ? mimeRaw
        : 'image/jpeg';
      inputBlocks = [
        { type: 'image', mime_type: safeImageMime, data: cleanedBase64 },
        { type: 'text', text: `Image: ${fileName}\nUser request: ${userPrompt}` },
      ];
    } else if (mimeRaw.startsWith('audio/')) {
      inputBlocks = [
        { type: 'audio', mime_type: mimeRaw, data: cleanedBase64 },
        { type: 'text', text: `Audio clip: ${fileName}\nUser request: ${userPrompt}` },
      ];
    } else {
      // Plain text, CSV, Markdown, JSON — decode UTF-8 safely
      let decodedText = '';
      try {
        decodedText = Buffer.from(cleanedBase64, 'base64').toString('utf-8').slice(0, 28000);
      } catch {
        res.status(400).json({ error: 'Unsupported file format. Please upload PDF, Image, Audio, or Text/CSV.' });
        return;
      }
      inputBlocks = [
        {
          type: 'text',
          text: `Document (${fileName}, ${mimeRaw || 'text/plain'}):\n\n${decodedText}\n\nUser request: ${userPrompt}`,
        },
      ];
    }

    try {
      const ai = createGeminiClient();
      const runAnalyze = () =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: inputBlocks as never,
          system_instruction:
            `You are ${assistantName}, a super-sharp personal document, PDF, bill, resume, and study analyst (${locale}). ` +
            'Read the uploaded file thoroughly — extract exact figures, dates, names, due amounts, or core concepts accurately. ' +
            'Write `spokenSummary` in natural conversational Hinglish if the prompt is in Hindi/Hinglish, else crisp English (no markdown or asterisks).',
          generation_config: { thinking_level: 'high' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: FILE_ANALYSIS_SCHEMA,
          },
          store: false,
        });

      let interaction;
      try {
        interaction = await runAnalyze();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          interaction = await runAnalyze();
        } else {
          throw firstErr;
        }
      }

      const raw = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(raw) as {
        documentType?: string;
        spokenSummary?: string;
        keyPoints?: unknown;
        actionItems?: unknown;
      };

      const spokenSummary = sanitizeString(parsed.spokenSummary, 900).replace(/[*_`#]/g, '');
      if (!spokenSummary) {
        res.status(502).json({ error: 'Document AI returned an empty analysis.' });
        return;
      }

      const keyPoints = Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map((x) => sanitizeString(x, 220)).filter(Boolean).slice(0, 5)
        : [];
      const actionItems = Array.isArray(parsed.actionItems)
        ? parsed.actionItems.map((x) => sanitizeString(x, 220)).filter(Boolean).slice(0, 4)
        : [];

      res.json({
        ok: true,
        documentType: sanitizeString(parsed.documentType, 60) || 'Document',
        spokenSummary,
        keyPoints,
        actionItems,
        statusBadge: 'AI · Document Reader',
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to analyze this file right now.';
      const status = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('429')
          ? 429
          : 502;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/translate', async (req, res) => {
    const body = (req.body ?? {}) as {
      text?: unknown;
      targetLanguage?: unknown;
      sourceLanguage?: unknown;
    };

    const text = sanitizeString(body.text, 500);
    const targetLanguage = sanitizeString(body.targetLanguage, 48) || 'English';
    const sourceLanguage = sanitizeString(body.sourceLanguage, 48) || 'auto';

    if (!text) {
      res.status(400).json({ error: 'Text to translate is required.' });
      return;
    }

    const TRANSLATE_SCHEMA = {
      type: 'object',
      properties: {
        translatedText: { type: 'string' },
        pronunciationHint: {
          type: 'string',
          description: 'Easy-to-read Roman phonetic pronunciation when target script is non-Latin, else empty string.',
        },
        detectedSourceLang: { type: 'string' },
        targetLanguage: { type: 'string' },
        targetLocaleTag: {
          type: 'string',
          description: 'BCP-47 locale tag for TTS (e.g., en-US, hi-IN, bn-IN, ta-IN, mr-IN, gu-IN, ar-SA, fr-FR, es-ES, ja-JP).',
        },
      },
      required: [
        'translatedText',
        'pronunciationHint',
        'detectedSourceLang',
        'targetLanguage',
        'targetLocaleTag',
      ],
    };

    try {
      const ai = createGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Source language: ${sourceLanguage}\nTarget language: ${targetLanguage}\nPhrase to translate: "${text}"`,
        system_instruction:
          'You are a fast, accurate real-time voice interpreter. Translate naturally as spoken by a native speaker, preserving tone and politeness. Never add markdown or commentary.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: TRANSLATE_SCHEMA,
        },
        store: false,
      });

      const raw = (interaction.output_text ?? '').trim();
      const parsed = JSON.parse(raw) as {
        translatedText?: string;
        pronunciationHint?: string;
        detectedSourceLang?: string;
        targetLanguage?: string;
        targetLocaleTag?: string;
      };

      const translatedText = sanitizeString(parsed.translatedText, 500);
      if (!translatedText) {
        res.status(502).json({ error: 'Translator returned empty output.' });
        return;
      }

      res.json({
        ok: true,
        translatedText,
        pronunciationHint: sanitizeString(parsed.pronunciationHint, 300),
        detectedSourceLang: sanitizeString(parsed.detectedSourceLang, 40) || sourceLanguage,
        targetLanguage: sanitizeString(parsed.targetLanguage, 48) || targetLanguage,
        targetLocaleTag: sanitizeString(parsed.targetLocaleTag, 16) || 'en-US',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to translate right now.';
      const status = message.includes('429') ? 429 : message.includes('503') ? 503 : 502;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/converse', async (req, res) => {
    const body = (req.body ?? {}) as ConverseBody;
    const utterance = sanitizeString(body.utterance, 400);
    if (!utterance) {
      res.status(400).json({ error: 'Utterance is required.' });
      return;
    }

    const lockMode = sanitizeString(body.lockMode, 32) || 'unlocked';
    const hasPendingConfirmation = Boolean(body.hasPendingConfirmation);
    const greetingPrefix = sanitizeString(body.greetingPrefix, 40) || 'Yes Boss';
    const greetingMode = sanitizeString(body.greetingMode, 20) || 'always';
    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const assistantGender =
      sanitizeString(body.assistantGender, 12) === 'female' ? 'female' : 'male';

    const recentTurns = Array.isArray(body.recentTurns)
      ? body.recentTurns
          .slice(-6)
          .map((t) => {
            if (!t || typeof t !== 'object') return '';
            const rec = t as Record<string, unknown>;
            const u = sanitizeString(rec.utterance, 160);
            const r = sanitizeString(rec.reply, 200);
            return u ? `User: ${u}\n${assistantName}: ${r}` : '';
          })
          .filter(Boolean)
          .join('\n')
      : '';

    const contextObj =
      body.deviceContext && typeof body.deviceContext === 'object'
        ? (body.deviceContext as Record<string, unknown>)
        : {};

    const contactsSummary = sanitizeString(JSON.stringify(contextObj.contacts ?? []), 1200);
    const inboxSummary = sanitizeString(JSON.stringify(contextObj.inbox ?? []), 2400);
    const appsSummary = sanitizeString(JSON.stringify(contextObj.apps ?? []), 600);
    const utilitiesSummary = sanitizeString(JSON.stringify(contextObj.utilities ?? {}), 800);

    try {
      const ai = createGeminiClient();
      const prompt = [
        `Device Lock State: ${lockMode}`,
        `Awaiting Confirmation Prompt: ${hasPendingConfirmation}`,
        `Contacts: ${contactsSummary}`,
        `Active Notifications / Inbox: ${inboxSummary}`,
        `Installed Apps: ${appsSummary}`,
        `Alarms/Reminders/Media: ${utilitiesSummary}`,
        recentTurns ? `Recent Conversation:\n${recentTurns}` : '',
        `Current User Utterance: ${utterance}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const greetingDirective =
        greetingMode === 'off'
          ? 'Do not add a greeting prefix before replies.'
          : `Begin every spokenReply with "${greetingPrefix}, " naturally before giving the answer.`;

      const callGemini = () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: INTENT_RESPONSE_SCHEMA,
            systemInstruction:
              `You are ${assistantName}, a sharp, loyal ${assistantGender} personal Android mobile voice assistant fluent in natural Hinglish and English. ` +
              `${greetingDirective} ` +
              'Strictly focus on mobile phone tasks: reading emails/SMS/WhatsApp/missed calls by sender, replying to messages, giving a morning briefing, making calls, sending SMS/WhatsApp, opening apps, setting alarms/reminders, and controlling media playback. ' +
              'Always match the user language (reply in crisp natural Hinglish if they speak Hindi/Hinglish, or natural English if they speak English). ' +
              'When Awaiting Confirmation Prompt is true and the user says yes/haan/bhej do/kar do, return intent ConfirmAction; if they say no/nahi/cancel/mat bhejo, return CancelAction. ' +
              'For ReadInbox or MorningBriefing, summarize actual unread senders and key details from Active Notifications in spokenReply. ' +
              'Keep spokenReply concise (1-2 natural spoken sentences suitable for Text-to-Speech).',
          },
        });

      let response;
      try {
        response = await callGemini();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          response = await callGemini();
        } else {
          throw firstErr;
        }
      }

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, result: parsed });
    } catch (err) {
      let message =
        err instanceof Error ? err.message : 'Unable to reach Gemini assistant service.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep original non-JSON error message
      }
      const status =
        message.includes('GEMINI_API_KEY') || message.includes('high demand')
          ? 503
          : message.includes('429')
            ? 429
            : 502;
      res.status(status).json({ error: message });
    }
  });

  // 4) EXPRESSIVE EMOTION-ADAPTIVE STUDIO NEURAL TTS (gemini-3.8-flash-tts + gemini-3.8-flash-lite-tts)
  app.post('/api/assistant/tts', async (req, res) => {
    const body = (req.body ?? {}) as {
      text?: unknown;
      gender?: unknown;
      presetId?: unknown;
      locale?: unknown;
      voiceStyleHint?: unknown;
      expressiveMode?: unknown;
    };

    const cleanText = sanitizeTtsText(typeof body.text === 'string' ? body.text : '', 650);
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    if (!audioAi) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const gender = body.gender === 'female' ? 'female' : 'male';
    const requestedPresetId = typeof body.presetId === 'string' ? body.presetId.trim() : '';
    const preset =
      resolvePresetById(requestedPresetId) ?? resolveRealisticVoicePreset(gender, requestedPresetId);
    const ttsLanguage = resolveTtsLanguageTag(typeof body.locale === 'string' ? body.locale : 'en-IN');
    const styleHint = sanitizeString(body.voiceStyleHint, 160);
    const useExpressive = Boolean(body.expressiveMode);

    const combinedStyle = styleHint
      ? `${preset.styleInstruction}. Expressive delivery for this reply: ${styleHint}.`
      : preset.styleInstruction;

    const primaryModel = useExpressive ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
    const ttsCacheKey = `${primaryModel}|${preset.id}|${ttsLanguage}|${styleHint.slice(0, 60)}|${cleanText}`;
    const cachedHit = getCachedTts(ttsCacheKey);
    if (cachedHit) {
      res.json({
        ok: true,
        audioBase64: cachedHit.audioBase64,
        mimeType: 'audio/wav',
        voice: cachedHit.voice,
        presetId: cachedHit.presetId,
        model: cachedHit.model,
        cached: true,
      });
      return;
    }

    const synthesizeWithModel = (modelName: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts') =>
      audioAi.interactions.create({
        model: modelName,
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [
              {
                type: 'speech_metadata',
                style: combinedStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: ttsLanguage,
              voice: preset.geminiVoice,
            },
          ],
        },
        store: false,
      });

    try {
      let interaction;
      let usedModel: string = primaryModel;
      try {
        interaction = await synthesizeWithModel(primaryModel);
      } catch (firstErr) {
        if (primaryModel === 'gemini-3.8-flash-tts') {
          usedModel = 'gemini-3.8-flash-lite-tts';
          interaction = await synthesizeWithModel('gemini-3.8-flash-lite-tts');
        } else {
          const firstMsg = firstErr instanceof Error ? firstErr.message : '';
          if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
            await new Promise((resolve) => setTimeout(resolve, 700));
            interaction = await synthesizeWithModel('gemini-3.8-flash-lite-tts');
          } else {
            throw firstErr;
          }
        }
      }

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        res.status(502).json({ error: 'Neural TTS returned empty audio data.' });
        return;
      }

      setCachedTts(ttsCacheKey, {
        audioBase64: audioData,
        voice: preset.geminiVoice,
        presetId: preset.id,
        model: usedModel,
        cachedAt: Date.now(),
      });

      res.json({
        ok: true,
        audioBase64: audioData,
        mimeType: 'audio/wav',
        voice: preset.geminiVoice,
        presetId: preset.id,
        model: usedModel,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to synthesize realistic voice audio.';
      const status = message.includes('429') ? 429 : message.includes('503') ? 503 : 502;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/search', async (req, res) => {
    const body = (req.body ?? {}) as {
      query?: unknown;
      assistantName?: unknown;
      locale?: unknown;
    };
    const query = sanitizeString(body.query, 320);
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }

    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';

    try {
      const ai = createGeminiClient();
      const enriched = await runLiveSearchEnrichment({
        ai,
        query,
        assistantName,
        locale,
        greetingRule: '',
      });

      if (!enriched) {
        res.status(502).json({ error: 'Live search returned an empty answer.' });
        return;
      }

      res.json({
        ok: true,
        answer: enriched.answer,
        sources: enriched.sources,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach live web search service.';
      const status = message.includes('GEMINI_API_KEY')
        ? 503
        : message.includes('429')
          ? 429
          : 502;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/youtube-resolve', async (req, res) => {
    const body = (req.body ?? {}) as { query?: unknown };
    const query = sanitizeString(body.query, 140);
    if (!query) {
      res.status(400).json({ error: 'Query is required.' });
      return;
    }

    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const ytRes = await fetch(searchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
        },
      });
      clearTimeout(timeout);

      if (!ytRes.ok) {
        res.json({ ok: false, watchUrl: null, searchUrl });
        return;
      }

      const html = await ytRes.text();
      const match = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
      const videoId = match?.[1] ?? null;
      res.json({
        ok: Boolean(videoId),
        videoId,
        watchUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
        searchUrl,
      });
    } catch {
      res.json({ ok: false, watchUrl: null, searchUrl });
    }
  });

  // Mount Autonomous Agent, Deep Research, Real Google Workspace, and Proactive Morning Briefing routers
  app.use('/api/workspace', createWorkspaceRouter());
  app.use('/api/research', createDeepResearchRouter(createGeminiClient));
  app.use('/api/agent', createAutonomousAgentRouter(createGeminiClient));
  app.use('/api/briefing', createBriefingRouter(createGeminiClient));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Create HTTP server so we can attach Real-Time Gemini Live WebSocket Bridges on /api/live-voice & /api/live-translate
  const server = http.createServer(app);
  const liveWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const translateWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url ?? '';
    if (reqUrl.startsWith('/api/live-voice')) {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    } else if (reqUrl.startsWith('/api/live-translate')) {
      translateWss.handleUpgrade(request, socket, head, (ws) => {
        translateWss.emit('connection', ws, request);
      });
    }
  });

  liveWss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<NonNullable<typeof liveAi>['live']['connect']>> | null =
      null;
    let isClosing = false;
    let activeAssistantName = 'Jarvis';
    let activeLocale = 'en-IN';
    let activeWorkspaceToken: string | null = null;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeLiveSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'start') {
        if (!liveAi) {
          sendJson({ type: 'error', message: 'GEMINI_API_KEY is not configured on the server.' });
          return;
        }
        closeLiveSession();

        const assistantName = sanitizeString(msg.assistantName, 32) || 'Jarvis';
        activeAssistantName = assistantName;
        const gender = sanitizeString(msg.gender, 12) === 'female' ? 'female' : 'male';
        const requestedVoice = sanitizeString(msg.voiceName, 24);
        const voiceName = ALLOWED_LIVE_VOICES.has(requestedVoice)
          ? requestedVoice
          : gender === 'female'
            ? 'Kore'
            : 'Charon';
        const locale = sanitizeString(msg.locale, 16) || 'en-IN';
        activeLocale = locale;
        const greetingPrefix = sanitizeString(msg.greetingPrefix, 40) || 'Yes Boss';
        const rawPersona = sanitizeString(msg.persona, 20).toLowerCase();
        const persona: AiPersonaMode =
          rawPersona === 'executive' ||
          rawPersona === 'tutor' ||
          rawPersona === 'coder' ||
          rawPersona === 'wellness'
            ? rawPersona
            : 'companion';
        const rawThink = sanitizeString(msg.thinkingLevel, 16).toLowerCase();
        const proactiveMode = Boolean(msg.proactiveMode);
        const memoriesText = sanitizeString(msg.memoriesSummary, 1600);
        activeWorkspaceToken =
          typeof msg.workspaceToken === 'string' && msg.workspaceToken.trim().length > 10
            ? msg.workspaceToken.trim()
            : null;

        const liveSystemInstruction = [
          `You are ${assistantName}, a super-intelligent, ultra-warm, lifelike ${gender} personal AI Agent & voice companion in a LIVE real-time voice call with the user (locale: ${locale}).`,
          resolvePersonaInstruction(persona),
          'LIVE CALL STYLE:',
          '- Speak naturally like a close human friend and genius assistant on a real phone call! Match the user language effortlessly: warm conversational Hinglish if they speak Hindi/Hinglish, crisp natural English if they speak English.',
          '- Keep replies lively, concise, and conversational (1 to 3 short spoken sentences per turn unless they ask for a detailed explanation) so back-and-forth talk feels instant and real.',
          `- Greet them warmly on the very first turn (e.g. "${greetingPrefix}, main live hoon — boliye kya karna hai?").`,
          '- If the user turns on their camera OR shares their screen, watch what they show you and explain clearly.',
          '- LIVE INTERNET & WORKSPACE TOOLS:',
          '  * For current weather, news, cricket scores, prices, or live facts -> call `search_web_live`.',
          '  * For checking real emails -> call `check_gmail_live`. For today schedule/meetings -> call `check_calendar_live`. For Drive documents -> call `search_drive_live`.',
          '  * If the user wants to SEND an email or CREATE a calendar event -> NEVER pretend it is already sent; call `draft_workspace_action` so the user can review and confirm on screen!',
          '  * For multi-step goals combining multiple tools -> call `run_agent_mission`. For deep detailed web reports -> call `start_deep_research`.',
          '  * For smartphone actions (torch, DND, alarm, timer, call, WhatsApp, open app, play music, routine), memories, reminders, or expenses -> call the matching tool immediately.',
          memoriesText ? `Known Personal Memories about the User:\n${memoriesText}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const thinkingConfig =
          rawThink === 'high'
            ? { thinkingLevel: ThinkingLevel.HIGH }
            : rawThink === 'medium'
              ? { thinkingLevel: ThinkingLevel.MEDIUM }
              : rawThink === 'low'
                ? { thinkingLevel: ThinkingLevel.LOW }
                : undefined;

        try {
          sendJson({ type: 'status', status: 'connecting' });
          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              ...(thinkingConfig ? { thinkingConfig } : {}),
              ...(proactiveMode
                ? { proactivity: { proactiveAudio: true, proactiveVideo: true } }
                : {}),
              tools: [{ functionDeclarations: LIVE_VOICE_TOOLS }],
              systemInstruction: liveSystemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendJson({ type: 'ready', voiceName, model: 'gemini-4-live', proactiveMode });
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosing) return;
                const sc = message.serverContent;

                if (sc?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }

                if (sc?.inputTranscription?.text) {
                  sendJson({ type: 'input_transcript', text: sc.inputTranscription.text });
                }

                if (sc?.outputTranscription?.text) {
                  sendJson({ type: 'output_transcript', text: sc.outputTranscription.text });
                }

                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (sc?.turnComplete) {
                  sendJson({ type: 'turn_complete' });
                }

                if (sc?.interactionStatus) {
                  sendJson({ type: 'interaction_status', status: sc.interactionStatus });
                }

                // Handle tool calls: execute search_web_live server-side with REAL Google Search, and forward device tools to client!
                const toolCalls = message.toolCall?.functionCalls ?? [];
                if (toolCalls.length > 0 && liveSession) {
                  const sessionRef = liveSession;
                  const immediateResponses: Array<{
                    id?: string;
                    name?: string;
                    response: Record<string, unknown>;
                  }> = [];

                  for (const call of toolCalls) {
                    if (call.name === 'search_web_live') {
                      const rawQuery = sanitizeString(
                        (call.args as Record<string, unknown> | undefined)?.query,
                        280
                      );
                      sendJson({
                        type: 'tool_call',
                        id: call.id,
                        name: call.name,
                        args: { query: rawQuery },
                      });
                      void (async () => {
                        try {
                          const ai = createGeminiClient();
                          const enriched = rawQuery
                            ? await runLiveSearchEnrichment({
                                ai,
                                query: rawQuery,
                                assistantName: activeAssistantName,
                                locale: activeLocale,
                                greetingRule: '',
                              })
                            : null;
                          if (enriched && !isClosing) {
                            sendJson({
                              type: 'live_search_result',
                              query: rawQuery,
                              answer: enriched.answer,
                              sources: enriched.sources,
                            });
                          }
                          if (!isClosing && liveSession === sessionRef) {
                            sessionRef.sendToolResponse({
                              functionResponses: [
                                {
                                  id: call.id,
                                  name: call.name,
                                  response: enriched
                                    ? {
                                        ok: true,
                                        liveSummary: enriched.answer,
                                        sources: enriched.sources.map((s) => s.title),
                                      }
                                    : {
                                        ok: false,
                                        error: 'No live search results found for this query.',
                                      },
                                },
                              ],
                            });
                          }
                        } catch {
                          if (!isClosing && liveSession === sessionRef) {
                            try {
                              sessionRef.sendToolResponse({
                                functionResponses: [
                                  {
                                    id: call.id,
                                    name: call.name,
                                    response: { ok: false, error: 'Live web search temporarily unavailable.' },
                                  },
                                ],
                              });
                            } catch {
                              // ignore if closing
                            }
                          }
                        }
                      })();
                    } else if (
                      call.name === 'check_gmail_live' ||
                      call.name === 'check_calendar_live' ||
                      call.name === 'search_drive_live'
                    ) {
                      const callArgs = (call.args && typeof call.args === 'object'
                        ? call.args
                        : {}) as Record<string, unknown>;
                      sendJson({
                        type: 'tool_call',
                        id: call.id,
                        name: call.name,
                        args: callArgs,
                      });
                      void (async () => {
                        if (!activeWorkspaceToken) {
                          if (!isClosing && liveSession === sessionRef) {
                            sessionRef.sendToolResponse({
                              functionResponses: [
                                {
                                  id: call.id,
                                  name: call.name,
                                  response: {
                                    ok: false,
                                    error:
                                      'Google Workspace is not connected yet. Tell the user to tap Connect Google Workspace on screen.',
                                  },
                                },
                              ],
                            });
                          }
                          return;
                        }
                        try {
                          let data: unknown;
                          if (call.name === 'check_gmail_live') {
                            const emails = await listGmailMessages(activeWorkspaceToken, {
                              query: sanitizeString(callArgs.query, 140),
                              unreadOnly: Boolean(callArgs.unreadOnly),
                              maxResults: 6,
                            });
                            data = { ok: true, count: emails.length, emails };
                          } else if (call.name === 'check_calendar_live') {
                            const days = Math.max(
                              1,
                              Math.min(14, Number(callArgs.daysAhead ?? 2) || 2)
                            );
                            const start = new Date();
                            start.setHours(0, 0, 0, 0);
                            const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
                            const events = await listCalendarEvents(activeWorkspaceToken, {
                              timeMin: start.toISOString(),
                              timeMax: end.toISOString(),
                              maxResults: 8,
                            });
                            data = { ok: true, count: events.length, events };
                          } else {
                            const files = await searchDriveFiles(activeWorkspaceToken, {
                              query: sanitizeString(callArgs.query, 140),
                              maxResults: 6,
                            });
                            data = { ok: true, count: files.length, files };
                          }

                          sendJson({
                            type: 'workspace_tool_result',
                            name: call.name,
                            data,
                          });
                          if (!isClosing && liveSession === sessionRef) {
                            sessionRef.sendToolResponse({
                              functionResponses: [
                                {
                                  id: call.id,
                                  name: call.name,
                                  response: data as Record<string, unknown>,
                                },
                              ],
                            });
                          }
                        } catch (err) {
                          if (!isClosing && liveSession === sessionRef) {
                            sessionRef.sendToolResponse({
                              functionResponses: [
                                {
                                  id: call.id,
                                  name: call.name,
                                  response: {
                                    ok: false,
                                    error:
                                      err instanceof Error
                                        ? err.message
                                        : 'Workspace tool lookup failed.',
                                  },
                                },
                              ],
                            });
                          }
                        }
                      })();
                    } else {
                      sendJson({
                        type: 'tool_call',
                        id: call.id,
                        name: call.name,
                        args: call.args ?? {},
                      });
                      immediateResponses.push({
                        id: call.id,
                        name: call.name,
                        response: {
                          ok: true,
                          executed: true,
                          note:
                            call.name === 'draft_workspace_action'
                              ? 'Draft opened on user screen for explicit confirmation.'
                              : 'Dispatched to Jarvis workspace and paired device.',
                        },
                      });
                    }
                  }

                  if (immediateResponses.length > 0) {
                    try {
                      sessionRef.sendToolResponse({ functionResponses: immediateResponses });
                    } catch {
                      // ignore if closing
                    }
                  }
                }
              },
              onerror: (errEvent) => {
                sendJson({
                  type: 'error',
                  message:
                    errEvent?.message || 'Live voice connection encountered an error.',
                });
              },
              onclose: () => {
                if (!isClosing) {
                  sendJson({ type: 'closed' });
                }
              },
            },
          });
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Unable to start Gemini Live voice session.';
          sendJson({ type: 'error', message });
        }
        return;
      }

      if (type === 'audio' && liveSession && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (type === 'video' && liveSession && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (type === 'text' && liveSession && typeof msg.text === 'string' && msg.text.trim()) {
        try {
          liveSession.sendRealtimeInput({
            text: msg.text.trim().slice(0, 600),
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (type === 'context_update' && liveSession) {
        const nextPersonaRaw = sanitizeString(msg.persona, 20).toLowerCase();
        const nextPersona: AiPersonaMode =
          nextPersonaRaw === 'executive' ||
          nextPersonaRaw === 'tutor' ||
          nextPersonaRaw === 'coder' ||
          nextPersonaRaw === 'wellness'
            ? nextPersonaRaw
            : 'companion';
        const assistantName = sanitizeString(msg.assistantName, 32) || activeAssistantName;
        try {
          liveSession.sendContextUpdate({
            systemInstruction: `Switch persona now for ${assistantName}. ${resolvePersonaInstruction(nextPersona)}`,
          });
        } catch {
          // ignore if unsupported
        }
        return;
      }

      if (type === 'workspace_token') {
        activeWorkspaceToken =
          typeof msg.workspaceToken === 'string' && msg.workspaceToken.trim().length > 10
            ? msg.workspaceToken.trim()
            : null;
        return;
      }

      if (type === 'stop') {
        activeWorkspaceToken = null;
        closeLiveSession();
        sendJson({ type: 'closed' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeLiveSession();
    });
  });

  // Real-Time Speech-to-Speech Live Interpreter WebSocket Bridge (gemini-4-live-translate on v1beta)
  translateWss.on('connection', (clientWs: WebSocket) => {
    let translateSession: Awaited<ReturnType<NonNullable<typeof liveAi>['live']['connect']>> | null =
      null;
    let isClosing = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeTranslateSession = () => {
      if (translateSession) {
        try {
          translateSession.close();
        } catch {
          // ignore close errors
        }
        translateSession = null;
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'start') {
        if (!liveAi) {
          sendJson({ type: 'error', message: 'GEMINI_API_KEY is not configured on the server.' });
          return;
        }
        closeTranslateSession();

        const rawPrefix = sanitizeString(msg.targetLanguageCode, 12).toLowerCase().split('-')[0] ?? 'en';
        const normalizedTarget = rawPrefix === 'cmn' ? 'zh' : rawPrefix;
        const targetLanguageCode = ALLOWED_TRANSLATE_LANG_CODES.has(normalizedTarget) ? normalizedTarget : 'en';
        const mirrorVoice = msg.mirrorVoice !== false;
        const requestedVoice = sanitizeString(msg.voiceName, 24);
        const presetVoice = ALLOWED_LIVE_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

        try {
          sendJson({ type: 'status', status: 'connecting' });
          translateSession = await liveAi.live.connect({
            model: 'gemini-4-live-translate',
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              translationConfig: {
                targetLanguageCode,
                echoTargetLanguage: false,
              },
              ...(mirrorVoice
                ? {}
                : {
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: { voiceName: presetVoice },
                      },
                    },
                  }),
            },
            callbacks: {
              onopen: () => {
                sendJson({
                  type: 'ready',
                  model: 'gemini-4-live-translate',
                  targetLanguageCode,
                  voiceName: mirrorVoice ? 'Voice Mirror' : presetVoice,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosing) return;
                const sc = message.serverContent;
                if (sc?.interrupted) sendJson({ type: 'interrupted' });
                if (sc?.inputTranscription?.text) {
                  sendJson({ type: 'input_transcript', text: sc.inputTranscription.text });
                }
                if (sc?.outputTranscription?.text) {
                  sendJson({ type: 'output_transcript', text: sc.outputTranscription.text });
                }
                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (sc?.turnComplete) sendJson({ type: 'turn_complete' });
              },
              onerror: (errEvent) => {
                sendJson({
                  type: 'error',
                  message: errEvent?.message || 'Live interpreter connection encountered an error.',
                });
              },
              onclose: () => {
                if (!isClosing) sendJson({ type: 'closed' });
              },
            },
          });
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Unable to start Gemini Live Translate session.';
          sendJson({ type: 'error', message });
        }
        return;
      }

      if (type === 'audio' && translateSession && typeof msg.data === 'string' && msg.data.length > 0) {
        try {
          translateSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (type === 'stop') {
        closeTranslateSession();
        sendJson({ type: 'closed' });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      closeTranslateSession();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VoiceAssist Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
