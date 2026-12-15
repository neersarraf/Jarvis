import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Pencil, Play, Plus, RotateCcw, Trash2, Upload, Wand2, X } from 'lucide-react';
import {
  describeCustomRuleAction,
  parseImportedCustomRules,
  parseTriggerListInput,
  serializeCustomRules,
  validateCustomRuleDraft,
  type CustomRuleAction,
  type CustomRuleMatchMode,
  type CustomVoiceRule,
} from '../engine/customRules';
import type { ContactRecord, InstalledAppRecord, MediaActionType } from '../engine/types';

interface CustomRulesModalProps {
  isOpen: boolean;
  assistantName: string;
  rules: CustomVoiceRule[];
  contacts: ContactRecord[];
  installedApps: InstalledAppRecord[];
  onClose: () => void;
  onSaveRule: (rule: CustomVoiceRule) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  onRestoreStarterRules: () => void;
  onImportRules: (imported: CustomVoiceRule[]) => void;
  onTestTrigger: (triggerPhrase: string) => void;
}

type ActionKind = CustomRuleAction['kind'];

const ACTION_TYPE_OPTIONS: ReadonlyArray<{ kind: ActionKind; label: string }> = [
  { kind: 'speak_reply', label: 'Speak Custom Reply' },
  { kind: 'run_command', label: 'Run Any Jarvis Command' },
  { kind: 'send_whatsapp', label: 'Send WhatsApp Message' },
  { kind: 'send_sms', label: 'Send SMS Text' },
  { kind: 'call_contact', label: 'Call Contact' },
  { kind: 'set_alarm', label: 'Set Alarm' },
  { kind: 'add_reminder', label: 'Add Reminder' },
  { kind: 'open_app', label: 'Open Installed App' },
  { kind: 'media_control', label: 'Control Media Playback' },
];

