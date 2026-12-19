import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  createCalendarEvent,
  extractBearerToken,
  listCalendarEvents,
  listGmailMessages,
  searchDriveFiles,
  sendGmailMessage,
} from './workspaceApi';

export type AgentStepStatus =
  | 'completed'
  | 'awaiting_confirmation'
  | 'failed'
  | 'skipped';

export interface AgentExecutionStep {
  id: string;
  title: string;
  tool: string;
  status: AgentStepStatus;
  detail: string;
}

export interface AgentPendingConfirmation {
  id: string;
  actionType:
    | 'send_gmail'
    | 'create_calendar_event'
    | 'android_whatsapp'
    | 'android_call';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface AgentClientSideEffect {
  kind: 'android_command' | 'schedule_reminder' | 'save_memory' | 'start_research';
  payload: Record<string, unknown>;
}

export interface AgentMissionResult {
  id: string;
  goal: string;
  status: 'completed' | 'awaiting_confirmation' | 'failed';
  steps: AgentExecutionStep[];
  spokenReply: string;
  summaryMarkdown: string;
  pendingConfirmation: AgentPendingConfirmation | null;
  clientSideEffects: AgentClientSideEffect[];
  createdAt: string;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const AGENT_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    thoughtSummary: {
      type: Type.STRING,
      description: 'Short 1-sentence reasoning of how you will fulfill the user goal.',
    },
    readTools: {
      type: Type.ARRAY,
      description: 'Safe read-only tools to execute automatically in parallel right now (0 to 4).',
      items: {
        type: Type.OBJECT,
        properties: {
          tool: {
            type: Type.STRING,
            description: 'One of: check_gmail, check_calendar, search_drive, web_search',
          },
          query: { type: Type.STRING, description: 'Search query or filter if applicable.' },
          unreadOnly: { type: Type.BOOLEAN },
          daysAhead: { type: Type.NUMBER },
        },
        required: ['tool'],
      },
    },
    immediateActions: {
      type: Type.ARRAY,
      description:
        'Safe non-destructive actions to queue immediately (android_device_control, schedule_reminder, save_memory, start_deep_research).',
      items: {
        type: Type.OBJECT,
        properties: {
          kind: {
            type: Type.STRING,
            description:
              'One of: android_command, schedule_reminder, save_memory, start_research',
          },
          title: { type: Type.STRING },
          command: { type: Type.STRING },
          actionType: { type: Type.STRING },
          target: { type: Type.STRING },
          delayMinutes: { type: Type.NUMBER },
          key: { type: Type.STRING },
          fact: { type: Type.STRING },
          category: { type: Type.STRING },
          topic: { type: Type.STRING },
        },
        required: ['kind', 'title'],
      },
    },
    proposedConfirmation: {
      type: Type.OBJECT,
      description:
        'Set ONLY when the user wants an outbound/mutating action (send_gmail, create_calendar_event, android_whatsapp, android_call) that requires explicit confirmation first.',
      properties: {
        needed: { type: Type.BOOLEAN },
        actionType: {
          type: Type.STRING,
          description: 'One of: send_gmail, create_calendar_event, android_whatsapp, android_call',
        },
        title: { type: Type.STRING },
        summary: { type: Type.STRING },
        to: { type: Type.STRING },
        subject: { type: Type.STRING },
        body: { type: Type.STRING },
        eventSummary: { type: Type.STRING },
        startIso: { type: Type.STRING },
        endIso: { type: Type.STRING },
        location: { type: Type.STRING },
        contactTarget: { type: Type.STRING },
      },
      required: ['needed'],
    },
  },
  required: ['thoughtSummary', 'readTools', 'immediateActions', 'proposedConfirmation'],
};

