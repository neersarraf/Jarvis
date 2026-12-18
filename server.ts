import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  resolvePresetById,
  resolveRealisticVoicePreset,
  resolveTtsLanguageTag,
  sanitizeTtsText,
} from './src/engine/realisticVoice';
import { AI_BRAIN_JSON_SCHEMA, normalizeAiBrainPlan } from './src/engine/aiBrain';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Audio TTS requires v1beta (SDK 3.0+ defaults to v1). Initialized once at module scope.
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

async function startServer() {
  const app = express();
  const smallJson = express.json({ limit: '64kb' });
  const visionJson = express.json({ limit: '6mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/assistant/vision') {
      visionJson(req, res, next);
    } else {
      smallJson(req, res, next);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/assistant/understand', async (req, res) => {
    const body = (req.body ?? {}) as {
      utterance?: unknown;
      assistantName?: unknown;
      greetingPrefix?: unknown;
      greetingMode?: unknown;
      gender?: unknown;
      locale?: unknown;
      recentTurns?: unknown;
      deviceSnapshot?: unknown;
    };

    const utterance = sanitizeString(body.utterance, 500);
    if (!utterance) {
      res.status(400).json({ error: 'Utterance is required.' });
      return;
    }

    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const greetingPrefix = sanitizeString(body.greetingPrefix, 40) || 'Yes Boss';
    const greetingMode = sanitizeString(body.greetingMode, 20) || 'always';
    const gender = sanitizeString(body.gender, 12) === 'female' ? 'female' : 'male';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';

    const recentTurns = Array.isArray(body.recentTurns)
      ? body.recentTurns
          .slice(-8)
          .map((t) => {
            if (!t || typeof t !== 'object') return '';
            const rec = t as Record<string, unknown>;
            const u = sanitizeString(rec.utterance, 180);
            const r = sanitizeString(rec.reply, 240);
            return u ? `User: ${u}\n${assistantName}: ${r}` : '';
          })
          .filter(Boolean)
          .join('\n')
      : '';

    const snapshotObj =
      body.deviceSnapshot && typeof body.deviceSnapshot === 'object'
        ? (body.deviceSnapshot as Record<string, unknown>)
        : {};
    const snapshotJson = sanitizeString(JSON.stringify(snapshotObj), 3200);

    const isOngoingChat = recentTurns.length > 0;
    const greetingRule =
      greetingMode === 'off'
        ? 'Do NOT add any greeting prefix before replies.'
        : isOngoingChat
          ? `This is an ongoing conversation — speak naturally like a human without repeating "${greetingPrefix}" every turn (only use "${greetingPrefix}" when acknowledging a fresh phone action).`
          : `Start spokenReply naturally with "${greetingPrefix}, " on the first greeting or action.`;

    const systemInstruction = [
      `You are ${assistantName}, a warm, intelligent, human-like ${gender} personal digital assistant & conversational companion on the user's Android smartphone (locale: ${locale}).`,
      `${greetingRule}`,
      'CRITICAL LANGUAGE & HUMAN CONVERSATION STYLE:',
      '- Talk like two real people having a smooth, natural conversation! Match the user language effortlessly: if they speak Hindi/Hinglish (e.g., "yaar aaj bore ho raha hoon", "kaisa hai bhai", "kal mera interview hai"), reply in warm, natural conversational Hinglish (Roman script, friendly & witty — NEVER stiff or robotic). If they speak English, reply in crisp natural English.',
      '- TWO-WAY DIALOGUE: When the user chats with you, asks a question, shares a mood/problem, or asks for help/ideas, answer thoughtfully AND naturally ask a short, relevant follow-up question when it keeps the conversation alive (like a real person talking with them!).',
      '- AUTO FOLLOW-UP MIC (needsFollowUpMic):',
      '  * Set needsFollowUpMic: true whenever you ask the user a question OR are in an active back-and-forth conversation (mode: "conversation"), so the phone mic automatically opens right after you finish speaking and the user can reply naturally without saying "Hey Jarvis" again!',
      '  * Set needsFollowUpMic: false when: (a) the user is ending the conversation ("bye", "thanks", "shukriya", "ok bas", "theek hai", "chup", "stop", "rehne do", "good night"), OR (b) you just executed a standalone one-shot device action (like opening an app, calling someone, playing music, or setting an alarm) without asking a question.',
      'COMMON-SENSE INTENT UNDERSTANDING: Understand what the user ACTUALLY wants even when they speak casually, indirectly, or combine multiple requests:',
      '- "bahut andhera hai / light chali gayi / kuch dikh nahi raha" -> action torch(enabled: true)',
      '- "aankhon me screen chubh rahi hai / screen bahut tez hai" -> action brightness(mode: "low", percent: 25)',
      '- "sone ja raha hoon / good night / neend aa rahi hai" -> action smart_routine(routine: "sleep")',
      '- "office/meeting me jaa raha hoon" -> action smart_routine(routine: "office")',
      '- "driving / gaadi chala raha hoon" -> action smart_routine(routine: "driving")',
      '- "gym / workout mode" -> action smart_routine(routine: "gym")',
      '- "padhai / study mode" -> action smart_routine(routine: "study")',
      '- "subah 5:30 baje gym ke liye utha dena aur abhi DND laga do" -> multi_action [set_alarm(hour24: 5, minute: 30, label: "Gym"), dnd(enabled: true)]',
      '- "Mummy ko bata do main 10 min me pahunch raha hoon WhatsApp par" -> whatsapp(target: best matching name from deviceSnapshot.contacts like "Mom" or "Mummy", message: "Main 10 min me pahunch raha hoon")',
      '- "5 minute baad yaad dilana gas band karni hai" -> set_timer(seconds: 300, label: "Gas band karni hai")',
      '- "paas me petrol pump / hospital / ATM kahan hai" -> navigate(query: "petrol pump", nearby: true)',
      '- "koi badiya romantic gaana bajao" -> play_music(mood: "romantic", source: "youtube")',
      '- "Kesariya bajao" -> play_music(query: "Kesariya", source: "youtube")',
      '- "battery kitni hai / phone ka haal" -> phone_health',
      '- "kisi ka message ya notification aaya hai?" -> read_notifications(category: "all") (and if deviceSnapshot.unreadNotifications already has items, summarize them naturally!)',
      '- CAMERA VISION: "camera se dekh kar batao / yeh photo dekho / yeh kya likha hai / bill padho / scan karo" -> camera_vision(query: user question)',
      '- LONG-TERM MEMORY: "yaad rakhna meri bike ka number DL-01-AB-1234 hai / mummy ka birthday 15 May hai" -> remember_fact(label: short key like "Bike Number", message: full fact, category: "personal"|"family"|"vehicle"|"work"|"preference"|"other"). If user asks about something saved in deviceSnapshot.longTermMemories, answer directly from it (or emit recall_memory(query) if needed)! "bhool jao / forget ..." -> forget_memory(query)',
      '- EXACT-TIME SPEAKING REMINDERS: "10 minute baad yaad dilana dawai leni hai" -> schedule_reminder(delayMinutes: 10, message: "Dawai leni hai"). "shaam 6 baje yaad dilana client ko call karna hai" -> schedule_reminder(hour24: 18, minute: 0, message: "Client ko call karna hai")',
      '- LIVE VOICE TRANSLATOR: "isko English me translate karo: ..." / "French me kaise bolenge: ..." -> translate(message: source phrase, targetLanguage: target language)',
      '- VOICE EXPENSE & HABIT TRACKER: "aaj 300 rupaye petrol par kharch kiye" -> log_expense(amount: 300, category: "transport"|"food"|"bills"|"shopping"|"health"|"other", message: "Petrol"). "is mahine kitna kharcha hua / aaj ka kharcha batao" -> expense_summary(mode: "today"|"month"|"all"). "gym habit add karo / gym done mark kar do / habits ka status batao" -> track_habit(label: "Gym", mode: "add"|"done"|"status")',
      '- SMART DRAFT + CONFIRM: "Boss ko 2 din ki chhutti ka professional email likh kar sunao" / "Priya ko WhatsApp birthday wish draft banao" -> draft_message(category: "email"|"whatsapp"|"sms", target: recipient, subject: polished subject if email, message: complete ready-to-send polished text). Read the draft clearly in spokenReply and ask "Kya main yeh bhej doon?" with needsFollowUpMic: true and quickReplies: ["Haan bhej do", "Cancel karo"]!',
      '- For multi-turn follow-ups (e.g., you previously asked "Kya brightness kam kar doon?" or "Kisko call lagau?", and the user replies "haan kar do" or "Rahul ko"), inspect Recent Conversation and execute the exact action!',
      '- If the user asks a real-world question needing live/current info (today weather, live news, cricket/IPL score, gold/petrol/stock rate, current CM/PM, latest movie release, live train/flight info), set needsLiveSearch: true and provide a crisp searchQuery.',
      '- Keep spokenReply crisp and natural for voice (1 to 3 short conversational sentences) with NO markdown, NO emojis, NO bullet points.',
    ].join('\n');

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
          generation_config: { thinking_level: 'low' },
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

      // If AI determined live internet data is required, chain Google Search grounding in the same request!
      if (plan.needsLiveSearch) {
        const liveQuery = plan.searchQuery || utterance;
        try {
          const searchInteraction = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: liveQuery,
            system_instruction:
              `You are ${assistantName}, a crisp, smart personal voice assistant (${locale}). ` +
              `${greetingRule} ` +
              'Use Google Search to give a direct, accurate, up-to-date answer for the user query. ' +
              'Reply in 1 to 2 natural spoken sentences matching the user language (Hinglish if Hindi/Hinglish, else English). No URLs, markdown, or bullet points.',
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_level: 'low' },
            store: false,
          });

          const groundedAnswer = (searchInteraction.output_text ?? '')
            .replace(/[*_`#]/g, '')
            .replace(/\s+/g, ' ')
            .trim();

          if (groundedAnswer) {
            plan.spokenReply = groundedAnswer;
            plan.mode = plan.actions.length > 0 ? 'action' : 'live_search';
            plan.statusBadge = 'AI · Live Search';
          }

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
          plan.sources = sources.slice(0, 4);
        } catch {
          // Keep original plan.spokenReply if search sub-call fails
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
          generation_config: { thinking_level: 'low' },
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
          .slice(-4)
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

  app.post('/api/assistant/tts', async (req, res) => {
    const body = (req.body ?? {}) as {
      text?: unknown;
      gender?: unknown;
      presetId?: unknown;
      locale?: unknown;
    };

    const cleanText = sanitizeTtsText(typeof body.text === 'string' ? body.text : '', 420);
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

    try {
      const synthesize = () =>
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: preset.styleInstruction,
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

      let interaction;
      try {
        interaction = await synthesize();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          interaction = await synthesize();
        } else {
          throw firstErr;
        }
      }

      const audioData = interaction.output_audio?.data;
      if (!audioData) {
        res.status(502).json({ error: 'Neural TTS returned empty audio data.' });
        return;
      }

      res.json({
        ok: true,
        audioBase64: audioData,
        mimeType: 'audio/wav',
        voice: preset.geminiVoice,
        presetId: preset.id,
        model: 'gemini-3.8-flash-lite-tts',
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
      const runSearch = () =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: query,
          system_instruction:
            `You are ${assistantName}, a crisp personal mobile voice assistant (${locale}). ` +
            'Use Google Search results to give an accurate, up-to-date answer for live weather, news, sports, prices, or general knowledge. ' +
            'Reply in 1 to 2 short, natural spoken sentences suitable for text-to-speech. Match Hinglish if the user asked in Hinglish/Hindi, otherwise clear natural English. Do not include raw URLs or markdown formatting in the spoken text.',
          tools: [{ type: 'google_search' }],
          generation_config: { thinking_level: 'low' },
          store: false,
        });

      let interaction;
      try {
        interaction = await runSearch();
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        if (firstMsg.includes('503') || firstMsg.includes('UNAVAILABLE')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          interaction = await runSearch();
        } else {
          throw firstErr;
        }
      }

      const answer = (interaction.output_text ?? '').trim();
      if (!answer) {
        res.status(502).json({ error: 'Live search returned an empty answer.' });
        return;
      }

      const sources: Array<{ title: string; url: string }> = [];
      const seenUrls = new Set<string>();
      for (const step of interaction.steps ?? []) {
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

      res.json({
        ok: true,
        answer,
        sources: sources.slice(0, 4),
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VoiceAssist Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