export function CustomRulesModal({
  isOpen,
  assistantName,
  rules,
  contacts,
  installedApps,
  onClose,
  onSaveRule,
  onToggleRule,
  onDeleteRule,
  onRestoreStarterRules,
  onImportRules,
  onTestTrigger,
}: CustomRulesModalProps) {
  const defaultContact = contacts[0]?.displayName ?? 'Mom';
  const defaultApp = installedApps[0]?.label ?? 'Spotify';
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [triggersRaw, setTriggersRaw] = useState('');
  const [matchMode, setMatchMode] = useState<CustomRuleMatchMode>('contains');
  const [actionKind, setActionKind] = useState<ActionKind>('speak_reply');

  // Action-specific form fields
  const [spokenReply, setSpokenReply] = useState('');
  const [targetUtterance, setTargetUtterance] = useState('Jarvis, morning briefing sunao');
  const [contactName, setContactName] = useState(defaultContact);
  const [messageText, setMessageText] = useState('');
  const [alarmTime, setAlarmTime] = useState('06:30');
  const [alarmLabel, setAlarmLabel] = useState('Morning Routine');
  const [reminderTime, setReminderTime] = useState('6:00 PM');
  const [reminderTitle, setReminderTitle] = useState('');
  const [appName, setAppName] = useState(defaultApp);
  const [mediaAction, setMediaAction] = useState<MediaActionType>('play');
  const [formError, setFormError] = useState<string | null>(null);
  const [transferNotice, setTransferNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeCount = rules.filter((r) => r.enabled).length;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setTriggersRaw('');
    setMatchMode('contains');
    setActionKind('speak_reply');
    setSpokenReply('');
    setTargetUtterance('Jarvis, morning briefing sunao');
    setContactName(defaultContact);
    setMessageText('');
    setAlarmTime('06:30');
    setAlarmLabel('Morning Routine');
    setReminderTime('6:00 PM');
    setReminderTitle('');
    setAppName(defaultApp);
    setMediaAction('play');
    setFormError(null);
  };

  const loadRuleForEdit = (rule: CustomVoiceRule) => {
    setEditingId(rule.id);
    setName(rule.name);
    setTriggersRaw(rule.triggers.join(', '));
    setMatchMode(rule.matchMode);
    setActionKind(rule.action.kind);
    setFormError(null);

    switch (rule.action.kind) {
      case 'speak_reply':
        setSpokenReply(rule.action.spokenReply);
        break;
      case 'run_command':
        setTargetUtterance(rule.action.targetUtterance);
        break;
      case 'call_contact':
        setContactName(rule.action.contactName);
        break;
      case 'send_whatsapp':
      case 'send_sms':
        setContactName(rule.action.contactName);
        setMessageText(rule.action.message);
        break;
      case 'set_alarm':
        setAlarmTime(rule.action.time24);
        setAlarmLabel(rule.action.label);
        break;
      case 'add_reminder':
        setReminderTime(rule.action.timeLabel);
        setReminderTitle(rule.action.title);
        break;
      case 'open_app':
        setAppName(rule.action.appName);
        break;
      case 'media_control':
        setMediaAction(rule.action.mediaAction);
        break;
    }
  };

  const buildCurrentAction = (): CustomRuleAction => {
    switch (actionKind) {
      case 'speak_reply':
        return { kind: 'speak_reply', spokenReply: spokenReply.trim() };
      case 'run_command':
        return { kind: 'run_command', targetUtterance: targetUtterance.trim() };
      case 'call_contact':
        return { kind: 'call_contact', contactName: contactName.trim() };
      case 'send_whatsapp':
        return {
          kind: 'send_whatsapp',
          contactName: contactName.trim(),
          message: messageText.trim(),
        };
      case 'send_sms':
        return {
          kind: 'send_sms',
          contactName: contactName.trim(),
          message: messageText.trim(),
        };
      case 'set_alarm':
        return {
          kind: 'set_alarm',
          time24: alarmTime.trim(),
          label: alarmLabel.trim() || name.trim() || 'Custom Alarm',
        };
      case 'add_reminder':
        return {
          kind: 'add_reminder',
          timeLabel: reminderTime.trim() || 'Today',
          title: reminderTitle.trim(),
        };
      case 'open_app':
        return { kind: 'open_app', appName: appName.trim() };
      case 'media_control':
        return { kind: 'media_control', mediaAction };
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const action = buildCurrentAction();
    const validationError = validateCustomRuleDraft({
      name,
      triggersRaw,
      action,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const existing = editingId ? rules.find((r) => r.id === editingId) : null;
    const savedRule: CustomVoiceRule = {
      id: existing?.id ?? `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      triggers: parseTriggerListInput(triggersRaw),
      matchMode,
      action,
      enabled: existing?.enabled ?? true,
      createdAt: existing?.createdAt ?? new Date().toISOString().slice(0, 10),
    };

    onSaveRule(savedRule);
    resetForm();
  };

  const handleExportRulesJson = () => {
    const json = serializeCustomRules(rules);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'jarvis-custom-voice-rules.json';
    link.click();
    URL.revokeObjectURL(url);
    setTransferNotice({ kind: 'ok', text: `Exported ${rules.length} rule(s) to JSON.` });
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = parseImportedCustomRules(content);
      if (result.error) {
        setTransferNotice({ kind: 'err', text: result.error });
        return;
      }
      onImportRules(result.rules);
      setTransferNotice({
        kind: 'ok',
        text: `Imported ${result.rules.length} custom rule(s) into your workspace.`,
      });
    };
    reader.onerror = () => {
      setTransferNotice({ kind: 'err', text: 'Could not read that JSON file.' });
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-rules-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2
                id="custom-rules-modal-title"
                className="flex items-center gap-2 text-base font-semibold text-slate-900"
              >
                <Wand2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>Custom Voice Trigger Rules</span>
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {activeCount} active of {rules.length} · Hinglish &amp; English
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Map your own Hinglish or English phrases to custom {assistantName} replies, calls, WhatsApp messages, alarms, or app launches.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom rules modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-Column Body */}
        <div className="grid flex-1 grid-cols-1 divide-y divide-slate-200 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_360px] lg:divide-x lg:divide-y-0">
          {/* Left Panel: Saved Rules List */}
          <div className="p-5 lg:overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">Your Saved Trigger Rules</h3>
              <div className="flex items-center gap-1.5">
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFileChange}
                  className="sr-only"
                  aria-label="Import custom rules JSON file"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  <span>Import JSON</span>
                </button>
                <button
                  type="button"
                  disabled={rules.length === 0}
                  onClick={handleExportRulesJson}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            {transferNotice && (
              <p
                role={transferNotice.kind === 'err' ? 'alert' : 'status'}
                className={`mt-2.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  transferNotice.kind === 'err'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                {transferNotice.text}
              </p>
            )}

            {rules.length === 0 ? (
              <div className="mt-4 border-t border-slate-100 py-10 text-center">
                <p className="text-sm font-medium text-slate-800">No custom trigger rules yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Create a rule on the right to teach {assistantName} your own Hinglish or English shortcuts.
                </p>
                <button
                  type="button"
                  onClick={onRestoreStarterRules}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restore Starter Rules</span>
                </button>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                {rules.map((rule) => (
                  <li key={rule.id} className="py-3.5 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <p
                            className={`font-semibold ${
                              rule.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                            }`}
                          >
                            {rule.name}
                          </p>
                          <span className="text-[11px] text-slate-500">
                            {rule.matchMode === 'exact' ? 'Exact match' : 'Contains phrase'}
                            <span aria-hidden="true"> · </span>
                            {rule.enabled ? 'Active' : 'Paused'}
                          </span>
                        </div>

                        <p className="mt-1 font-medium text-emerald-800">
                          {rule.triggers.map((t) => `“${t}”`).join(' · ')}
                        </p>
                        <p className="mt-1 text-slate-600">
                          {describeCustomRuleAction(rule.action)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleRule(rule.id)}
                          aria-pressed={rule.enabled}
                          aria-label={`${rule.enabled ? 'Disable' : 'Enable'} ${rule.name}`}
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                            rule.enabled
                              ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {rule.enabled ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          disabled={!rule.enabled}
                          onClick={() => {
                            const phrase = rule.triggers[0];
                            if (phrase) {
                              onTestTrigger(phrase);
                              onClose();
                            }
                          }}
                          aria-label={`Test ${rule.name}`}
                          title="Run this trigger in simulator"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                        >
                          <Play className="h-3 w-3 text-emerald-700" />
                          <span>Test</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => loadRuleForEdit(rule)}
                          aria-label={`Edit ${rule.name}`}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingId === rule.id) resetForm();
                            onDeleteRule(rule.id);
                          }}
                          aria-label={`Delete ${rule.name}`}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Right Panel: Create / Edit Rule Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5 bg-slate-50/60 p-5 lg:overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                {editingId ? 'Edit Custom Rule' : 'Create New Trigger Rule'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label htmlFor="custom-rule-name" className="block text-xs font-medium text-slate-700">
                Rule Name
              </label>
              <input
                id="custom-rule-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Office Focus Mode"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="custom-rule-triggers"
                className="block text-xs font-medium text-slate-700"
              >
                Hinglish / English Trigger Phrases
              </label>
              <input
                id="custom-rule-triggers"
                type="text"
                value={triggersRaw}
                onChange={(e) => setTriggersRaw(e.target.value)}
                placeholder="e.g. Office mode, Kaam shuru karo"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Separate multiple phrases with commas. Wake words like &ldquo;Jarvis&rdquo; are stripped automatically.
              </p>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700">Match Mode</span>
              <div
                role="group"
                aria-label="Trigger match mode"
                className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1"
              >
                <button
                  type="button"
                  aria-pressed={matchMode === 'contains'}
                  onClick={() => setMatchMode('contains')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    matchMode === 'contains'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Contains Phrase
                </button>
                <button
                  type="button"
                  aria-pressed={matchMode === 'exact'}
                  onClick={() => setMatchMode('exact')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    matchMode === 'exact'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Exact Phrase
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="custom-rule-action-kind"
                className="block text-xs font-medium text-slate-700"
              >
                Mapped Action
              </label>
              <select
                id="custom-rule-action-kind"
                value={actionKind}
                onChange={(e) => setActionKind(e.target.value as ActionKind)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              >
                {ACTION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.kind} value={opt.kind}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Dynamic Action Fields */}
            {actionKind === 'speak_reply' && (
              <div>
                <label
                  htmlFor="custom-rule-spoken-reply"
                  className="block text-xs font-medium text-slate-700"
                >
                  Custom Spoken Reply
                </label>
                <textarea
                  id="custom-rule-spoken-reply"
                  rows={3}
                  value={spokenReply}
                  onChange={(e) => setSpokenReply(e.target.value)}
                  placeholder="e.g. Office mode active kar diya hai. Sab notifications silent hain."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            )}

            {actionKind === 'run_command' && (
              <div>
                <label
                  htmlFor="custom-rule-target-cmd"
                  className="block text-xs font-medium text-slate-700"
                >
                  Target Jarvis Command
                </label>
                <input
                  id="custom-rule-target-cmd"
                  type="text"
                  value={targetUtterance}
                  onChange={(e) => setTargetUtterance(e.target.value)}
                  placeholder="e.g. Mere unread mails padh ke batao"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            )}

            {(actionKind === 'call_contact' ||
              actionKind === 'send_whatsapp' ||
              actionKind === 'send_sms') && (
              <div>
                <label
                  htmlFor="custom-rule-contact"
                  className="block text-xs font-medium text-slate-700"
                >
                  Contact
                </label>
                <select
                  id="custom-rule-contact"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                >
                  {contacts.map((c) => (
                    <option key={c.id} value={c.displayName}>
                      {c.displayName} ({c.phoneNumber})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(actionKind === 'send_whatsapp' || actionKind === 'send_sms') && (
              <div>
                <label
                  htmlFor="custom-rule-message"
                  className="block text-xs font-medium text-slate-700"
                >
                  Message Body
                </label>
                <input
                  id="custom-rule-message"
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="e.g. Traffic me hoon, 15 minute me aata hoon"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            )}

            {actionKind === 'set_alarm' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="custom-rule-alarm-time"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Time (24h)
                  </label>
                  <input
                    id="custom-rule-alarm-time"
                    type="time"
                    value={alarmTime}
                    onChange={(e) => setAlarmTime(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="custom-rule-alarm-label"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Alarm Label
                  </label>
                  <input
                    id="custom-rule-alarm-label"
                    type="text"
                    value={alarmLabel}
                    onChange={(e) => setAlarmLabel(e.target.value)}
                    placeholder="Gym Workout"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {actionKind === 'add_reminder' && (
              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="custom-rule-reminder-time"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Reminder Time
                  </label>
                  <input
                    id="custom-rule-reminder-time"
                    type="text"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    placeholder="e.g. 8:00 PM"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="custom-rule-reminder-title"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Reminder Title
                  </label>
                  <input
                    id="custom-rule-reminder-title"
                    type="text"
                    value={reminderTitle}
                    onChange={(e) => setReminderTitle(e.target.value)}
                    placeholder="e.g. Pay electricity bill"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {actionKind === 'open_app' && (
              <div>
                <label
                  htmlFor="custom-rule-app"
                  className="block text-xs font-medium text-slate-700"
                >
                  Android App
                </label>
                <select
                  id="custom-rule-app"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                >
                  {installedApps.map((app) => (
                    <option key={app.packageName} value={app.label}>
                      {app.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {actionKind === 'media_control' && (
              <div>
                <label
                  htmlFor="custom-rule-media"
                  className="block text-xs font-medium text-slate-700"
                >
                  Playback Action
                </label>
                <select
                  id="custom-rule-media"
                  value={mediaAction}
                  onChange={(e) => setMediaAction(e.target.value as MediaActionType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                >
                  <option value="play">Play Music</option>
                  <option value="pause">Pause Music</option>
                  <option value="next">Next Track</option>
                  <option value="previous">Previous Track</option>
                  <option value="toggle">Toggle Play / Pause</option>
                </select>
              </div>
            )}

            {formError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-900"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{editingId ? 'Update Trigger Rule' : 'Save Trigger Rule'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
