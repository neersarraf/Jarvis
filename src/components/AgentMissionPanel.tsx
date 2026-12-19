import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Play,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AgentMissionPayload,
  PendingAgentConfirmation,
} from '../services/workspaceClient';
import type { SyncedAgentRun } from '../services/cloudSyncService';

export interface AgentMissionPanelProps {
  assistantName: string;
  workspaceConnected: boolean;
  isRunning: boolean;
  activeMission: AgentMissionPayload | null;
  pendingConfirmation: PendingAgentConfirmation | null;
  syncedRuns: SyncedAgentRun[];
  errorMessage: string | null;
  onRunMission: (goal: string) => Promise<void>;
  onConfirmAction: (editedPayload: Record<string, unknown>) => Promise<void>;
  onCancelConfirmation: () => void;
  onSpeakText: (text: string) => void;
  onConnectWorkspace: () => Promise<void>;
}

const EXAMPLE_GOALS = [
  'Check my unread Gmail and today Calendar events, then give me a crisp priority summary.',
  'Draft an email to my manager asking for 1 day leave tomorrow, and wait for my confirmation.',
  'Schedule a 30-minute project review on my Calendar tomorrow at 11 AM.',
  'Turn on sleep routine on my Android phone and set a reminder in 15 minutes to drink water.',
];

