import express from 'express';

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
}

export interface WorkspaceCalendarEvent {
  id: string;
  summary: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  htmlLink: string;
  attendees: string[];
}

export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink: string;
  sizeBytes: number | null;
}

export function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function getHeaderValue(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string
): string {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => (h.name ?? '').toLowerCase() === target);
  return (found?.value ?? '').trim();
}

async function googleFetchJson<T>(
  url: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const status = response.status;
    const message =
      status === 401
        ? 'Google Workspace session expired. Please reconnect your Google account.'
        : status === 403
          ? 'Google Workspace permission missing for this action. Please reconnect and grant Gmail, Calendar, and Drive permissions.'
          : `Google API error (${status}): ${errText.slice(0, 220)}`;
    const err = new Error(message) as Error & { statusCode?: number };
    err.statusCode = status;
    throw err;
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

export async function listGmailMessages(
  token: string,
  options?: { query?: string; maxResults?: number; unreadOnly?: boolean }
): Promise<GmailMessageSummary[]> {
  const maxResults = Math.max(1, Math.min(20, options?.maxResults ?? 8));
  const queryParts: string[] = [];
  if (options?.unreadOnly) queryParts.push('is:unread');
  if (options?.query?.trim()) queryParts.push(options.query.trim());
  const q = queryParts.join(' ');

  const params = new URLSearchParams({
    maxResults: String(maxResults),
    ...(q ? { q } : {}),
  });

  const listData = await googleFetchJson<{
    messages?: Array<{ id: string; threadId?: string }>;
  }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`, token);

  const ids = listData.messages ?? [];
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.slice(0, maxResults).map(async (item) => {
      try {
        const msg = await googleFetchJson<{
          id: string;
          threadId?: string;
          snippet?: string;
          labelIds?: string[];
          payload?: { headers?: Array<{ name?: string; value?: string }> };
        }>(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
          token
        );

        const headers = msg.payload?.headers;
        return {
          id: msg.id,
          threadId: msg.threadId ?? item.threadId ?? '',
          from: getHeaderValue(headers, 'From') || 'Unknown sender',
          subject: getHeaderValue(headers, 'Subject') || '(No subject)',
          snippet: (msg.snippet ?? '').trim(),
          date: getHeaderValue(headers, 'Date') || '',
          unread: Array.isArray(msg.labelIds) && msg.labelIds.includes('UNREAD'),
        } satisfies GmailMessageSummary;
      } catch {
        return null;
      }
    })
  );

  return details.filter((m): m is GmailMessageSummary => m !== null);
}

export async function sendGmailMessage(
  token: string,
  params: { to: string; subject: string; body: string; threadId?: string }
): Promise<{ id: string; threadId: string }> {
  const to = params.to.replace(/[\r\n]+/g, '').trim();
  const subject = params.subject.replace(/[\r\n]+/g, '').trim() || 'Message from Jarvis';
  const body = params.body.trim();

  if (!to || !to.includes('@')) {
    throw new Error('A valid recipient email address is required.');
  }
  if (!body) {
    throw new Error('Email body cannot be empty.');
  }

  const rawLines = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ];
  const raw = Buffer.from(rawLines.join('\r\n'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const payload: Record<string, string> = { raw };
  if (params.threadId?.trim()) {
    payload.threadId = params.threadId.trim();
  }

  const sent = await googleFetchJson<{ id?: string; threadId?: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    token,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

  return {
    id: sent.id ?? '',
    threadId: sent.threadId ?? params.threadId ?? '',
  };
}

export async function listCalendarEvents(
  token: string,
  options?: { timeMin?: string; timeMax?: string; maxResults?: number }
): Promise<WorkspaceCalendarEvent[]> {
  const now = new Date();
  const timeMin = options?.timeMin ?? now.toISOString();
  const defaultMax = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const timeMax = options?.timeMax ?? defaultMax;
  const maxResults = Math.max(1, Math.min(25, options?.maxResults ?? 12));

  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin,
    timeMax,
    maxResults: String(maxResults),
  });

  const data = await googleFetchJson<{
    items?: Array<{
      id?: string;
      summary?: string;
      description?: string;
      location?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      attendees?: Array<{ email?: string; displayName?: string }>;
    }>;
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    token
  );

  return (data.items ?? []).map((item) => ({
    id: item.id ?? '',
    summary: item.summary?.trim() || '(Untitled event)',
    description: (item.description ?? '').trim().slice(0, 400),
    location: (item.location ?? '').trim(),
    startIso: item.start?.dateTime ?? item.start?.date ?? '',
    endIso: item.end?.dateTime ?? item.end?.date ?? '',
    htmlLink: item.htmlLink ?? '',
    attendees: (item.attendees ?? [])
      .map((a) => a.displayName || a.email || '')
      .filter(Boolean)
      .slice(0, 8),
  }));
}

export async function createCalendarEvent(
  token: string,
  params: {
    summary: string;
    description?: string;
    location?: string;
    startIso: string;
    endIso?: string;
    attendees?: string[];
  }
): Promise<WorkspaceCalendarEvent> {
  const summary = params.summary.trim().slice(0, 180);
  if (!summary) {
    throw new Error('Calendar event title is required.');
  }

  const startDate = new Date(params.startIso);
  if (Number.isNaN(startDate.getTime())) {
    throw new Error('Invalid event start date/time.');
  }

  const endDate =
    params.endIso && !Number.isNaN(new Date(params.endIso).getTime())
      ? new Date(params.endIso)
      : new Date(startDate.getTime() + 45 * 60 * 1000);

  const body: Record<string, unknown> = {
    summary,
    description: (params.description ?? '').trim().slice(0, 1000),
    location: (params.location ?? '').trim().slice(0, 200),
    start: { dateTime: startDate.toISOString() },
    end: { dateTime: endDate.toISOString() },
  };

  if (Array.isArray(params.attendees) && params.attendees.length > 0) {
    const validEmails = params.attendees
      .map((e) => e.trim())
      .filter((e) => e.includes('@'))
      .slice(0, 10);
    if (validEmails.length > 0) {
      body.attendees = validEmails.map((email) => ({ email }));
    }
  }

  const created = await googleFetchJson<{
    id?: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  }>('https://www.googleapis.com/calendar/v3/calendars/primary/events', token, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return {
    id: created.id ?? '',
    summary: created.summary ?? summary,
    description: created.description ?? '',
    location: created.location ?? '',
    startIso: created.start?.dateTime ?? startDate.toISOString(),
    endIso: created.end?.dateTime ?? endDate.toISOString(),
    htmlLink: created.htmlLink ?? '',
    attendees: params.attendees ?? [],
  };
}

export async function deleteCalendarEvent(token: string, eventId: string): Promise<void> {
  if (!eventId.trim()) {
    throw new Error('Calendar event ID is required.');
  }
  await googleFetchJson<Record<string, never>>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId.trim())}`,
    token,
    { method: 'DELETE' }
  );
}

