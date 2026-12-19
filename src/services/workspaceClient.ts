import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import { auth, workspaceGoogleProvider } from '../firebase';

// Strictly in-memory OAuth access token cache (NEVER persisted to localStorage or Firestore!)
let inMemoryWorkspaceAccessToken: string | null = null;
let inMemoryTokenGrantedAt = 0;

export interface WorkspaceEmailItem {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
}

export interface WorkspaceCalendarItem {
  id: string;
  summary: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  htmlLink: string;
  attendees: string[];
}

export interface WorkspaceDriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  webViewLink: string;
  sizeBytes: number | null;
}

export interface WorkspaceSummaryPayload {
  emails: WorkspaceEmailItem[];
  unreadCount: number;
  events: WorkspaceCalendarItem[];
  files: WorkspaceDriveItem[];
}

export interface AgentStepItem {
  id: string;
  title: string;
  tool: string;
  status: 'completed' | 'awaiting_confirmation' | 'failed' | 'skipped';
  detail: string;
}

export interface PendingAgentConfirmation {
  id: string;
  actionType: 'send_gmail' | 'create_calendar_event' | 'android_whatsapp' | 'android_call';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface AgentMissionPayload {
  id: string;
  goal: string;
  status: 'completed' | 'awaiting_confirmation' | 'failed';
  steps: AgentStepItem[];
  spokenReply: string;
  summaryMarkdown: string;
  pendingConfirmation: PendingAgentConfirmation | null;
  clientSideEffects: Array<{
    kind: 'android_command' | 'schedule_reminder' | 'save_memory' | 'start_research';
    payload: Record<string, unknown>;
  }>;
  createdAt: string;
}

export interface DeepResearchCitation {
  title: string;
  url: string;
  domain: string;
}

export interface DeepResearchHighlight {
  label: string;
  value: string;
  context: string;
}

export interface DeepResearchJob {
  id: string;
  topic: string;
  status: 'planning' | 'running' | 'completed' | 'failed';
  stage: string;
  planSteps: string[];
  thoughts: string[];
  executiveSummary: string;
  spokenSummary: string;
  reportMarkdown: string;
  highlights: DeepResearchHighlight[];
  citations: DeepResearchCitation[];
  interactionId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailyBriefingPayload {
  generatedAt: string;
  workspaceConnected: boolean;
  headline: string;
  focusPriorities: string[];
  worldBrief: string;
  spokenScript: string;
  events: WorkspaceCalendarItem[];
  unreadEmails: WorkspaceEmailItem[];
}

export function getWorkspaceAccessToken(): string | null {
  // Tokens expire after ~55 minutes; clear automatically if stale
  if (inMemoryWorkspaceAccessToken && Date.now() - inMemoryTokenGrantedAt > 55 * 60 * 1000) {
    inMemoryWorkspaceAccessToken = null;
    inMemoryTokenGrantedAt = 0;
  }
  return inMemoryWorkspaceAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  inMemoryWorkspaceAccessToken = null;
  inMemoryTokenGrantedAt = 0;
}

export async function connectGoogleWorkspacePopup(): Promise<{
  user: User;
  accessToken: string;
}> {
  const result = await signInWithPopup(auth, workspaceGoogleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google Workspace access token was not granted. Please try again and allow permissions.');
  }
  inMemoryWorkspaceAccessToken = accessToken;
  inMemoryTokenGrantedAt = Date.now();
  return { user: result.user, accessToken };
}

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getWorkspaceAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchWorkspaceSummary(): Promise<WorkspaceSummaryPayload> {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new Error('Google Workspace is not connected.');
  }
  const res = await fetch('/api/workspace/summary', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    emails?: WorkspaceEmailItem[];
    unreadCount?: number;
    events?: WorkspaceCalendarItem[];
    files?: WorkspaceDriveItem[];
  };
  if (!res.ok || !data.ok) {
    if (res.status === 401) clearWorkspaceAccessToken();
    throw new Error(data.error || 'Unable to load Google Workspace data.');
  }
  return {
    emails: data.emails ?? [],
    unreadCount: data.unreadCount ?? 0,
    events: data.events ?? [],
    files: data.files ?? [],
  };
}

export async function searchWorkspaceDrive(query: string): Promise<WorkspaceDriveItem[]> {
  const token = getWorkspaceAccessToken();
  if (!token) throw new Error('Google Workspace is not connected.');
  const res = await fetch(`/api/workspace/drive?q=${encodeURIComponent(query)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    files?: WorkspaceDriveItem[];
  };
  if (!res.ok || !data.ok) {
    if (res.status === 401) clearWorkspaceAccessToken();
    throw new Error(data.error || 'Drive search failed.');
  }
  return data.files ?? [];
}

export async function runAutonomousAgentMission(params: {
  goal: string;
  assistantName: string;
  locale: string;
  memories: Array<{ key: string; fact: string }>;
  reminders: Array<{ title: string; dueAtMs: number; status: string }>;
  habits: Array<{ name: string; streak: number }>;
}): Promise<AgentMissionPayload> {
  const res = await fetch('/api/agent/run', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    mission?: AgentMissionPayload;
  };
  if (!res.ok || !data.ok || !data.mission) {
    throw new Error(data.error || 'Agent mission could not be completed.');
  }
  return data.mission;
}

export async function confirmAgentAction(params: {
  actionType: PendingAgentConfirmation['actionType'];
  payload: Record<string, unknown>;
}): Promise<{ spokenReply: string; dispatchToAndroid?: boolean }> {
  const res = await fetch('/api/agent/confirm', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify({
      confirmed: true,
      actionType: params.actionType,
      payload: params.payload,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    spokenReply?: string;
    dispatchToAndroid?: boolean;
  };
  if (!res.ok || !data.ok) {
    if (res.status === 401) clearWorkspaceAccessToken();
    throw new Error(data.error || 'Failed to execute confirmed action.');
  }
  return {
    spokenReply: data.spokenReply || 'Action confirmed and completed.',
    dispatchToAndroid: Boolean(data.dispatchToAndroid),
  };
}

export async function planDeepResearch(params: {
  topic: string;
  feedback?: string;
  previousInteractionId?: string;
  locale?: string;
}): Promise<{
  interactionId: string | null;
  refinedTopic: string;
  planSteps: string[];
}> {
  const res = await fetch('/api/research/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    interactionId?: string | null;
    refinedTopic?: string;
    planSteps?: string[];
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to generate research plan.');
  }
  return {
    interactionId: data.interactionId ?? null,
    refinedTopic: data.refinedTopic ?? params.topic,
    planSteps: data.planSteps ?? [],
  };
}

export async function startDeepResearchRun(params: {
  topic: string;
  planSteps?: string[];
  locale?: string;
}): Promise<DeepResearchJob> {
  const res = await fetch('/api/research/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    job?: DeepResearchJob;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Unable to start Deep Research.');
  }
  return data.job;
}

export async function pollDeepResearchStatus(jobId: string): Promise<DeepResearchJob> {
  const res = await fetch(`/api/research/status/${encodeURIComponent(jobId)}`);
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    job?: DeepResearchJob;
  };
  if (!res.ok || !data.ok || !data.job) {
    throw new Error(data.error || 'Unable to check research status.');
  }
  return data.job;
}

export async function askResearchFollowUp(params: {
  question: string;
  previousInteractionId?: string | null;
  reportContext?: string;
}): Promise<{ answer: string; interactionId: string | null; citations: DeepResearchCitation[] }> {
  const res = await fetch('/api/research/followup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    answer?: string;
    interactionId?: string | null;
    citations?: DeepResearchCitation[];
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Follow-up question failed.');
  }
  return {
    answer: data.answer ?? '',
    interactionId: data.interactionId ?? null,
    citations: data.citations ?? [],
  };
}

export async function fetchDailyBriefing(params: {
  assistantName: string;
  userName: string;
  locale: string;
  city?: string;
  reminders: Array<{ title: string; dueAtMs: number; status: string }>;
  habits: Array<{ name: string; streak: number }>;
}): Promise<DailyBriefingPayload> {
  const res = await fetch('/api/briefing/generate', {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
  } & Partial<DailyBriefingPayload>;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Unable to generate daily briefing.');
  }
  return {
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    workspaceConnected: Boolean(data.workspaceConnected),
    headline: data.headline ?? 'Daily Briefing',
    focusPriorities: data.focusPriorities ?? [],
    worldBrief: data.worldBrief ?? '',
    spokenScript: data.spokenScript ?? '',
    events: data.events ?? [],
    unreadEmails: data.unreadEmails ?? [],
  };
}
