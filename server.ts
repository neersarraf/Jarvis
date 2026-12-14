import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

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
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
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