export function AgentMissionPanel({
  assistantName,
  workspaceConnected,
  isRunning,
  activeMission,
  pendingConfirmation,
  syncedRuns,
  errorMessage,
  onRunMission,
  onConfirmAction,
  onCancelConfirmation,
  onSpeakText,
  onConnectWorkspace,
}: AgentMissionPanelProps) {
  const [goalInput, setGoalInput] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = goalInput.trim();
    if (!clean || isRunning) return;
    setDraftEdits({});
    await onRunMission(clean);
    setGoalInput('');
  };

  const getFieldValue = (key: string): string => {
    if (key in draftEdits) return draftEdits[key];
    const raw = pendingConfirmation?.payload?.[key];
    return typeof raw === 'string' ? raw : '';
  };

  const handleApprove = async () => {
    if (!pendingConfirmation || confirmBusy) return;
    setConfirmBusy(true);
    try {
      const merged: Record<string, unknown> = {
        ...pendingConfirmation.payload,
        ...draftEdits,
      };
      await onConfirmAction(merged);
      setDraftEdits({});
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header & Goal Composer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-950">
              Autonomous Multi-Step Agent
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Give {assistantName} a multi-step goal across Gmail, Calendar, Drive, Web, Reminders, or your Android phone.
            </p>
          </div>
          {!workspaceConnected && (
            <button
              type="button"
              onClick={() => void onConnectWorkspace()}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <Mail className="h-3.5 w-3.5 text-emerald-700" />
              Connect Google Workspace
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={goalInput}
              disabled={isRunning}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="e.g. Check unread emails, inspect today's calendar, and queue a 7 AM alarm..."
              className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isRunning || !goalInput.trim()}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-50"
            >
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Planning &amp; Executing
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Run Mission
                </>
              )}
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {EXAMPLE_GOALS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isRunning}
                onClick={() => setGoalInput(prompt)}
                className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-left text-xs text-slate-700 transition hover:border-slate-300 hover:bg-white disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </form>

        {errorMessage && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </section>

      {/* Human-in-the-Loop Confirmation Gate (Always shown before sending/mutating) */}
      {pendingConfirmation && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/60 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                  Confirmation Required Before Executing
                </p>
                <h3 className="mt-0.5 font-display text-base font-semibold text-slate-950">
                  {pendingConfirmation.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-700">{pendingConfirmation.summary}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-white p-4">
            {pendingConfirmation.actionType === 'send_gmail' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">Recipient Email</span>
                    <input
                      type="email"
                      value={getFieldValue('to')}
                      onChange={(e) => setDraftEdits((p) => ({ ...p, to: e.target.value }))}
                      placeholder="name@example.com"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-600">Subject</span>
                    <input
                      type="text"
                      value={getFieldValue('subject')}
                      onChange={(e) => setDraftEdits((p) => ({ ...p, subject: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="text-xs font-medium text-slate-600">Message Body</span>
                  <textarea
                    rows={4}
                    value={getFieldValue('body')}
                    onChange={(e) => setDraftEdits((p) => ({ ...p, body: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
              </>
            )}

            {pendingConfirmation.actionType === 'create_calendar_event' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-slate-600">Event Title</span>
                  <input
                    type="text"
                    value={getFieldValue('eventSummary') || getFieldValue('subject')}
                    onChange={(e) =>
                      setDraftEdits((p) => ({ ...p, eventSummary: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-600">Start (ISO Date/Time)</span>
                  <input
                    type="text"
                    value={getFieldValue('startIso')}
                    onChange={(e) => setDraftEdits((p) => ({ ...p, startIso: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-slate-600">Location (Optional)</span>
                  <input
                    type="text"
                    value={getFieldValue('location')}
                    onChange={(e) => setDraftEdits((p) => ({ ...p, location: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-slate-600">Description</span>
                  <textarea
                    rows={2}
                    value={getFieldValue('body')}
                    onChange={(e) => setDraftEdits((p) => ({ ...p, body: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
              </div>
            )}

            {(pendingConfirmation.actionType === 'android_whatsapp' ||
              pendingConfirmation.actionType === 'android_call') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-slate-600">Contact / Target</span>
                  <input
                    type="text"
                    value={getFieldValue('contactTarget') || getFieldValue('to')}
                    onChange={(e) =>
                      setDraftEdits((p) => ({ ...p, contactTarget: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </label>
                {pendingConfirmation.actionType === 'android_whatsapp' && (
                  <label className="block sm:col-span-2">
                    <span className="text-xs font-medium text-slate-600">WhatsApp Message</span>
                    <textarea
                      rows={2}
                      value={getFieldValue('body')}
                      onChange={(e) => setDraftEdits((p) => ({ ...p, body: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </label>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={confirmBusy}
              onClick={onCancelConfirmation}
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmBusy}
              onClick={() => void handleApprove()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-800 px-5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-50"
            >
              {confirmBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : pendingConfirmation.actionType === 'create_calendar_event' ? (
                <Calendar className="h-4 w-4" />
              ) : pendingConfirmation.actionType === 'send_gmail' ? (
                <Send className="h-4 w-4" />
              ) : (
                <Smartphone className="h-4 w-4" />
              )}
              Approve &amp; Execute
            </button>
          </div>
        </section>
      )}

      {/* Active Mission Proof-of-Work Timeline */}
      {activeMission && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Latest Mission</p>
              <h3 className="mt-0.5 font-display text-base font-semibold text-slate-950">
                {activeMission.goal}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onSpeakText(activeMission.spokenReply)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
            >
              <Volume2 className="h-3.5 w-3.5 text-emerald-700" />
              Speak Summary
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {activeMission.steps.map((step) => (
              <div
                key={step.id}
                className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-3"
              >
                {step.status === 'completed' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : step.status === 'awaiting_confirmation' ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : step.status === 'failed' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                ) : (
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">{step.title}</p>
                    <span className="font-mono text-[11px] text-slate-500">{step.tool}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">Agent Output</p>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-800">
              {activeMission.summaryMarkdown.replace(/\*\*/g, '')}
            </p>
          </div>
        </section>
      )}

      {/* Synced Mission History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-950">
            Recent Synced Missions
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {syncedRuns.length} saved
          </span>
        </div>

        {syncedRuns.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            <Bot className="mx-auto mb-2 h-5 w-5 text-slate-400" />
            Completed multi-step missions sync automatically to your Firebase account across Web and Android.
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {syncedRuns.slice(0, 8).map((run) => (
              <div key={run.id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{run.goal}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{run.summary}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs font-medium capitalize text-slate-700">
                    {run.status.replace('_', ' ')}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">
                    {run.stepCount} steps
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