export async function searchDriveFiles(
  token: string,
  options?: { query?: string; maxResults?: number }
): Promise<WorkspaceDriveFile[]> {
  const maxResults = Math.max(1, Math.min(20, options?.maxResults ?? 10));
  const rawQuery = (options?.query ?? '').trim().replace(/'/g, "\\'");
  const q = rawQuery
    ? `trashed = false and (name contains '${rawQuery}' or fullText contains '${rawQuery}')`
    : 'trashed = false';

  const params = new URLSearchParams({
    pageSize: String(maxResults),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink,size)',
    q,
  });

  const data = await googleFetchJson<{
    files?: Array<{
      id?: string;
      name?: string;
      mimeType?: string;
      modifiedTime?: string;
      webViewLink?: string;
      size?: string;
    }>;
  }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, token);

  return (data.files ?? []).map((f) => ({
    id: f.id ?? '',
    name: f.name ?? 'Untitled file',
    mimeType: f.mimeType ?? '',
    modifiedTime: f.modifiedTime ?? '',
    webViewLink: f.webViewLink ?? '',
    sizeBytes: f.size ? Number(f.size) : null,
  }));
}

export function createWorkspaceRouter(): express.Router {
  const router = express.Router();

  const requireToken = (req: express.Request, res: express.Response): string | null => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        ok: false,
        error: 'Google Workspace is not connected. Sign in with Google Workspace first.',
      });
      return null;
    }
    return token;
  };

  router.get('/summary', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;

    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const nextWeek = new Date(startOfDay.getTime() + 7 * 24 * 60 * 60 * 1000);

      const [emails, events, files] = await Promise.all([
        listGmailMessages(token, { maxResults: 8 }),
        listCalendarEvents(token, {
          timeMin: startOfDay.toISOString(),
          timeMax: nextWeek.toISOString(),
          maxResults: 10,
        }),
        searchDriveFiles(token, { maxResults: 8 }),
      ]);

      res.json({
        ok: true,
        emails,
        unreadCount: emails.filter((e) => e.unread).length,
        events,
        files,
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to fetch Google Workspace summary.',
      });
    }
  });

  router.get('/gmail', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;
    try {
      const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 160) : '';
      const unreadOnly = req.query.unreadOnly === 'true';
      const emails = await listGmailMessages(token, { query, unreadOnly, maxResults: 12 });
      res.json({ ok: true, emails });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch Gmail messages.',
      });
    }
  });

  router.post('/gmail/send', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.confirmed !== true) {
      res.status(400).json({
        ok: false,
        error: 'Explicit user confirmation is required before sending an email.',
      });
      return;
    }

    try {
      const result = await sendGmailMessage(token, {
        to: typeof body.to === 'string' ? body.to : '',
        subject: typeof body.subject === 'string' ? body.subject : '',
        body: typeof body.body === 'string' ? body.body : '',
        threadId: typeof body.threadId === 'string' ? body.threadId : undefined,
      });
      res.json({ ok: true, sent: result });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to send Gmail message.',
      });
    }
  });

  router.get('/calendar', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;
    try {
      const days = Math.max(1, Math.min(30, Number(req.query.days ?? 7) || 7));
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      const events = await listCalendarEvents(token, {
        timeMin: start.toISOString(),
        timeMax: end.toISOString(),
        maxResults: 20,
      });
      res.json({ ok: true, events });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to fetch Calendar events.',
      });
    }
  });

  router.post('/calendar/events', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.confirmed !== true) {
      res.status(400).json({
        ok: false,
        error: 'Explicit user confirmation is required before creating a Calendar event.',
      });
      return;
    }

    try {
      const event = await createCalendarEvent(token, {
        summary: typeof body.summary === 'string' ? body.summary : '',
        description: typeof body.description === 'string' ? body.description : '',
        location: typeof body.location === 'string' ? body.location : '',
        startIso: typeof body.startIso === 'string' ? body.startIso : '',
        endIso: typeof body.endIso === 'string' ? body.endIso : undefined,
        attendees: Array.isArray(body.attendees)
          ? body.attendees.filter((a): a is string => typeof a === 'string')
          : [],
      });
      res.json({ ok: true, event });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to create Calendar event.',
      });
    }
  });

  router.delete('/calendar/events/:eventId', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;
    if (req.query.confirmed !== 'true') {
      res.status(400).json({
        ok: false,
        error: 'Explicit user confirmation is required before deleting a Calendar event.',
      });
      return;
    }
    try {
      await deleteCalendarEvent(token, req.params.eventId);
      res.json({ ok: true });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to delete Calendar event.',
      });
    }
  });

  router.get('/drive', async (req, res) => {
    const token = requireToken(req, res);
    if (!token) return;
    try {
      const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 160) : '';
      const files = await searchDriveFiles(token, { query, maxResults: 12 });
      res.json({ ok: true, files });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to search Google Drive.',
      });
    }
  });

  return router;
}
