import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  extractBearerToken,
  listCalendarEvents,
  listGmailMessages,
} from './workspaceApi';

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function createBriefingRouter(createAi: () => GoogleGenAI): express.Router {
  const router = express.Router();

  router.post('/generate', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const userName = sanitizeString(body.userName, 60) || 'Boss';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const city = sanitizeString(body.city, 60);
    const reminders = Array.isArray(body.reminders) ? body.reminders.slice(0, 12) : [];
    const habits = Array.isArray(body.habits) ? body.habits.slice(0, 10) : [];
    const workspaceToken = extractBearerToken(req);

    try {
      const ai = createAi();
      const now = new Date();
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(now);
      endOfDay.setHours(23, 59, 59, 999);

      // Gather real Workspace + real live web weather/headline signals in parallel
      const [events, unreadEmails, liveDigest] = await Promise.all([
        workspaceToken
          ? listCalendarEvents(workspaceToken, {
              timeMin: startOfDay.toISOString(),
              timeMax: endOfDay.toISOString(),
              maxResults: 10,
            }).catch(() => [])
          : Promise.resolve([]),
        workspaceToken
          ? listGmailMessages(workspaceToken, { unreadOnly: true, maxResults: 6 }).catch(() => [])
          : Promise.resolve([]),
        ai.interactions
          .create({
            model: 'gemini-4-hydrogen',
            input: city
              ? `Give a 2-sentence live weather summary for ${city} today and 2 top India/global tech & general news headlines today.`
              : 'Give 2 top crisp India & global headline highlights for today in 2 sentences.',
            tools: [{ type: 'google_search' }],
            generation_config: { thinking_level: 'low' },
            store: false,
          })
          .then((r) => (r.output_text ?? '').trim())
          .catch(() => ''),
      ]);

      const hour = now.getHours();
      const timeSlot =
        hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

      const synth = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: JSON.stringify({
          greeting: timeSlot,
          userName,
          nowIso: now.toISOString(),
          workspaceConnected: Boolean(workspaceToken),
          todayCalendarEvents: events,
          unreadGmail: unreadEmails,
          pendingReminders: reminders,
          habits,
          liveNewsWeather: liveDigest,
        }),
        system_instruction:
          `You are ${assistantName}, delivering a calm, crisp personal daily briefing (locale: ${locale}). ` +
          'Never invent fake emails or fake meetings. Only summarize real events, real emails, real reminders/habits, and the liveNewsWeather snippet provided. ' +
          'Return JSON with `headline`, `focusPriorities` (2 to 4 crisp bullets), `worldBrief` (1-2 lines), and `spokenScript` (warm, natural 3 to 5 sentence Hinglish/English briefing ready to be read aloud cleanly without markdown).',
        response_format: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            focusPriorities: { type: Type.ARRAY, items: { type: Type.STRING } },
            worldBrief: { type: Type.STRING },
            spokenScript: { type: Type.STRING },
          },
          required: ['headline', 'focusPriorities', 'worldBrief', 'spokenScript'],
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const parsed = JSON.parse(synth.output_text || '{}') as {
        headline?: string;
        focusPriorities?: string[];
        worldBrief?: string;
        spokenScript?: string;
      };

      res.json({
        ok: true,
        generatedAt: now.toISOString(),
        workspaceConnected: Boolean(workspaceToken),
        headline: sanitizeString(parsed.headline, 180) || `${timeSlot}, ${userName}`,
        focusPriorities: Array.isArray(parsed.focusPriorities)
          ? parsed.focusPriorities.slice(0, 5)
          : [],
        worldBrief: sanitizeString(parsed.worldBrief, 400) || liveDigest.slice(0, 320),
        spokenScript:
          sanitizeString(parsed.spokenScript, 900) ||
          `${timeSlot} ${userName}, aapka daily briefing ready hai.`,
        events,
        unreadEmails,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to generate daily briefing.',
      });
    }
  });

  return router;
}
