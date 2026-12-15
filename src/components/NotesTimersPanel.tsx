import { useState, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  formatSecondsClock,
  type CalendarEventItem,
  type CountdownTimer,
  type NoteCategory,
  type PersonalNote,
} from '../engine/assistantPowerSuite';

interface NotesTimersPanelProps {
  notes: PersonalNote[];
  timers: CountdownTimer[];
  calendarEvents: CalendarEventItem[];
  onAddNote: (content: string, category: NoteCategory) => void;
  onToggleNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onReadShoppingListVoice: () => void;
  onStartTimer: (seconds: number, label: string) => void;
  onToggleTimer: (id: string) => void;
  onResetTimer: (id: string) => void;
  onDeleteTimer: (id: string) => void;
  onAddCalendarEvent: (title: string, dateLabel: string, timeLabel: string, location: string) => void;
  onDeleteCalendarEvent: (id: string) => void;
}

export function NotesTimersPanel({
  notes,
  timers,
  calendarEvents,
  onAddNote,
  onToggleNote,
  onDeleteNote,
  onReadShoppingListVoice,
  onStartTimer,
  onToggleTimer,
  onResetTimer,
  onDeleteTimer,
  onAddCalendarEvent,
  onDeleteCalendarEvent,
}: NotesTimersPanelProps) {
  const [noteFilter, setNoteFilter] = useState<NoteCategory | 'all'>('all');
  const [noteInput, setNoteInput] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('shopping');

  const [timerMins, setTimerMins] = useState('5');
  const [timerLabel, setTimerLabel] = useState('');

  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState('Tomorrow');
  const [eventTime, setEventTime] = useState('04:00 PM');

  const filteredNotes = notes.filter((n) => noteFilter === 'all' || n.category === noteFilter);

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onAddNote(noteInput.trim(), noteCategory);
    setNoteInput('');
  };

  const handleTimerSubmit = (e: FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0.25, Math.min(360, Number(timerMins) || 5));
    const seconds = Math.round(mins * 60);
    onStartTimer(seconds, timerLabel.trim() || `${mins} min Timer`);
    setTimerLabel('');
  };

  const handleEventSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    onAddCalendarEvent(eventTitle.trim(), eventDate.trim() || 'Today', eventTime.trim() || '04:00 PM', '');
    setEventTitle('');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Live Countdown Timers */}
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Live Countdown Timers</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Say &ldquo;10 minute ka timer lagao&rdquo; or start a quick timer below.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {[
              { label: '1m', secs: 60 },
              { label: '5m', secs: 300 },
              { label: '10m', secs: 600 },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => onStartTimer(q.secs, `${q.label} Quick Timer`)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                + {q.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleTimerSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min="1"
            max="360"
            value={timerMins}
            onChange={(e) => setTimerMins(e.target.value)}
            aria-label="Timer minutes"
            className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-700 focus:outline-none"
          />
          <span className="text-slate-500">min</span>
          <input
            type="text"
            value={timerLabel}
            onChange={(e) => setTimerLabel(e.target.value)}
            placeholder="Label (e.g. Tea, Workout)"
            aria-label="Timer label"
            className="min-w-[150px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-900 whitespace-nowrap"
          >
            <Timer className="h-3.5 w-3.5" />
            <span>Start Timer</span>
          </button>
        </form>

        {timers.length === 0 ? (
          <p className="py-2 text-slate-500">
            No active timers. Tap +1m or say &ldquo;5 minute ka timer lagao&rdquo;.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {timers.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`font-mono text-base font-bold tabular-nums ${
                      t.status === 'done'
                        ? 'text-red-700'
                        : t.status === 'running'
                          ? 'text-emerald-800'
                          : 'text-slate-600'
                    }`}
                  >
                    {formatSecondsClock(t.remainingSeconds)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{t.label}</p>
                    <p className="text-[11px] text-slate-500 capitalize">{t.status}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t.status === 'running' ? `Pause ${t.label}` : `Resume ${t.label}`}
                    onClick={() => onToggleTimer(t.id)}
                    className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
                  >
                    {t.status === 'running' ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Reset ${t.label}`}
                    onClick={() => onResetTimer(t.id)}
                    className="rounded-md border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${t.label}`}
                    onClick={() => onDeleteTimer(t.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 2. Voice Notes & Shopping / To-Do Lists */}
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Voice Notes &amp; Shopping List
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Say &ldquo;Shopping list me doodh add karo&rdquo; or &ldquo;Note likho...&rdquo;
            </p>
          </div>
          <button
            type="button"
            onClick={onReadShoppingListVoice}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Volume2 className="h-3.5 w-3.5 text-emerald-700" />
            <span>Read Shopping List</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter notes by category"
            className="inline-flex rounded-lg bg-slate-100 p-0.5"
          >
            {(
              [
                { id: 'all', label: `All (${notes.length})` },
                { id: 'shopping', label: 'Shopping' },
                { id: 'note', label: 'Notes' },
                { id: 'todo', label: 'To-Do' },
              ] as { id: NoteCategory | 'all'; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={noteFilter === tab.id}
                onClick={() => setNoteFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  noteFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleNoteSubmit} className="flex flex-wrap items-center gap-2">
          <select
            aria-label="New item category"
            value={noteCategory}
            onChange={(e) => setNoteCategory(e.target.value as NoteCategory)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
          >
            <option value="shopping">Shopping</option>
            <option value="note">Note</option>
            <option value="todo">To-Do</option>
          </select>
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Add item or quick note..."
            aria-label="Note or shopping item text"
            className="min-w-[160px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-900 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {filteredNotes.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 py-2">
              <button
                type="button"
                onClick={() => onToggleNote(item.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    item.completed ? 'text-emerald-700' : 'text-slate-300'
                  }`}
                />
                <span
                  className={`truncate ${
                    item.completed ? 'text-slate-400 line-through' : 'font-medium text-slate-900'
                  }`}
                >
                  {item.content}
                </span>
              </button>
              <span className="text-[11px] capitalize text-slate-500">
                {item.category} · {item.createdAt}
              </span>
              <button
                type="button"
                aria-label={`Delete ${item.content}`}
                onClick={() => onDeleteNote(item.id)}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* 3. Calendar Events */}
      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Calendar Events</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Say &ldquo;Kal 3 baje dentist meeting add karo&rdquo; or schedule an event below.
          </p>
        </div>

        <form onSubmit={handleEventSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            type="text"
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            placeholder="Event title"
            aria-label="Calendar event title"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 sm:col-span-2 focus:border-emerald-700 focus:outline-none"
          />
          <input
            type="text"
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
            placeholder="Today / Tomorrow"
            aria-label="Calendar event date"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              placeholder="04:00 PM"
              aria-label="Calendar event time"
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Add calendar event"
              className="inline-flex items-center justify-center rounded-lg bg-emerald-800 px-3 py-1.5 text-white hover:bg-emerald-900"
            >
              <Calendar className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>

        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {calendarEvents.map((ev) => (
            <li key={ev.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900">{ev.title}</p>
                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {ev.dateLabel} · {ev.timeLabel}
                  {ev.location ? ` · ${ev.location}` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label={`Delete ${ev.title}`}
                onClick={() => onDeleteCalendarEvent(ev.id)}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
