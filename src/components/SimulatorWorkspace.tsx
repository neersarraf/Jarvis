import { useState, type FormEvent } from 'react';
import {
  AudioLines,
  BellPlus,
  BookOpen,
  Mic,
  MicOff,
  Pause,
  PhoneCall,
  Play,
  Plus,
  Radio,
  Send,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type {
  ActionResult,
  AlarmItem,
  ContactRecord,
  DeviceLockMode,
  ExecutionLogEntry,
  InboxChannel,
  InboxItem,
  InstalledAppRecord,
  MediaActionType,
  MediaPlayerState,
  PermissionMap,
  ReminderItem,
} from '../engine/types';
import type { VoiceProfileSettings } from '../engine/voiceProfile';
import type {
  AutoUpdateConfig,
  InstalledAppVersion,
  ReleaseManifest,
  UpdateInstallPhase,
} from '../engine/updateManager';
import type { CustomVoiceRule } from '../engine/customRules';
import type { SimSlotConfig } from '../engine/jarvisConversation';
import type {
  CalendarEventItem,
  CountdownTimer,
  DeviceHardwareState,
  NoteCategory,
  PersonalNote,
  SmartRoutine,
} from '../engine/assistantPowerSuite';
import type { GroundedSearchSource } from '../services/jarvisApi';
import { QUICK_COMMANDS } from '../engine/seedData';
import { PhoneEmulator, type PhoneScreenState } from './PhoneEmulator';
import { VoiceSetupPanel } from './VoiceSetupPanel';
import { AutoUpdatePanel } from './AutoUpdatePanel';
import { VoiceCommandReferenceCard } from './VoiceCommandReferenceCard';
import { CustomRulesModal } from './CustomRulesModal';
import { DeviceRoutinesPanel } from './DeviceRoutinesPanel';
import { NotesTimersPanel } from './NotesTimersPanel';

import type { AiBrainDepthMode, AiPersonaMode } from '../engine/aiBrain';

export type AssistantBrainMode = 'gemini' | 'local';
export type SpeechLocale = 'en-IN' | 'hi-IN' | 'en-US';

interface SimulatorWorkspaceProps {
  brainMode: AssistantBrainMode;
  onBrainModeChange: (mode: AssistantBrainMode) => void;
  aiDepthMode: AiBrainDepthMode;
  onAiDepthModeChange: (depth: AiBrainDepthMode) => void;
  aiPersona: AiPersonaMode;
  onAiPersonaChange: (persona: AiPersonaMode) => void;
  expressiveVoiceEnabled: boolean;
  onToggleExpressiveVoice: () => void;
  isStudioMicRecording: boolean;
  onToggleStudioMic: () => void;
  onOpenLiveCall: () => void;
  speechLocale: SpeechLocale;
  onSpeechLocaleChange: (locale: SpeechLocale) => void;
  isThinking: boolean;
  apiError: string | null;
  onDismissApiError: () => void;
  lockMode: DeviceLockMode;
  onLockModeChange: (mode: DeviceLockMode) => void;
  allowLockedCalls: boolean;
  onToggleLockedCalls: () => void;
  allowLockedSms: boolean;
  onToggleLockedSms: () => void;
  allowLockedNotifications: boolean;
  onToggleLockedNotifications: () => void;
  permissions: PermissionMap;
  onTogglePermission: (key: keyof PermissionMap) => void;
  ttsEnabled: boolean;
  onToggleTts: () => void;
  commandInput: string;
  onCommandInputChange: (val: string) => void;
  onSubmitCommand: (utterance: string) => void;
  isListeningMic: boolean;
  micSupported: boolean;
  onToggleMic: () => void;
  screenState: PhoneScreenState;
  latestNotificationToast: InboxItem | null;
  activeOverlay: {
    statusLabel: string;
    transcript: string;
    spokenResponse: string;
    result: ActionResult | null;
    isListening: boolean;
    isThinking?: boolean;
    quickReplies?: string[];
    youtubeUrl?: string | null;
    searchSources?: GroundedSearchSource[];
  } | null;
  wakeWordEnabled: boolean;
  onToggleWakeWord: () => void;
  simConfig: SimSlotConfig;
  onUpdateSimConfig: (patch: Partial<SimSlotConfig>) => void;
  onQuickReplySelect: (reply: string) => void;
  onTriggerAssist: () => void;
  onDismissOverlay: () => void;
  onConfirmAction: () => void;
  onCancelAction: () => void;
  onUnlockDevice: () => void;
  onEndCall: () => void;
  onSendWhatsAppManual: () => void;
  onReturnIdle: () => void;
  onOpenAppDirect: (app: InstalledAppRecord) => void;
  logs: ExecutionLogEntry[];
  onClearLogs: () => void;
  contacts: ContactRecord[];
  onAddContact: (name: string, phone: string, hasWhatsApp: boolean) => void;
  installedApps: InstalledAppRecord[];
  inbox: InboxItem[];
  onInjectInboxItem: (item: {
    channel: Exclude<InboxChannel, 'missed_call'>;
    senderName: string;
    subject: string;
    body: string;
  }) => void;
  onMarkInboxRead: (id: string) => void;
  alarms: AlarmItem[];
  onToggleAlarm: (id: string) => void;
  reminders: ReminderItem[];
  onToggleReminder: (id: string) => void;
  mediaState: MediaPlayerState;
  onMediaControl: (action: MediaActionType) => void;
  voiceProfile: VoiceProfileSettings;
  onUpdateVoiceProfile: (patch: Partial<VoiceProfileSettings>) => void;
  availableVoices: SpeechSynthesisVoice[];
  onTestVoice: (overridePresetId?: string) => void;
  isSynthesizingVoice?: boolean;
  updateConfig: AutoUpdateConfig;
  onUpdateConfig: (patch: Partial<AutoUpdateConfig>) => void;
  installedVersion: InstalledAppVersion;
  latestRelease: ReleaseManifest | null;
  updatePhase: UpdateInstallPhase;
  ciStageIndex: number;
  updateDownloadProgress: number;
  onSimulateGitPush: (commitMessage: string) => void;
  onCheckForUpdate: () => void;
  onStartInstallUpdate: () => void;
  onGrantUnknownSourcesAndInstall: () => void;
  onDismissUpdatePrompt: () => void;
  onOpenKotlinUpdaterCode: () => void;
  customRules: CustomVoiceRule[];
  onSaveCustomRule: (rule: CustomVoiceRule) => void;
  onToggleCustomRule: (id: string) => void;
  onDeleteCustomRule: (id: string) => void;
  onRestoreStarterRules: () => void;
  onImportCustomRules: (imported: CustomVoiceRule[]) => void;
  hardware: DeviceHardwareState;
  onUpdateHardware: (patch: Partial<DeviceHardwareState>) => void;
  onSimulateDrivingIncoming: () => void;
  routines: SmartRoutine[];
  onRunRoutine: (routine: SmartRoutine) => void;
  onToggleRoutine: (id: string) => void;
  onAddRoutine: (routine: SmartRoutine) => void;
  onDeleteRoutine: (id: string) => void;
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
  onFlipVideoCamera: () => void;
  onStopVideoRecord: () => void;
}

type InspectorTab =
  | 'trace'
  | 'device'
  | 'notes'
  | 'voice'
  | 'updates'
  | 'inbox'
  | 'utilities'
  | 'contacts'
  | 'apps';
type InboxFilter = 'all' | 'unread' | 'gmail' | 'whatsapp' | 'sms';

export function SimulatorWorkspace({
  brainMode,
  onBrainModeChange,
  aiDepthMode,
  onAiDepthModeChange,
  aiPersona,
  onAiPersonaChange,
  expressiveVoiceEnabled,
  onToggleExpressiveVoice,
  isStudioMicRecording,
  onToggleStudioMic,
  onOpenLiveCall,
  speechLocale,
  onSpeechLocaleChange,
  isThinking,
  apiError,
  onDismissApiError,
  lockMode,
  onLockModeChange,
  allowLockedCalls,
  onToggleLockedCalls,
  allowLockedSms,
  onToggleLockedSms,
  allowLockedNotifications,
  onToggleLockedNotifications,
  permissions,
  onTogglePermission,
  ttsEnabled,
  onToggleTts,
  commandInput,
  onCommandInputChange,
  onSubmitCommand,
  isListeningMic,
  micSupported,
  onToggleMic,
  screenState,
  latestNotificationToast,
  activeOverlay,
  wakeWordEnabled,
  onToggleWakeWord,
  simConfig,
  onUpdateSimConfig,
  onQuickReplySelect,
  onTriggerAssist,
  onDismissOverlay,
  onConfirmAction,
  onCancelAction,
  onUnlockDevice,
  onEndCall,
  onSendWhatsAppManual,
  onReturnIdle,
  onOpenAppDirect,
  logs,
  onClearLogs,
  contacts,
  onAddContact,
  installedApps,
  inbox,
  onInjectInboxItem,
  onMarkInboxRead,
  alarms,
  onToggleAlarm,
  reminders,
  onToggleReminder,
  mediaState,
  onMediaControl,
  voiceProfile,
  onUpdateVoiceProfile,
  availableVoices,
  onTestVoice,
  isSynthesizingVoice = false,
  updateConfig,
  onUpdateConfig,
  installedVersion,
  latestRelease,
  updatePhase,
  ciStageIndex,
  updateDownloadProgress,
  onSimulateGitPush,
  onCheckForUpdate,
  onStartInstallUpdate,
  onGrantUnknownSourcesAndInstall,
  onDismissUpdatePrompt,
  onOpenKotlinUpdaterCode,
  customRules,
  onSaveCustomRule,
  onToggleCustomRule,
  onDeleteCustomRule,
  onRestoreStarterRules,
  onImportCustomRules,
  hardware,
  onUpdateHardware,
  onSimulateDrivingIncoming,
  routines,
  onRunRoutine,
  onToggleRoutine,
  onAddRoutine,
  onDeleteRoutine,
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
  onFlipVideoCamera,
  onStopVideoRecord,
}: SimulatorWorkspaceProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('trace');
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const [isCustomRulesOpen, setIsCustomRulesOpen] = useState(false);

  // New simulated notification state
  const [simChannel, setSimChannel] = useState<Exclude<InboxChannel, 'missed_call'>>('gmail');
  const [simSender, setSimSender] = useState('');
  const [simSubject, setSimSubject] = useState('');
  const [simBody, setSimBody] = useState('');
  const [simError, setSimError] = useState('');

  // New contact form state
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactWa, setNewContactWa] = useState(true);
  const [contactError, setContactError] = useState('');

  const unreadCount = inbox.filter((m) => m.unread).length;
  const latestLog = logs[0] ?? null;
  const activeTrack = mediaState.tracks[mediaState.trackIndex];

  const filteredInbox = inbox.filter((item) => {
    if (inboxFilter === 'unread') return item.unread;
    if (inboxFilter === 'all') return true;
    return item.channel === inboxFilter;
  });

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim() || isThinking) return;
    onSubmitCommand(commandInput.trim());
  };

  const handleInjectSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!simSender.trim() || !simBody.trim()) {
      setSimError('Enter a sender name and message body.');
      return;
    }
    setSimError('');
    onInjectInboxItem({
      channel: simChannel,
      senderName: simSender.trim(),
      subject: simChannel === 'gmail' ? simSubject.trim() || 'New Email Update' : '',
      body: simBody.trim(),
    });
    setSimSender('');
    setSimSubject('');
    setSimBody('');
  };

  const handleAddContactSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newContactName.trim();
    const cleanPhone = newContactPhone.trim();
    if (!cleanName || cleanPhone.replace(/\D/g, '').length < 7) {
      setContactError('Enter a contact name and valid phone number (at least 7 digits).');
      return;
    }
    setContactError('');
    onAddContact(cleanName, cleanPhone, newContactWa);
    setNewContactName('');
    setNewContactPhone('');
  };

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_364px]">
      {/* Left Column: Jarvis Voice Console, Lock Policy & Live Device Inspector */}
      <div className="space-y-6">
        {/* Jarvis Voice Command Console */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="space-y-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">
                {voiceProfile.assistantName} Voice Console
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Speak or type in Hinglish or English to read mails, reply to messages, set alarms, or control your phone.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Assistant engine mode"
                className="inline-flex rounded-lg bg-slate-100 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => onBrainModeChange('gemini')}
                  aria-pressed={brainMode === 'gemini'}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    brainMode === 'gemini'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Gemini AI
                </button>
                <button
                  type="button"
                  onClick={() => onBrainModeChange('local')}
                  aria-pressed={brainMode === 'local'}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    brainMode === 'local'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Local Rules
                </button>
              </div>

              <label htmlFor="speech-locale-select" className="sr-only">
                Speech recognition language
              </label>
              <select
                id="speech-locale-select"
                value={speechLocale}
                onChange={(e) => onSpeechLocaleChange(e.target.value as SpeechLocale)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-emerald-700 focus:outline-none"
              >
                <option value="en-IN">Hinglish (en-IN)</option>
                <option value="hi-IN">Hindi (hi-IN)</option>
                <option value="en-US">English (en-US)</option>
              </select>

              {brainMode === 'gemini' && (
                <>
                  <select
                    aria-label="AI thinking depth"
                    value={aiDepthMode}
                    onChange={(e) => onAiDepthModeChange(e.target.value as AiBrainDepthMode)}
                    className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-medium text-emerald-900 focus:border-emerald-700 focus:outline-none"
                  >
                    <option value="auto">Brain: Auto Smart</option>
                    <option value="fast">Brain: Fast (Low)</option>
                    <option value="deep">Brain: Deep (High)</option>
                    <option value="max">Brain: Ultra Max (XHigh)</option>
                  </select>

                  <select
                    aria-label="AI personality mode"
                    value={aiPersona}
                    onChange={(e) => onAiPersonaChange(e.target.value as AiPersonaMode)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-emerald-700 focus:outline-none"
                  >
                    <option value="companion">Style: Human Friend</option>
                    <option value="executive">Style: Executive Pro</option>
                    <option value="tutor">Style: Study & Interview</option>
                    <option value="coder">Style: Tech Partner</option>
                    <option value="wellness">Style: Calm Wellness</option>
                  </select>

                  <button
                    type="button"
                    onClick={onToggleExpressiveVoice}
                    aria-pressed={expressiveVoiceEnabled}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      expressiveVoiceEnabled
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Sparkles
                      className={`h-3.5 w-3.5 ${
                        expressiveVoiceEnabled ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    />
                    <span>Expressive HD: {expressiveVoiceEnabled ? 'Max' : 'Fast'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onToggleWakeWord}
                aria-pressed={wakeWordEnabled}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  wakeWordEnabled
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Radio
                  className={`h-3.5 w-3.5 ${
                    wakeWordEnabled ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                />
                <span>
                  Hey {voiceProfile.assistantName}: {wakeWordEnabled ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleTts}
                aria-pressed={ttsEnabled}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {ttsEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>{ttsEnabled ? 'Voice On' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectorTab('voice')}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inspectorTab === 'voice'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-700" />
                <span>Voice Setup</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCustomRulesOpen(true)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Wand2 className="h-3.5 w-3.5 text-emerald-700" />
                <span>
                  Custom Rules
                  {customRules.filter((r) => r.enabled).length > 0
                    ? ` (${customRules.filter((r) => r.enabled).length})`
                    : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById('voice-command-reference')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <BookOpen className="h-3.5 w-3.5 text-emerald-700" />
                <span>Command Guide</span>
              </button>
            </div>
          </div>

          {/* Active Persona & Voice-Lock Quick Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Greeting:{' '}
                <strong className="font-medium text-slate-900">
                  {voiceProfile.greetingMode === 'off'
                    ? 'Off'
                    : `“${voiceProfile.greetingPrefix || 'Yes Boss'}”`}
                </strong>
              </span>
              <span>
                Voice:{' '}
                <strong className="font-medium text-slate-900">
                  {voiceProfile.assistantGender === 'male' ? 'Male (Jarvis)' : 'Female (Friday)'}
                </strong>
              </span>
              <span>
                Voice Lock:{' '}
                <strong
                  className={`font-medium ${
                    voiceProfile.ownerVoiceLockEnabled && voiceProfile.ownerVoiceprint
                      ? 'text-emerald-800'
                      : 'text-slate-700'
                  }`}
                >
                  {voiceProfile.ownerVoiceLockEnabled && voiceProfile.ownerVoiceprint
                    ? 'Owner Only'
                    : 'Open'}
                </strong>
              </span>
            </div>

            {voiceProfile.ownerVoiceLockEnabled && voiceProfile.ownerVoiceprint && (
              <div
                role="group"
                aria-label="Quick speaker simulator"
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={voiceProfile.simulatedSpeaker === 'owner'}
                  onClick={() => onUpdateVoiceProfile({ simulatedSpeaker: 'owner' })}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    voiceProfile.simulatedSpeaker === 'owner'
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Owner
                </button>
                <button
                  type="button"
                  aria-pressed={voiceProfile.simulatedSpeaker === 'guest'}
                  onClick={() => onUpdateVoiceProfile({ simulatedSpeaker: 'guest' })}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    voiceProfile.simulatedSpeaker === 'guest'
                      ? 'bg-red-600 text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Other Voice
                </button>
              </div>
            )}
          </div>

          {apiError && (
            <div
              role="alert"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <span>{apiError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onBrainModeChange('local');
                    onDismissApiError();
                  }}
                  className="font-semibold underline hover:text-red-950"
                >
                  Switch to Local Rules
                </button>
                <button
                  type="button"
                  onClick={onDismissApiError}
                  className="text-red-600 hover:text-red-900"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <label htmlFor="voice-command-input" className="sr-only">
              Voice command utterance
            </label>
            <input
              id="voice-command-input"
              type="text"
              value={commandInput}
              onChange={(e) => onCommandInputChange(e.target.value)}
              placeholder='Try "Mere unread mails padho" or "Priya ko reply karo ok 8 baje milte hain"'
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
            />
            <div className="flex flex-wrap items-center gap-2">
              {micSupported && (
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-label={isListeningMic ? 'Stop microphone listening' : 'Speak voice command'}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isListeningMic
                      ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isListeningMic ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  <span>{isListeningMic ? 'Stop' : 'Speak'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleStudioMic}
                disabled={isThinking}
                title="Direct Gemini Neural Audio Listening — hears whispers, noise, Indian Hinglish & emotion directly!"
                className={`flex h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isStudioMicRecording
                    ? 'border-rose-600 bg-rose-600 text-white animate-pulse'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                }`}
              >
                <AudioLines className="h-4 w-4" />
                <span>{isStudioMicRecording ? 'Stop & Send Audio' : 'HD AI Mic'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenLiveCall}
                className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <PhoneCall className="h-3.5 w-3.5 text-emerald-400" />
                <span>Live Call</span>
              </button>
              <button
                type="submit"
                disabled={isThinking}
                className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-medium text-white transition-colors hover:bg-emerald-900 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isThinking ? 'Thinking...' : 'Run'}</span>
              </button>
            </div>
          </form>

          {/* Hinglish & English Quick Scenario Presets */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Quick tests:</span>
            {QUICK_COMMANDS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isThinking}
                onClick={() => {
                  onCommandInputChange(preset.utterance);
                  onSubmitCommand(preset.utterance);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>

        {/* Device Lock State & Privacy Policy Controls */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Device Keyguard &amp; Lock-Screen Privacy Policy
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Toggle lock state and privacy rules to see how Jarvis protects private mails, calls, and replies.
              </p>
            </div>

            <div
              role="group"
              aria-label="Device lock mode"
              className="inline-flex rounded-lg bg-slate-100 p-1"
            >
              {(
                [
                  { id: 'unlocked', label: 'Unlocked' },
                  { id: 'locked_secure', label: 'Locked (PIN)' },
                  { id: 'direct_boot', label: 'Direct Boot' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onLockModeChange(option.id)}
                  aria-pressed={lockMode === option.id}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    lockMode === option.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={allowLockedNotifications}
                onChange={onToggleLockedNotifications}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
              />
              <span>
                <span className="block font-medium text-slate-900">
                  Read Notifications &amp; Reply While Locked
                </span>
                <span className="text-slate-500">Off by default to protect private mail/WhatsApp</span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={allowLockedCalls}
                onChange={onToggleLockedCalls}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
              />
              <span>
                <span className="block font-medium text-slate-900">Allow Calls While Locked</span>
                <span className="text-slate-500">Requires spoken Yes / Haan confirmation</span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={allowLockedSms}
                onChange={onToggleLockedSms}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
              />
              <span>
                <span className="block font-medium text-slate-900">Allow SMS While Locked</span>
                <span className="text-slate-500">Off by default for bystander safety</span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={permissions.WHATSAPP_ACCESSIBILITY}
                onChange={() => onTogglePermission('WHATSAPP_ACCESSIBILITY')}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
              />
              <span>
                <span className="block font-medium text-slate-900">WhatsApp Accessibility Send</span>
                <span className="text-slate-500">Optional fallback for new chats (replies use RemoteInput)</span>
              </span>
            </label>
          </div>
        </section>

        {/* Tabbed Device Inspector */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
            <div
              role="tablist"
              aria-label="Simulator inspector tabs"
              className="flex flex-wrap items-center gap-1"
            >
              {(
                [
                  { id: 'trace', label: `Trace (${logs.length})` },
                  { id: 'device', label: 'Device & Routines' },
                  { id: 'notes', label: `Notes & Timers (${timers.length})` },
                  { id: 'voice', label: 'Voice Setup' },
                  { id: 'updates', label: `Auto-Update (v${installedVersion.versionName})` },
                  { id: 'inbox', label: `Inbox (${unreadCount} unread)` },
                  { id: 'utilities', label: `Alarms & Media` },
                  { id: 'contacts', label: `Contacts (${contacts.length})` },
                  { id: 'apps', label: `Apps (${installedApps.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={inspectorTab === tab.id}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    inspectorTab === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {inspectorTab === 'trace' && logs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="p-5">
            {/* TAB 1: CONVERSATION & EXECUTION TRACE */}
            {inspectorTab === 'trace' && (
              <div>
                {!latestLog ? (
                  <div className="py-8 text-center">
                    <p className="text-sm font-medium text-slate-800">
                      Ready for your first Jarvis command
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Try &ldquo;Jarvis, morning briefing sunao&rdquo; or &ldquo;Mere unread mails padh ke batao&rdquo;.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          You: &ldquo;{latestLog.utterance}&rdquo;
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {latestLog.timestamp} · {latestLog.source === 'gemini' ? 'Gemini AI' : 'Local Rules'} ·{' '}
                          {latestLog.resultKind}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-slate-800">
                        <span className="font-semibold text-emerald-800">
                          {voiceProfile.assistantName}:
                        </span>{' '}
                        {latestLog.replyText}
                      </p>
                    </div>

                    <ol className="divide-y divide-slate-100 border-t border-b border-slate-100">
                      {latestLog.steps.map((step, idx) => (
                        <li
                          key={`${step.stage}-${idx}`}
                          className="flex items-start justify-between gap-4 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-medium text-slate-900">
                              {idx + 1}. {step.stage}
                            </span>
                            <p className="mt-0.5 text-slate-600">{step.detail}</p>
                          </div>
                          <span
                            className={`shrink-0 font-mono text-[11px] font-semibold uppercase ${
                              step.outcome === 'pass'
                                ? 'text-emerald-700'
                                : step.outcome === 'warn'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {step.outcome === 'pass'
                              ? 'Pass'
                              : step.outcome === 'warn'
                                ? 'Check'
                                : 'Blocked'}
                          </span>
                        </li>
                      ))}
                    </ol>

                    {logs.length > 1 && (
                      <div className="overflow-x-auto">
                        <p className="text-xs font-semibold text-slate-700">Conversation History</p>
                        <table className="mt-2 w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-2 pr-3 font-medium">Time</th>
                              <th className="py-2 pr-3 font-medium">Command</th>
                              <th className="py-2 pr-3 font-medium">State</th>
                              <th className="py-2 font-medium">Result</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {logs.slice(1, 7).map((entry) => (
                              <tr key={entry.id} className="hover:bg-slate-50">
                                <td className="py-2 pr-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                  {entry.timestamp}
                                </td>
                                <td className="py-2 pr-3 font-medium text-slate-800">
                                  {entry.utterance}
                                </td>
                                <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">
                                  {entry.lockMode === 'unlocked'
                                    ? 'Unlocked'
                                    : entry.lockMode === 'direct_boot'
                                      ? 'Direct Boot'
                                      : 'Locked'}
                                </td>
                                <td className="py-2 font-mono text-slate-700 whitespace-nowrap">
                                  {entry.resultKind}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 1A: DEVICE HARDWARE & SMART ROUTINES */}
            {inspectorTab === 'device' && (
              <DeviceRoutinesPanel
                assistantName={voiceProfile.assistantName}
                hardware={hardware}
                onUpdateHardware={onUpdateHardware}
                onSimulateDrivingIncoming={onSimulateDrivingIncoming}
                routines={routines}
                onRunRoutine={onRunRoutine}
                onToggleRoutine={onToggleRoutine}
                onAddRoutine={onAddRoutine}
                onDeleteRoutine={onDeleteRoutine}
              />
            )}

            {/* TAB 1A2: NOTES, SHOPPING LIST, TIMERS & CALENDAR */}
            {inspectorTab === 'notes' && (
              <NotesTimersPanel
                notes={notes}
                timers={timers}
                calendarEvents={calendarEvents}
                onAddNote={onAddNote}
                onToggleNote={onToggleNote}
                onDeleteNote={onDeleteNote}
                onReadShoppingListVoice={onReadShoppingListVoice}
                onStartTimer={onStartTimer}
                onToggleTimer={onToggleTimer}
                onResetTimer={onResetTimer}
                onDeleteTimer={onDeleteTimer}
                onAddCalendarEvent={onAddCalendarEvent}
                onDeleteCalendarEvent={onDeleteCalendarEvent}
              />
            )}

            {/* TAB 1B: VOICE, GREETING, SOUND, DUAL-SIM & OWNER VOICE LOCK SETUP */}
            {inspectorTab === 'voice' && (
              <div className="space-y-5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-xs font-semibold text-slate-900">
                    Dual-SIM Voice Labels (for &ldquo;Call Ram&rdquo; SIM Selection)
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    When you say &ldquo;Call Ram&rdquo;, {voiceProfile.assistantName} asks which SIM
                    to use and dials directly from that slot.
                  </p>
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="block text-xs">
                      <span className="font-medium text-slate-700">SIM 1 Name</span>
                      <input
                        type="text"
                        value={simConfig.sim1Name}
                        onChange={(e) => onUpdateSimConfig({ sim1Name: e.target.value })}
                        placeholder="Personal"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="font-medium text-slate-700">SIM 2 Name</span>
                      <input
                        type="text"
                        value={simConfig.sim2Name}
                        onChange={(e) => onUpdateSimConfig({ sim2Name: e.target.value })}
                        placeholder="Office"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                <VoiceSetupPanel
                  profile={voiceProfile}
                  onUpdateProfile={onUpdateVoiceProfile}
                  availableVoices={availableVoices}
                  ttsEnabled={ttsEnabled}
                  onToggleTts={onToggleTts}
                  onTestVoice={onTestVoice}
                  isSynthesizingVoice={isSynthesizingVoice}
                />
              </div>
            )}

            {/* TAB 1C: GITHUB AUTO-BUILD & IN-APP AUTO-UPDATE */}
            {inspectorTab === 'updates' && (
              <AutoUpdatePanel
                config={updateConfig}
                onUpdateConfig={onUpdateConfig}
                installedVersion={installedVersion}
                latestRelease={latestRelease}
                updatePhase={updatePhase}
                ciStageIndex={ciStageIndex}
                downloadProgress={updateDownloadProgress}
                onSimulateGitPush={onSimulateGitPush}
                onCheckForUpdate={onCheckForUpdate}
                onStartInstallUpdate={onStartInstallUpdate}
                onOpenKotlinUpdaterCode={onOpenKotlinUpdaterCode}
              />
            )}

            {/* TAB 2: SIMULATED NOTIFICATION INBOX */}
            {inspectorTab === 'inbox' && (
              <div className="space-y-5">
                {/* Inject Incoming Notification Form */}
                <form
                  onSubmit={handleInjectSubmit}
                  className="space-y-2.5 border-b border-slate-100 pb-4"
                >
                  <p className="text-xs font-semibold text-slate-800">
                    Simulate Incoming Mail or Message Notification
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr_1fr]">
                    <select
                      aria-label="Notification channel"
                      value={simChannel}
                      onChange={(e) =>
                        setSimChannel(e.target.value as Exclude<InboxChannel, 'missed_call'>)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                    >
                      <option value="gmail">Gmail</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="sms">SMS</option>
                    </select>
                    <input
                      type="text"
                      value={simSender}
                      onChange={(e) => setSimSender(e.target.value)}
                      placeholder="Sender name (e.g. Rohan)"
                      aria-label="Simulated sender name"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                    {simChannel === 'gmail' ? (
                      <input
                        type="text"
                        value={simSubject}
                        onChange={(e) => setSimSubject(e.target.value)}
                        placeholder="Email subject"
                        aria-label="Simulated email subject"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    ) : (
                      <input
                        type="text"
                        value={simBody}
                        onChange={(e) => setSimBody(e.target.value)}
                        placeholder="Message text..."
                        aria-label="Simulated message body"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    )}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    {simChannel === 'gmail' && (
                      <input
                        type="text"
                        value={simBody}
                        onChange={(e) => setSimBody(e.target.value)}
                        placeholder="Email body preview..."
                        aria-label="Simulated email body"
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    )}
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <BellPlus className="h-3.5 w-3.5" />
                      <span>Push Notification</span>
                    </button>
                  </div>
                  {simError && <p className="text-xs text-red-700">{simError}</p>}
                </form>

                {/* Filter Bar */}
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
                  {(['all', 'unread', 'gmail', 'whatsapp', 'sms'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setInboxFilter(f)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                        inboxFilter === f
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                <ul className="divide-y divide-slate-100">
                  {filteredInbox.map((item) => (
                    <li key={item.id} className="py-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">
                            {item.senderName}
                            <span className="font-normal text-slate-500">
                              {' '}
                              · {item.channel.toUpperCase()} · {item.timestamp}
                              {item.unread ? ' · Unread' : ' · Read'}
                            </span>
                          </p>
                          {item.subject && (
                            <p className="mt-0.5 font-medium text-slate-800">{item.subject}</p>
                          )}
                          <p className="mt-0.5 text-slate-600">{item.body}</p>
                          {item.replies.map((rep) => (
                            <p key={rep.id} className="mt-1 font-medium text-emerald-800">
                              Replied ({rep.via} · {rep.timestamp}): {rep.text}
                            </p>
                          ))}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {item.unread && (
                            <button
                              type="button"
                              onClick={() => onMarkInboxRead(item.id)}
                              className="text-xs text-slate-500 hover:text-slate-900"
                            >
                              Mark Read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const prompt =
                                item.channel === 'gmail'
                                  ? `${item.senderName} ka mail padho`
                                  : `${item.senderName} ka ${item.channel} message padho`;
                              onCommandInputChange(prompt);
                              onSubmitCommand(prompt);
                            }}
                            className="font-medium text-emerald-800 hover:underline whitespace-nowrap"
                          >
                            Read Aloud
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                  {filteredInbox.length === 0 && (
                    <li className="py-6 text-center text-xs text-slate-500">
                      No notifications match this filter.
                    </li>
                  )}
                </ul>
              </div>
            )}

            {/* TAB 3: ALARMS, REMINDERS & MEDIA */}
            {inspectorTab === 'utilities' && (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Alarms</h3>
                  <ul className="mt-2 divide-y divide-slate-100">
                    {alarms.map((alarm) => (
                      <li
                        key={alarm.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {alarm.time24}
                          </p>
                          <p className="text-slate-500">{alarm.label}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleAlarm(alarm.id)}
                          aria-pressed={alarm.enabled}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                            alarm.enabled
                              ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 text-slate-500'
                          }`}
                        >
                          {alarm.enabled ? 'On' : 'Off'}
                        </button>
                      </li>
                    ))}
                  </ul>

                  <h3 className="mt-5 text-xs font-semibold text-slate-900">Media Playback</h3>
                  {activeTrack && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{activeTrack.title}</p>
                        <p className="truncate text-slate-500">
                          {activeTrack.artist} · {mediaState.isPlaying ? 'Playing' : 'Paused'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onMediaControl('previous')}
                          aria-label="Previous track"
                          className="rounded border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <SkipBack className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMediaControl('toggle')}
                          aria-label={mediaState.isPlaying ? 'Pause' : 'Play'}
                          className="rounded bg-slate-900 p-1.5 text-white hover:bg-slate-800"
                        >
                          {mediaState.isPlaying ? (
                            <Pause className="h-3.5 w-3.5" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onMediaControl('next')}
                          aria-label="Next track"
                          className="rounded border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Reminders</h3>
                  <ul className="mt-2 divide-y divide-slate-100">
                    {reminders.map((rem) => (
                      <li key={rem.id} className="py-2.5 text-xs">
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={rem.completed}
                            onChange={() => onToggleReminder(rem.id)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
                          />
                          <span>
                            <span
                              className={`block font-medium ${
                                rem.completed
                                  ? 'text-slate-400 line-through'
                                  : 'text-slate-900'
                              }`}
                            >
                              {rem.title}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {rem.timeLabel}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* TAB 4: CONTACTS */}
            {inspectorTab === 'contacts' && (
              <div className="space-y-4">
                <form
                  onSubmit={handleAddContactSubmit}
                  className="grid grid-cols-1 gap-2.5 border-b border-slate-100 pb-4 sm:grid-cols-[1fr_1fr_auto_auto]"
                >
                  <div>
                    <label htmlFor="contact-name" className="sr-only">
                      Contact name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Contact name (e.g. Jordan)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-phone" className="sr-only">
                      Phone number
                    </label>
                    <input
                      id="contact-phone"
                      type="text"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="+91 98201 55000"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={newContactWa}
                      onChange={(e) => setNewContactWa(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-800"
                    />
                    <span>WhatsApp</span>
                  </label>
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                  {contactError && (
                    <p className="text-xs text-red-700 sm:col-span-4">{contactError}</p>
                  )}
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-medium">Display Name</th>
                        <th className="py-2 pr-3 font-medium">Phone</th>
                        <th className="py-2 pr-3 font-medium">WhatsApp</th>
                        <th className="py-2 font-medium text-right">Quick Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {contacts.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="py-2.5 pr-3 font-medium text-slate-900">
                            {c.displayName}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-slate-600 tabular-nums">
                            {c.phoneNumber}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600">
                            {c.hasWhatsApp ? 'Available' : 'SMS Only'}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                const cmd = `Call ${c.displayName}`;
                                onCommandInputChange(cmd);
                                onSubmitCommand(cmd);
                              }}
                              className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
                            >
                              Call {c.displayName}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 5: INSTALLED APPS */}
            {inspectorTab === 'apps' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">App Label</th>
                      <th className="py-2 pr-3 font-medium">Package Name</th>
                      <th className="py-2 pr-3 font-medium">Lock Behavior</th>
                      <th className="py-2 font-medium text-right">Test</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {installedApps.map((app) => (
                      <tr key={app.packageName} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 font-medium text-slate-900">{app.label}</td>
                        <td className="py-2.5 pr-3 font-mono text-slate-500">{app.packageName}</td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {app.showWhenLocked ? 'showWhenLocked=true' : 'Requires Unlock'}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              const cmd = `Open ${app.label}`;
                              onCommandInputChange(cmd);
                              onSubmitCommand(cmd);
                            }}
                            className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
                          >
                            Open {app.label}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Dedicated Hinglish & English Voice Command Reference Card */}
        <VoiceCommandReferenceCard
          assistantName={voiceProfile.assistantName}
          isThinking={isThinking}
          customRules={customRules}
          customRuleCount={customRules.filter((r) => r.enabled).length}
          onOpenCustomRules={() => setIsCustomRulesOpen(true)}
          onRunTrigger={(utterance) => {
            onCommandInputChange(utterance);
            onSubmitCommand(utterance);
          }}
          onFillTrigger={(utterance) => {
            onCommandInputChange(utterance);
            const input = document.getElementById('voice-command-input');
            if (input instanceof HTMLInputElement) {
              input.focus();
              input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }}
        />
      </div>

      {/* Right Column: Interactive Android Device Frame */}
      <div className="lg:sticky lg:top-6">
        <PhoneEmulator
          assistantName={voiceProfile.assistantName}
          lockMode={lockMode}
          screenState={screenState}
          mediaState={mediaState}
          hardware={hardware}
          activeTimer={timers.find((t) => t.status === 'running') ?? timers[0] ?? null}
          unreadCount={unreadCount}
          latestNotificationToast={latestNotificationToast}
          activeOverlay={activeOverlay}
          installedApps={installedApps}
          onTriggerAssist={onTriggerAssist}
          onDismissOverlay={onDismissOverlay}
          onConfirmAction={onConfirmAction}
          onCancelAction={onCancelAction}
          onQuickReplySelect={onQuickReplySelect}
          onUnlockDevice={onUnlockDevice}
          onEndCall={onEndCall}
          onSendWhatsAppManual={onSendWhatsAppManual}
          onReturnIdle={onReturnIdle}
          onOpenAppDirect={onOpenAppDirect}
          onMediaControl={onMediaControl}
          onReadToastNotification={(item) => {
            const cmd =
              item.channel === 'gmail'
                ? `${item.senderName} ka mail padho`
                : `${item.senderName} ka ${item.channel} message padho`;
            onCommandInputChange(cmd);
            onSubmitCommand(cmd);
          }}
          onQuickReplyPrompt={(item) => {
            onCommandInputChange(`${item.senderName} ko reply karo `);
          }}
          installedVersion={installedVersion}
          pendingUpdateRelease={latestRelease}
          updatePhase={updatePhase}
          updateDownloadProgress={updateDownloadProgress}
          allowUnknownSources={updateConfig.allowUnknownSources}
          onInstallUpdateNow={onStartInstallUpdate}
          onGrantUnknownSourcesAndInstall={onGrantUnknownSourcesAndInstall}
          onDismissUpdatePrompt={onDismissUpdatePrompt}
          onFlipVideoCamera={onFlipVideoCamera}
          onStopVideoRecord={onStopVideoRecord}
        />
      </div>

      <CustomRulesModal
        isOpen={isCustomRulesOpen}
        assistantName={voiceProfile.assistantName}
        rules={customRules}
        contacts={contacts}
        installedApps={installedApps}
        onClose={() => setIsCustomRulesOpen(false)}
        onSaveRule={onSaveCustomRule}
        onToggleRule={onToggleCustomRule}
        onDeleteRule={onDeleteCustomRule}
        onRestoreStarterRules={onRestoreStarterRules}
        onImportRules={onImportCustomRules}
        onTestTrigger={(triggerPhrase) => {
          onCommandInputChange(triggerPhrase);
          onSubmitCommand(triggerPhrase);
        }}
      />
    </div>
  );
}
