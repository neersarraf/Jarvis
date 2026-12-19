import React, { useState } from 'react';
import {
  Calendar,
  ExternalLink,
  FolderOpen,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react';
import {
  searchWorkspaceDrive,
  type PendingAgentConfirmation,
  type WorkspaceDriveItem,
  type WorkspaceSummaryPayload,
} from '../services/workspaceClient';
import type { SyncedDeviceCommand } from '../services/cloudSyncService';

export interface WorkspaceAndroidPanelProps {
  workspaceConnected: boolean;
  workspaceLoading: boolean;
  workspaceError: string | null;
  workspaceData: WorkspaceSummaryPayload | null;
  deviceCommands: SyncedDeviceCommand[];
  isSignedIn: boolean;
  onConnectWorkspace: () => Promise<void>;
  onRefreshWorkspace: () => Promise<void>;
  onRequestConfirmation: (confirmation: PendingAgentConfirmation) => void;
  onQueueAndroidCommand: (commandText: string, actionType: string, target?: string) => Promise<void>;
  onOpenAndroidTools: () => void;
}

const QUICK_ANDROID_COMMANDS = [
  { label: 'Sleep Routine', command: 'Sleep routine chala do', actionType: 'smart_routine', target: 'sleep' },
  { label: 'Office Mode', command: 'Office mode on karo', actionType: 'smart_routine', target: 'office' },
  { label: 'Driving Mode', command: 'Driving mode on karo', actionType: 'smart_routine', target: 'driving' },
  { label: 'Torch ON', command: 'Torch on karo', actionType: 'torch', target: 'on' },
  { label: 'DND ON', command: 'Do not disturb on karo', actionType: 'dnd', target: 'on' },
  { label: '6:30 AM Alarm', command: 'Subah 6:30 ka alarm laga do', actionType: 'set_alarm', target: '06:30' },
];

export function WorkspaceAndroidPanel({
  workspaceConnected,
  workspaceLoading,
  workspaceError,
  workspaceData,
  deviceCommands,
  isSignedIn,
  onConnectWorkspace,
  onRefreshWorkspace,
  onRequestConfirmation,
  onQueueAndroidCommand,
  onOpenAndroidTools,
}: WorkspaceAndroidPanelProps) {
  const [driveQuery, setDriveQuery] = useState('');
  const [driveResults, setDriveResults] = useState<WorkspaceDriveItem[] | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);

  const [showComposeEmail, setShowComposeEmail] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  const [showNewEvent, setShowNewEvent] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventStart, setEventStart] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [eventLocation, setEventLocation] = useState('');

  const [customAndroidCmd, setCustomAndroidCmd] = useState('');
  const [relayBusy, setRelayBusy] = useState(false);

  const handleDriveSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveQuery.trim()) {
      setDriveResults(null);
      return;
    }
    setDriveBusy(true);
    try {
      const files = await searchWorkspaceDrive(driveQuery.trim());
      setDriveResults(files);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleStageEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailTo.trim() || !emailBody.trim()) return;
    onRequestConfirmation({
      id: `cfm_mail_${Date.now()}`,
      actionType: 'send_gmail',
      title: `Send Gmail to ${emailTo.trim()}`,
      summary: `Subject: ${emailSubject.trim() || '(No subject)'}`,
      payload: {
        to: emailTo.trim(),
        subject: emailSubject.trim() || 'Message from Jarvis',
        body: emailBody.trim(),
      },
    });
    setShowComposeEmail(false);
    setEmailTo('');
    setEmailSubject('');
    setEmailBody('');
  };

  const handleStageEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim() || !eventStart) return;
    const iso = new Date(eventStart).toISOString();
    onRequestConfirmation({
      id: `cfm_cal_${Date.now()}`,
      actionType: 'create_calendar_event',
      title: `Create Calendar Event: ${eventTitle.trim()}`,
      summary: `Starts ${new Date(iso).toLocaleString('en-IN')}`,
      payload: {
        eventSummary: eventTitle.trim(),
        startIso: iso,
        location: eventLocation.trim(),
        body: '',
      },
    });
    setShowNewEvent(false);
    setEventTitle('');
    setEventLocation('');
  };

  const handleSendAndroidCmd = async (commandText: string, actionType: string, target?: string) => {
    if (!commandText.trim() || relayBusy) return;
    setRelayBusy(true);
    try {
      await onQueueAndroidCommand(commandText.trim(), actionType, target);
      setCustomAndroidCmd('');
    } finally {
      setRelayBusy(false);
    }
  };

  const displayedDriveFiles = driveResults ?? workspaceData?.files ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Real Google Workspace Connection Gate or Live Data */}
      {!workspaceConnected ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="mx-auto max-w-xl text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-slate-950">
              Connect Google Workspace
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Sign in with your Google account so Jarvis can read real Gmail threads, inspect and create Google Calendar events, and search Google Drive files during Live Calls and Agent missions.
            </p>
            <div className="mt-5 grid gap-3 text-left sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3.5">
                <Mail className="h-4 w-4 text-emerald-700" />
                <p className="mt-2 text-xs font-semibold text-slate-900">Gmail</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Read inbox &amp; send only after your explicit confirmation.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5">
                <Calendar className="h-4 w-4 text-emerald-700" />
                <p className="mt-2 text-xs font-semibold text-slate-900">Calendar</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  View real agenda &amp; schedule meetings with confirmation.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5">
                <FolderOpen className="h-4 w-4 text-emerald-700" />
                <p className="mt-2 text-xs font-semibold text-slate-900">Drive</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Search documents &amp; open files directly from voice.
                </p>
              </div>
            </div>

            {workspaceError && (
              <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
                {workspaceError}
              </p>
            )}

            <button
              type="button"
              disabled={workspaceLoading}
              onClick={() => void onConnectWorkspace()}
              className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-800 px-6 py-3 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-50"
            >
              {workspaceLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Connect Gmail, Calendar &amp; Drive
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                Google Workspace Connected
              </h2>
              <p className="text-xs text-slate-500">
                Live Gmail, Calendar, and Drive access active in memory for this session.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowComposeEmail((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Send className="h-3.5 w-3.5 text-emerald-700" />
                Compose Email
              </button>
              <button
                type="button"
                onClick={() => setShowNewEvent((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-700" />
                New Event
              </button>
              <button
                type="button"
                disabled={workspaceLoading}
                onClick={() => void onRefreshWorkspace()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {workspaceLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync
              </button>
            </div>
          </div>

          {workspaceError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
              {workspaceError}
            </p>
          )}

          {showComposeEmail && (
            <form
              onSubmit={handleStageEmail}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <p className="font-display text-sm font-semibold text-slate-950">
                Draft Email (Will Ask Final Confirmation Before Sending)
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="Recipient email"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="Subject"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <textarea
                rows={3}
                required
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Write your message..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowComposeEmail(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-800 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Review &amp; Confirm
                </button>
              </div>
            </form>
          )}

          {showNewEvent && (
            <form
              onSubmit={handleStageEvent}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <p className="font-display text-sm font-semibold text-slate-950">
                Draft Calendar Event (Will Ask Final Confirmation)
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Meeting title"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="datetime-local"
                  required
                  value={eventStart}
                  onChange={(e) => setEventStart(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
                <input
                  type="text"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  placeholder="Location (optional)"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewEvent(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-800 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Review &amp; Confirm
                </button>
              </div>
            </form>
          )}

          <div className="grid gap-5 lg:grid-cols-3">
            {/* Gmail Column */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-slate-950">
                  <Mail className="h-4 w-4 text-emerald-700" />
                  Gmail Inbox
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {workspaceData?.unreadCount ?? 0} unread
                </span>
              </div>
              <div className="mt-3 divide-y divide-slate-100">
                {(workspaceData?.emails ?? []).length === 0 ? (
                  <p className="py-5 text-xs text-slate-500">No recent emails found.</p>
                ) : (
                  (workspaceData?.emails ?? []).map((mail) => (
                    <div key={mail.id} className="py-3">
                      <p
                        className={`truncate text-xs ${
                          mail.unread ? 'font-semibold text-slate-950' : 'font-medium text-slate-700'
                        }`}
                      >
                        {mail.subject}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">{mail.from}</p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{mail.snippet}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Calendar Column */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-slate-950">
                  <Calendar className="h-4 w-4 text-emerald-700" />
                  Upcoming Calendar
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {(workspaceData?.events ?? []).length}
                </span>
              </div>
              <div className="mt-3 divide-y divide-slate-100">
                {(workspaceData?.events ?? []).length === 0 ? (
                  <p className="py-5 text-xs text-slate-500">No upcoming events in the next 7 days.</p>
                ) : (
                  (workspaceData?.events ?? []).map((ev) => (
                    <div key={ev.id} className="py-3">
                      <p className="text-xs font-semibold text-slate-900">{ev.summary}</p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                        {ev.startIso ? new Date(ev.startIso).toLocaleString('en-IN') : 'All day'}
                      </p>
                      {ev.location && (
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">{ev.location}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Drive Column */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-slate-950">
                  <FolderOpen className="h-4 w-4 text-emerald-700" />
                  Google Drive
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {displayedDriveFiles.length}
                </span>
              </div>
              <form onSubmit={(e) => void handleDriveSearch(e)} className="mt-3 flex gap-1.5">
                <input
                  type="text"
                  value={driveQuery}
                  onChange={(e) => setDriveQuery(e.target.value)}
                  placeholder="Search Drive files..."
                  className="min-h-[36px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={driveBusy}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
                >
                  {driveBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                </button>
              </form>
              <div className="mt-3 divide-y divide-slate-100">
                {displayedDriveFiles.length === 0 ? (
                  <p className="py-5 text-xs text-slate-500">No matching Drive files.</p>
                ) : (
                  displayedDriveFiles.map((file) => (
                    <a
                      key={file.id}
                      href={file.webViewLink || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 py-2.5 text-xs text-slate-800 hover:text-emerald-800"
                    >
                      <span className="truncate font-medium">{file.name}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </a>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Paired Android Phone Voice Control & Sync Relay */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-display text-base font-semibold text-slate-950">
              <Smartphone className="h-4 w-4 text-emerald-700" />
              Paired Android Phone Control &amp; Cloud Relay
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Dispatch verified voice actions to your Android APK via real-time Firebase sync and local simulator.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAndroidTools}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Wrench className="h-3.5 w-3.5" />
            Android APK &amp; Simulator Tools
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {QUICK_ANDROID_COMMANDS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={relayBusy}
              onClick={() => void handleSendAndroidCmd(item.command, item.actionType, item.target)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-emerald-300 hover:bg-emerald-50/60"
            >
              {item.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendAndroidCmd(customAndroidCmd, 'voice_command');
          }}
          className="mt-3 flex gap-2"
        >
          <input
            type="text"
            value={customAndroidCmd}
            onChange={(e) => setCustomAndroidCmd(e.target.value)}
            placeholder="Send any voice command to your paired Android phone (e.g. Open Spotify, 5 min timer)..."
            className="min-h-[42px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={relayBusy || !customAndroidCmd.trim()}
            className="min-h-[42px] rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
          >
            Dispatch
          </button>
        </form>

        {!isSignedIn && (
          <p className="mt-2.5 text-[11px] text-slate-500">
            Sign in with Google to sync commands live to your Android phone via Firestore.
          </p>
        )}

        {deviceCommands.length > 0 && (
          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {deviceCommands.slice(0, 5).map((cmd) => (
              <div key={cmd.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                <span className="truncate font-medium text-slate-800">{cmd.commandText}</span>
                <span className="shrink-0 font-mono text-[11px] text-slate-500">
                  {cmd.status} · {cmd.source}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