export function createAutonomousAgentRouter(createAi: () => GoogleGenAI): express.Router {
  const router = express.Router();

  // Execute a multi-step autonomous mission (Plan -> Execute Safe Tools -> Synthesize / Pause for Confirmation)
  router.post('/run', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const goal = sanitizeString(body.goal, 800);
    const assistantName = sanitizeString(body.assistantName, 32) || 'Jarvis';
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const workspaceToken = extractBearerToken(req);
    const memories = Array.isArray(body.memories) ? body.memories.slice(0, 15) : [];
    const reminders = Array.isArray(body.reminders) ? body.reminders.slice(0, 10) : [];
    const habits = Array.isArray(body.habits) ? body.habits.slice(0, 10) : [];

    if (!goal) {
      res.status(400).json({ ok: false, error: 'Agent goal is required.' });
      return;
    }

    const missionId = `agt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const steps: AgentExecutionStep[] = [];
    const clientSideEffects: AgentClientSideEffect[] = [];

    try {
      const ai = createAi();
      const nowIso = new Date().toISOString();

      // Step 1: Decompose goal into structured multi-step plan
      const plannerRes = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: JSON.stringify({
          currentTimeIso: nowIso,
          userGoal: goal,
          workspaceConnected: Boolean(workspaceToken),
          knownMemories: memories,
          upcomingReminders: reminders,
          habits,
        }),
        system_instruction:
          `You are ${assistantName}'s Autonomous Multi-Step Agent Planner (locale: ${locale}). ` +
          'Decompose the user goal into real executable steps. ' +
          '1) Use `readTools` to gather real data (check_gmail, check_calendar, search_drive, web_search). ' +
          '2) Use `immediateActions` for safe non-destructive actions (android_command for torch/dnd/alarm/timer/routine/open_app/music/brightness, schedule_reminder, save_memory, start_research). ' +
          '3) NEVER auto-send emails, create calendar events, place calls, or send WhatsApp without putting them in `proposedConfirmation` with `needed: true` and complete draft fields (use ISO-8601 dates relative to currentTimeIso for calendar events). ' +
          'If workspaceConnected is false and the user asks about Gmail/Calendar/Drive, still include the readTool so the step cleanly reports that Google Workspace needs to be connected.',
        response_format: AGENT_PLAN_SCHEMA,
        generation_config: { thinking_level: 'medium' },
        store: false,
      });

      const plan = JSON.parse(plannerRes.output_text || '{}') as {
        thoughtSummary?: string;
        readTools?: Array<{
          tool: string;
          query?: string;
          unreadOnly?: boolean;
          daysAhead?: number;
        }>;
        immediateActions?: Array<Record<string, unknown>>;
        proposedConfirmation?: Record<string, unknown>;
      };

      steps.push({
        id: `${missionId}_plan`,
        title: 'Planned multi-step workflow',
        tool: 'planner',
        status: 'completed',
        detail: sanitizeString(plan.thoughtSummary, 240) || 'Decomposed goal into actionable steps.',
      });

      // Step 2: Execute read-only tools in parallel and capture real observations
      const observations: Array<{ tool: string; result: unknown }> = [];
      const readTools = Array.isArray(plan.readTools) ? plan.readTools.slice(0, 4) : [];

      await Promise.all(
        readTools.map(async (rt, idx) => {
          const stepId = `${missionId}_read_${idx}`;
          if (rt.tool === 'check_gmail') {
            if (!workspaceToken) {
              steps.push({
                id: stepId,
                title: 'Check Gmail inbox',
                tool: 'gmail',
                status: 'skipped',
                detail: 'Google Workspace not connected yet — connect Gmail to read live emails.',
              });
              observations.push({ tool: 'check_gmail', result: { connected: false } });
              return;
            }
            try {
              const emails = await listGmailMessages(workspaceToken, {
                query: rt.query,
                unreadOnly: Boolean(rt.unreadOnly),
                maxResults: 6,
              });
              steps.push({
                id: stepId,
                title: rt.unreadOnly ? 'Checked unread Gmail messages' : 'Searched Gmail inbox',
                tool: 'gmail',
                status: 'completed',
                detail: `Found ${emails.length} message(s)${rt.query ? ` for "${rt.query}"` : ''}.`,
              });
              observations.push({ tool: 'check_gmail', result: emails });
            } catch (err) {
              steps.push({
                id: stepId,
                title: 'Check Gmail inbox',
                tool: 'gmail',
                status: 'failed',
                detail: err instanceof Error ? err.message : 'Gmail lookup failed.',
              });
            }
          } else if (rt.tool === 'check_calendar') {
            if (!workspaceToken) {
              steps.push({
                id: stepId,
                title: 'Check Google Calendar',
                tool: 'calendar',
                status: 'skipped',
                detail: 'Google Workspace not connected yet — connect Calendar to inspect events.',
              });
              observations.push({ tool: 'check_calendar', result: { connected: false } });
              return;
            }
            try {
              const days = Math.max(1, Math.min(14, Number(rt.daysAhead ?? 3) || 3));
              const start = new Date();
              start.setHours(0, 0, 0, 0);
              const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
              const events = await listCalendarEvents(workspaceToken, {
                timeMin: start.toISOString(),
                timeMax: end.toISOString(),
                maxResults: 10,
              });
              steps.push({
                id: stepId,
                title: 'Checked Google Calendar schedule',
                tool: 'calendar',
                status: 'completed',
                detail: `Found ${events.length} upcoming event(s) over the next ${days} day(s).`,
              });
              observations.push({ tool: 'check_calendar', result: events });
            } catch (err) {
              steps.push({
                id: stepId,
                title: 'Check Google Calendar',
                tool: 'calendar',
                status: 'failed',
                detail: err instanceof Error ? err.message : 'Calendar lookup failed.',
              });
            }
          } else if (rt.tool === 'search_drive') {
            if (!workspaceToken) {
              steps.push({
                id: stepId,
                title: 'Search Google Drive',
                tool: 'drive',
                status: 'skipped',
                detail: 'Google Workspace not connected yet — connect Drive to search files.',
              });
              observations.push({ tool: 'search_drive', result: { connected: false } });
              return;
            }
            try {
              const files = await searchDriveFiles(workspaceToken, {
                query: rt.query,
                maxResults: 6,
              });
              steps.push({
                id: stepId,
                title: 'Searched Google Drive files',
                tool: 'drive',
                status: 'completed',
                detail: `Matched ${files.length} Drive file(s)${rt.query ? ` for "${rt.query}"` : ''}.`,
              });
              observations.push({ tool: 'search_drive', result: files });
            } catch (err) {
              steps.push({
                id: stepId,
                title: 'Search Google Drive',
                tool: 'drive',
                status: 'failed',
                detail: err instanceof Error ? err.message : 'Drive search failed.',
              });
            }
          } else if (rt.tool === 'web_search') {
            try {
              const q = sanitizeString(rt.query, 240) || goal;
              const searchRes = await ai.interactions.create({
                model: 'gemini-4-hydrogen',
                input: q,
                tools: [{ type: 'google_search' }, { type: 'url_context' }],
                generation_config: { thinking_level: 'low' },
                store: false,
              });
              const snippet = (searchRes.output_text ?? '').trim().slice(0, 1200);
              steps.push({
                id: stepId,
                title: 'Verified live web information',
                tool: 'web_search',
                status: 'completed',
                detail: `Retrieved current web results for "${q.slice(0, 70)}".`,
              });
              observations.push({ tool: 'web_search', result: { query: q, summary: snippet } });
            } catch (err) {
              steps.push({
                id: stepId,
                title: 'Live web search',
                tool: 'web_search',
                status: 'failed',
                detail: err instanceof Error ? err.message : 'Web search failed.',
              });
            }
          }
        })
      );

      // Step 3: Queue safe client-side / Android relay actions
      const immediateActions = Array.isArray(plan.immediateActions)
        ? plan.immediateActions.slice(0, 4)
        : [];
      for (let i = 0; i < immediateActions.length; i++) {
        const act = immediateActions[i];
        const kind = String(act.kind || '');
        const title = sanitizeString(act.title, 120) || 'Execute assistant action';
        if (
          kind === 'android_command' ||
          kind === 'schedule_reminder' ||
          kind === 'save_memory' ||
          kind === 'start_research'
        ) {
          clientSideEffects.push({
            kind,
            payload: act,
          });
          steps.push({
            id: `${missionId}_act_${i}`,
            title,
            tool: kind,
            status: 'completed',
            detail:
              kind === 'android_command'
                ? `Queued for paired Android phone & emulator: ${sanitizeString(act.command || act.actionType, 120)}`
                : kind === 'schedule_reminder'
                  ? `Scheduled speaking reminder: ${title}`
                  : kind === 'start_research'
                    ? `Triggered Deep Research on "${sanitizeString(act.topic || title, 100)}"`
                    : `Saved memory: ${sanitizeString(act.fact || title, 120)}`,
          });
        }
      }

      // Step 4: Inspect whether a human-in-the-loop confirmation is required
      let pendingConfirmation: AgentPendingConfirmation | null = null;
      const prop = plan.proposedConfirmation;
      if (prop && prop.needed === true) {
        const actionType = String(prop.actionType || '');
        if (
          actionType === 'send_gmail' ||
          actionType === 'create_calendar_event' ||
          actionType === 'android_whatsapp' ||
          actionType === 'android_call'
        ) {
          pendingConfirmation = {
            id: `cfm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            actionType,
            title: sanitizeString(prop.title, 120) || 'Confirm action',
            summary: sanitizeString(prop.summary, 260) || 'Review details before executing.',
            payload: {
              to: sanitizeString(prop.to, 180),
              subject: sanitizeString(prop.subject, 180),
              body: sanitizeString(prop.body, 1500),
              eventSummary: sanitizeString(prop.eventSummary || prop.title, 180),
              startIso: sanitizeString(prop.startIso, 60),
              endIso: sanitizeString(prop.endIso, 60),
              location: sanitizeString(prop.location, 160),
              contactTarget: sanitizeString(prop.contactTarget, 120),
            },
          };

          steps.push({
            id: `${missionId}_confirm`,
            title: pendingConfirmation.title,
            tool: actionType,
            status: 'awaiting_confirmation',
            detail: pendingConfirmation.summary,
          });
        }
      }

      // Step 5: Synthesize grounded human response + clean markdown summary
      const synthRes = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: JSON.stringify({
          userGoal: goal,
          executedSteps: steps,
          observations,
          pendingConfirmation,
        }),
        system_instruction:
          `You are ${assistantName} (locale: ${locale}). ` +
          'Summarize what you actually found and executed based strictly on `observations` and `executedSteps` (never invent fake emails, events, or facts). ' +
          'Return JSON with `spokenReply` (2 to 3 natural Hinglish/English voice sentences matching the user language; if pendingConfirmation exists, explicitly ask for confirmation) and `summaryMarkdown` (clean, concise structured summary for the screen).',
        response_format: {
          type: Type.OBJECT,
          properties: {
            spokenReply: { type: Type.STRING },
            summaryMarkdown: { type: Type.STRING },
          },
          required: ['spokenReply', 'summaryMarkdown'],
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const synth = JSON.parse(synthRes.output_text || '{}') as {
        spokenReply?: string;
        summaryMarkdown?: string;
      };

      const mission: AgentMissionResult = {
        id: missionId,
        goal,
        status: pendingConfirmation ? 'awaiting_confirmation' : 'completed',
        steps,
        spokenReply:
          sanitizeString(synth.spokenReply, 500) ||
          (pendingConfirmation
            ? `${pendingConfirmation.title} ready hai — kripya details check karke confirm kijiye.`
            : 'Mission complete ho gaya hai.'),
        summaryMarkdown:
          sanitizeString(synth.summaryMarkdown, 4000) ||
          steps.map((s) => `- **${s.title}**: ${s.detail}`).join('\n'),
        pendingConfirmation,
        clientSideEffects,
        createdAt: nowIso,
      };

      res.json({ ok: true, mission });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Autonomous agent run failed.',
      });
    }
  });

  // Execute an explicitly confirmed outbound/mutating Workspace action
  router.post('/confirm', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.confirmed !== true) {
      res.status(400).json({ ok: false, error: 'Explicit confirmation is required.' });
      return;
    }

    const actionType = sanitizeString(body.actionType, 48);
    const payload =
      body.payload && typeof body.payload === 'object'
        ? (body.payload as Record<string, unknown>)
        : {};
    const workspaceToken = extractBearerToken(req);

    try {
      if (actionType === 'send_gmail') {
        if (!workspaceToken) {
          res.status(401).json({
            ok: false,
            error: 'Connect Google Workspace first to send this email.',
          });
          return;
        }
        const sent = await sendGmailMessage(workspaceToken, {
          to: sanitizeString(payload.to, 180),
          subject: sanitizeString(payload.subject, 180),
          body: sanitizeString(payload.body, 2000),
          threadId: sanitizeString(payload.threadId, 120) || undefined,
        });
        res.json({
          ok: true,
          actionType,
          spokenReply: `Email ${sanitizeString(payload.to, 80)} ko successfully bhej diya gaya hai.`,
          result: sent,
        });
        return;
      }

      if (actionType === 'create_calendar_event') {
        if (!workspaceToken) {
          res.status(401).json({
            ok: false,
            error: 'Connect Google Workspace first to create this Calendar event.',
          });
          return;
        }
        const created = await createCalendarEvent(workspaceToken, {
          summary: sanitizeString(payload.eventSummary || payload.summary, 180),
          description: sanitizeString(payload.body || payload.description, 1000),
          location: sanitizeString(payload.location, 180),
          startIso: sanitizeString(payload.startIso, 60),
          endIso: sanitizeString(payload.endIso, 60) || undefined,
        });
        res.json({
          ok: true,
          actionType,
          spokenReply: `Calendar event "${created.summary}" schedule ho gaya hai.`,
          result: created,
        });
        return;
      }

      if (actionType === 'android_whatsapp' || actionType === 'android_call') {
        res.json({
          ok: true,
          actionType,
          dispatchToAndroid: true,
          spokenReply:
            actionType === 'android_whatsapp'
              ? `WhatsApp command ${sanitizeString(payload.contactTarget || payload.to, 80)} ke liye Android phone par bhej diya hai.`
              : `Call command ${sanitizeString(payload.contactTarget || payload.to, 80)} ke liye Android phone par bhej diya hai.`,
          result: payload,
        });
        return;
      }

      res.status(400).json({ ok: false, error: 'Unsupported confirmation action type.' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute confirmed action.',
      });
    }
  });

  return router;
}
