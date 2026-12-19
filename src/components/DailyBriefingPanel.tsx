import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Flame,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Sun,
  Volume2,
} from 'lucide-react';
import type { HabitEntry, ScheduledReminder } from '../engine/personalVault';
import type { DailyBriefingPayload } from '../services/workspaceClient';

export interface DailyBriefingPanelProps {
  assistantName: string;
  workspaceConnected: boolean;
  briefing: DailyBriefingPayload | null;
  briefingLoading: boolean;
  briefingError: string | null;
  reminders: ScheduledReminder[];
  habits: HabitEntry[];
  onRefreshBriefing: (city: string) => Promise<void>;
  onSpeakBriefing: (script: string) => void;
  onAddReminder: (title: string, delayMinutes: number) => void;
  onCompleteReminder: (id: string) => void;
  onCheckInHabit: (id: string) => void;
  onConnectWorkspace: () => Promise<void>;
}

export function DailyBriefingPanel({
  assistantName,
  workspaceConnected,
  briefing,
  briefingLoading,
  briefingError,
  reminders,
  habits,
  onRefreshBriefing,
  onSpeakBriefing,
  onAddReminder,
  onCompleteReminder,
  onCheckInHabit,
  onConnectWorkspace,
}: DailyBriefingPanelProps) {
  const [city, setCity] = useState('New Delhi');
  const [remTitle, setRemTitle] = useState('');
  const [remMinutes, setRemMinutes] = useState('15');

  const pendingReminders = reminders.filter((r) => r.status === 'pending');

  const handleAddRem = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = remTitle.trim();
    const mins = Math.max(1, Math.min(1440, Number(remMinutes) || 15));
    if (!clean) return;
    onAddReminder(clean, mins);
    setRemTitle('');
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Morning Briefing Focal Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-800">
              <Sun className="h-4 w-4" />
              Proactive Daily Briefing
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-slate-950">
              {briefing?.headline || `${assistantName} Morning & Daily Brief`}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City for weather"
              className="min-h-[42px] w-36 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <button
              type="button"
              disabled={briefingLoading}
              onClick={() => void onRefreshBriefing(city)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {briefingLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {briefing ? 'Refresh Brief' : 'Generate Briefing'}
            </button>
            {briefing?.spokenScript && (
              <button
                type="button"
                onClick={() => onSpeakBriefing(briefing.spokenScript)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
              >
                <Volume2 className="h-4 w-4" />
                Play Spoken Briefing
              </button>
            )}
          </div>
        </div>

        {briefingError && (
          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            {briefingError}
          </p>
        )}

        {briefing ? (
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-semibold text-slate-500">Top Priorities Today</p>
                <ul className="mt-2 space-y-2 text-sm text-slate-800">
                  {briefing.focusPriorities.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {briefing.worldBrief && (
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-semibold text-slate-500">Weather &amp; Headlines</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                    {briefing.worldBrief}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-emerald-700" />
                  Today&apos;s Calendar ({briefing.events.length})
                </p>
                {!workspaceConnected ? (
                  <button
                    type="button"
                    onClick={() => void onConnectWorkspace()}
                    className="mt-2 text-xs font-semibold text-emerald-800 underline"
                  >
                    Connect Google Calendar
                  </button>
                ) : briefing.events.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No meetings scheduled for today.</p>
                ) : (
                  <div className="mt-2.5 space-y-2">
                    {briefing.events.slice(0, 4).map((ev) => (
                      <div key={ev.id} className="text-xs">
                        <p className="font-medium text-slate-900">{ev.summary}</p>
                        <p className="font-mono text-[11px] tabular-nums text-slate-500">
                          {ev.startIso
                            ? new Date(ev.startIso).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'All day'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Mail className="h-3.5 w-3.5 text-emerald-700" />
                  Unread Gmail ({briefing.unreadEmails.length})
                </p>
                {!workspaceConnected ? (
                  <button
                    type="button"
                    onClick={() => void onConnectWorkspace()}
                    className="mt-2 text-xs font-semibold text-emerald-800 underline"
                  >
                    Connect Gmail
                  </button>
                ) : briefing.unreadEmails.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">Inbox zero — no unread emails.</p>
                ) : (
                  <div className="mt-2.5 space-y-2">
                    {briefing.unreadEmails.slice(0, 3).map((em) => (
                      <div key={em.id} className="text-xs">
                        <p className="truncate font-medium text-slate-900">{em.subject}</p>
                        <p className="truncate text-[11px] text-slate-500">{em.from}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            Tap &ldquo;Generate Briefing&rdquo; to combine your real Calendar, unread Gmail, speaking reminders, habits, and local weather into one spoken daily brief.
          </div>
        )}
      </section>

      {/* Proactive Speaking Reminders & Habits Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-950">
              <Bell className="h-4 w-4 text-emerald-700" />
              Exact-Time Speaking Reminders
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {pendingReminders.length} pending
            </span>
          </div>

          <form onSubmit={handleAddRem} className="mt-3.5 flex gap-2">
            <input
              type="text"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Remind me to..."
              className="min-h-[42px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <input
              type="number"
              min={1}
              max={1440}
              value={remMinutes}
              onChange={(e) => setRemMinutes(e.target.value)}
              aria-label="Minutes from now"
              className="min-h-[42px] w-20 rounded-xl border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!remTitle.trim()}
              className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Min
            </button>
          </form>

          <div className="mt-4 divide-y divide-slate-100">
            {reminders.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No speaking reminders yet. Add one above or say &ldquo;10 minute baad yaad dilana...&rdquo;
              </p>
            ) : (
              reminders.slice(0, 8).map((rem) => (
                <div key={rem.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm ${
                        rem.status === 'completed'
                          ? 'text-slate-400 line-through'
                          : 'font-medium text-slate-900'
                      }`}
                    >
                      {rem.title}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-slate-500">
                      {new Date(rem.dueAtMs).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {rem.status}
                    </p>
                  </div>
                  {rem.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => onCompleteReminder(rem.id)}
                      className="min-h-[36px] shrink-0 rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Done
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-950">
              <Flame className="h-4 w-4 text-amber-600" />
              Daily Habits &amp; Streaks
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {habits.length} tracked
            </span>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {habits.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Tell Jarvis &ldquo;Gym habit add karo&rdquo; or &ldquo;Meditation done&rdquo; to track streaks across Web and Android.
              </p>
            ) : (
              habits.map((habit) => (
                <div key={habit.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{habit.name}</p>
                    <p className="font-mono text-xs tabular-nums text-slate-500">
                      {habit.streak} day streak · Last: {habit.lastCheckedDate || 'Not yet'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCheckInHabit(habit.id)}
                    className="min-h-[38px] rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    Check In
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
