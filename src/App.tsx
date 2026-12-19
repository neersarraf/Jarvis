import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Briefcase,
  Cloud,
  Code2,
  Download,
  Lock,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { buildAndroidProjectFiles } from './data/androidProjectFiles';
import { dispatchVoiceCommand, resolveContact } from './engine/commandDispatcher';
import { parseVoiceCommand } from './engine/commandParser';
import {
  buildMoodMusicPlayback,
  buildNotificationSourceReply,
  buildPendingNotificationCountReply,
  buildYoutubeSearchUrl,
  DEFAULT_SIM_CONFIG,
  detectMusicMood,
  detectMusicSourcePreference,
  detectWakeWord,
  isCameraLaunchCommand,
  isMoodMusicPromptRequest,
  isNotificationSourceQuery,
  isPendingNotificationCheck,
  isVideoRecordCommand,
  isVideoStopCommand,
  parseDirectOnlineSongRequest,
  resolveSimSelection,
  wantsFrontCamera,
  type PendingJarvisPrompt,
  type SimSlotConfig,
} from './engine/jarvisConversation';
import {
  DEFAULT_PERMISSIONS,
  SEED_ALARMS,
  SEED_APPS,
  SEED_CONTACTS,
  SEED_INBOX,
  SEED_MEDIA,
  SEED_REMINDERS,
} from './engine/seedData';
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
  PermissionKey,
  PermissionMap,
  ReminderItem,
  VoiceCommand,
} from './engine/types';
import {
  applyGreetingPrefix,
  DEFAULT_VOICE_PROFILE,
  pickBestBrowserVoice,
  verifySpeakerAccess,
  type VoiceProfileSettings,
} from './engine/voiceProfile';
import {
  buildNextSimulatedRelease,
  DEFAULT_UPDATE_CONFIG,
  INITIAL_INSTALLED_VERSION,
  isUpdateAvailable,
  type AutoUpdateConfig,
  type InstalledAppVersion,
  type ReleaseManifest,
  type UpdateInstallPhase,
} from './engine/updateManager';
import {
  customRuleToVoiceCommand,
  matchCustomVoiceRule,
  SEED_CUSTOM_RULES,
  type CustomVoiceRule,
} from './engine/customRules';
import {
  buildVoiceTestSentence,
  resolveRealisticVoicePreset,
} from './engine/realisticVoice';
import {
  DEFAULT_HARDWARE_STATE,
  executeSmartRoutine,
  isLiveWebOrWeatherQuery,
  matchSmartRoutine,
  parseNavigationCommand,
  parseProductivityCommand,
  SEED_CALENDAR_EVENTS,
  SEED_NOTES,
  SEED_SMART_ROUTINES,
  tryExecuteHardwareCommand,
  type CalendarEventItem,
  type CountdownTimer,
  type DeviceHardwareState,
  type NoteCategory,
  type PersonalNote,
  type SmartRoutine,
} from './engine/assistantPowerSuite';
import {
  normalizeHinglishCommand,
  splitCompoundCommands,
  tryHandleNaturalVoiceTool,
} from './engine/naturalVoiceTools';
import {
  searchLiveWithJarvis,
  synthesizeRealisticSpeech,
  translateWithJarvis,
  understandAudioWithJarvisAi,
  understandWithJarvisAi,
  type GroundedSearchSource,
} from './services/jarvisApi';
import type { AiBrainDepthMode, AiBrainPlan, AiPersonaMode } from './engine/aiBrain';
import {
  computeReminderDueAtMs,
  formatExpenseSummary,
  inferExpenseCategory,
  inferMemoryCategory,
  matchOfflineVaultCommand,
  todayIsoDate,
  type ExpenseCategory,
  type ExpenseEntry,
  type HabitEntry,
  type MemoryCategory,
  type MemoryFact,
  type PendingMessageDraft,
  type ScheduledReminder,
} from './engine/personalVault';
import {
  deleteExpenseFromCloud,
  deleteHabitFromCloud,
  deleteMemoryFromCloud,
  deleteScheduledReminderFromCloud,
  pushLocalVaultToCloud,
  queueAndroidDeviceCommand,
  saveAgentRunToCloud,
  saveExpenseToCloud,
  saveHabitToCloud,
  saveMemoryToCloud,
  saveResearchReportToCloud,
  saveScheduledReminderToCloud,
  signInWithGoogle,
  signOutJarvis,
  subscribeAgentWorkspaceSync,
  subscribeAuthState,
  subscribeUserVault,
  upsertUserProfile,
  type SyncedAgentRun,
  type SyncedDeviceCommand,
  type SyncedResearchReport,
} from './services/cloudSyncService';
import {
  clearWorkspaceAccessToken,
  confirmAgentAction,
  connectGoogleWorkspacePopup,
  fetchDailyBriefing,
  fetchWorkspaceSummary,
  getWorkspaceAccessToken,
  runAutonomousAgentMission,
  type AgentMissionPayload,
  type DailyBriefingPayload,
  type DeepResearchJob,
  type PendingAgentConfirmation,
  type WorkspaceSummaryPayload,
} from './services/workspaceClient';
import { captureMicrophoneVoiceVector, playAssistantChime } from './services/soundEffects';
import { buildZipArchive } from './utils/zipBuilder';
import { KotlinSourceExplorer } from './components/KotlinSourceExplorer';
import { LockMatrixView } from './components/LockMatrixView';
import { PermissionsGuideView } from './components/PermissionsGuideView';
import { SuperAssistantSuite } from './components/SuperAssistantSuite';
import { LiveVoiceCallStudio, type LiveToolCallEvent } from './components/LiveVoiceCallStudio';
import { AgentMissionPanel } from './components/AgentMissionPanel';
import { DeepResearchPanel } from './components/DeepResearchPanel';
import { DailyBriefingPanel } from './components/DailyBriefingPanel';
import { WorkspaceAndroidPanel } from './components/WorkspaceAndroidPanel';
import type { PhoneScreenState } from './components/PhoneEmulator';
import {
  SimulatorWorkspace,
  type AssistantBrainMode,
  type SpeechLocale,
} from './components/SimulatorWorkspace';

type WorkspaceView =
  | 'live'
  | 'agent'
  | 'research'
  | 'briefing'
  | 'workspace'
  | 'simulator'
  | 'suite'
  | 'source'
  | 'matrix'
  | 'permissions';

const STORAGE_KEYS = {
  contacts: 'voiceassist_contacts_v2',
  inbox: 'voiceassist_inbox_v2',
  alarms: 'voiceassist_alarms_v2',
  reminders: 'voiceassist_reminders_v2',
  logs: 'voiceassist_logs_v2',
  permissions: 'voiceassist_permissions_v2',
  voiceProfile: 'voiceassist_voice_profile_v1',
  updateConfig: 'voiceassist_update_config_v1',
  installedVersion: 'voiceassist_installed_version_v1',
  latestRelease: 'voiceassist_latest_release_v1',
  customRules: 'voiceassist_custom_rules_v1',
  simConfig: 'voiceassist_sim_config_v1',
  hardware: 'voiceassist_hardware_v1',
  notes: 'voiceassist_notes_v1',
  calendarEvents: 'voiceassist_calendar_v1',
  routines: 'voiceassist_routines_v1',
  memories: 'voiceassist_memories_v1',
  expenses: 'voiceassist_expenses_v1',
  habits: 'voiceassist_habits_v1',
  scheduledReminders: 'voiceassist_scheduled_reminders_v1',
};

interface BrowserSpeechRecognitionResultListItem extends ArrayLike<{ transcript: string }> {
  isFinal?: boolean;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: { results: ArrayLike<BrowserSpeechRecognitionResultListItem> }) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('live');
  const [brainMode, setBrainMode] = useState<AssistantBrainMode>('gemini');
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceData, setWorkspaceData] = useState<WorkspaceSummaryPayload | null>(null);

  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [activeAgentMission, setActiveAgentMission] = useState<AgentMissionPayload | null>(null);
  const [pendingAgentConfirmation, setPendingAgentConfirmation] =
    useState<PendingAgentConfirmation | null>(null);

  const [pendingResearchTopic, setPendingResearchTopic] = useState<string>('');
  const [dailyBriefing, setDailyBriefing] = useState<DailyBriefingPayload | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const [syncedAgentRuns, setSyncedAgentRuns] = useState<SyncedAgentRun[]>([]);
  const [syncedResearchReports, setSyncedResearchReports] = useState<SyncedResearchReport[]>([]);
  const [syncedDeviceCommands, setSyncedDeviceCommands] = useState<SyncedDeviceCommand[]>([]);
  const [aiDepthMode, setAiDepthMode] = useState<AiBrainDepthMode>('auto');
  const [aiPersona, setAiPersona] = useState<AiPersonaMode>('companion');
  const [expressiveVoiceEnabled, setExpressiveVoiceEnabled] = useState(true);
  const [isStudioMicRecording, setIsStudioMicRecording] = useState(false);
  const studioRecorderRef = useRef<MediaRecorder | null>(null);
  const studioAudioChunksRef = useRef<Blob[]>([]);
  const [speechLocale, setSpeechLocale] = useState<SpeechLocale>('en-IN');
  const [lockMode, setLockMode] = useState<DeviceLockMode>('unlocked');
  const [allowLockedCalls, setAllowLockedCalls] = useState(true);
  const [allowLockedSms, setAllowLockedSms] = useState(false);
  const [allowLockedNotifications, setAllowLockedNotifications] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);

  const [permissions, setPermissions] = useState<PermissionMap>(() =>
    loadFromStorage(STORAGE_KEYS.permissions, DEFAULT_PERMISSIONS)
  );
  const [contacts, setContacts] = useState<ContactRecord[]>(() =>
    loadFromStorage(STORAGE_KEYS.contacts, SEED_CONTACTS)
  );
  const [inbox, setInbox] = useState<InboxItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.inbox, SEED_INBOX)
  );
  const [alarms, setAlarms] = useState<AlarmItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.alarms, SEED_ALARMS)
  );
  const [reminders, setReminders] = useState<ReminderItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.reminders, SEED_REMINDERS)
  );
  const [mediaState, setMediaState] = useState<MediaPlayerState>(SEED_MEDIA);
  const [logs, setLogs] = useState<ExecutionLogEntry[]>(() =>
    loadFromStorage(STORAGE_KEYS.logs, [])
  );
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfileSettings>(() => ({
    ...DEFAULT_VOICE_PROFILE,
    ...loadFromStorage<Partial<VoiceProfileSettings>>(STORAGE_KEYS.voiceProfile, {}),
  }));
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [updateConfig, setUpdateConfig] = useState<AutoUpdateConfig>(() => ({
    ...DEFAULT_UPDATE_CONFIG,
    ...loadFromStorage<Partial<AutoUpdateConfig>>(STORAGE_KEYS.updateConfig, {}),
  }));
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion>(() =>
    loadFromStorage(STORAGE_KEYS.installedVersion, INITIAL_INSTALLED_VERSION)
  );
  const [latestRelease, setLatestRelease] = useState<ReleaseManifest | null>(() =>
    loadFromStorage<ReleaseManifest | null>(STORAGE_KEYS.latestRelease, null)
  );
  const [customRules, setCustomRules] = useState<CustomVoiceRule[]>(() =>
    loadFromStorage<CustomVoiceRule[]>(STORAGE_KEYS.customRules, SEED_CUSTOM_RULES)
  );
  const [simConfig, setSimConfig] = useState<SimSlotConfig>(() => ({
    ...DEFAULT_SIM_CONFIG,
    ...loadFromStorage<Partial<SimSlotConfig>>(STORAGE_KEYS.simConfig, {}),
  }));
  const [hardware, setHardware] = useState<DeviceHardwareState>(() => ({
    ...DEFAULT_HARDWARE_STATE,
    ...loadFromStorage<Partial<DeviceHardwareState>>(STORAGE_KEYS.hardware, {}),
  }));
  const [notes, setNotes] = useState<PersonalNote[]>(() =>
    loadFromStorage<PersonalNote[]>(STORAGE_KEYS.notes, SEED_NOTES)
  );
  const [timers, setTimers] = useState<CountdownTimer[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>(() =>
    loadFromStorage<CalendarEventItem[]>(STORAGE_KEYS.calendarEvents, SEED_CALENDAR_EVENTS)
  );
  const [routines, setRoutines] = useState<SmartRoutine[]>(() =>
    loadFromStorage<SmartRoutine[]>(STORAGE_KEYS.routines, SEED_SMART_ROUTINES)
  );
  const [memories, setMemories] = useState<MemoryFact[]>(() =>
    loadFromStorage<MemoryFact[]>(STORAGE_KEYS.memories, [])
  );
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(() =>
    loadFromStorage<ExpenseEntry[]>(STORAGE_KEYS.expenses, [])
  );
  const [habits, setHabits] = useState<HabitEntry[]>(() =>
    loadFromStorage<HabitEntry[]>(STORAGE_KEYS.habits, [])
  );
  const [scheduledReminders, setScheduledReminders] = useState<ScheduledReminder[]>(() =>
    loadFromStorage<ScheduledReminder[]>(STORAGE_KEYS.scheduledReminders, [])
  );
  const [pendingDraft, setPendingDraft] = useState<PendingMessageDraft | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [suiteInitialTab, setSuiteInitialTab] = useState<
    'vision' | 'translator' | 'memory' | 'tracker' | 'reminders'
  >('vision');
  const [suiteVisionPrompt, setSuiteVisionPrompt] = useState('');
  const [suiteTranslateText, setSuiteTranslateText] = useState('');
  const [suiteTranslateLang, setSuiteTranslateLang] = useState('English');

  const [pendingPrompt, setPendingPrompt] = useState<PendingJarvisPrompt>(null);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [updatePhase, setUpdatePhase] = useState<UpdateInstallPhase>('idle');
  const [ciStageIndex, setCiStageIndex] = useState(0);
  const [updateDownloadProgress, setUpdateDownloadProgress] = useState(0);
  const updateTimersRef = useRef<number[]>([]);

  const androidProjectFiles = useMemo(
    () => buildAndroidProjectFiles(updateConfig),
    [updateConfig]
  );

  const [commandInput, setCommandInput] = useState('Hey Jarvis');
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSynthesizingVoice, setIsSynthesizingVoice] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [pendingConfirmCommand, setPendingConfirmCommand] = useState<VoiceCommand | null>(null);
  const [latestNotificationToast, setLatestNotificationToast] = useState<InboxItem | null>(null);
  const [recordedClips, setRecordedClips] = useState<
    Array<{
      id: string;
      filename: string;
      camera: 'Front' | 'Back';
      durationSec: number;
      savedAt: string;
    }>
  >([]);
  const [screenState, setScreenState] = useState<PhoneScreenState>({ view: 'idle' });
  const [activeOverlay, setActiveOverlay] = useState<{
    statusLabel: string;
    transcript: string;
    spokenResponse: string;
    result: ActionResult | null;
    isListening: boolean;
    isThinking?: boolean;
    quickReplies?: string[];
    youtubeUrl?: string | null;
    searchSources?: GroundedSearchSource[];
  } | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const wakeRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const isSpeakingRef = useRef<boolean>(false);
  const studioVadTimerRef = useRef<number | null>(null);
  const studioAudioCtxRef = useRef<AudioContext | null>(null);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ??
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
      : undefined;
  const micSupported = Boolean(SpeechRecognitionCtor);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.permissions, JSON.stringify(permissions));
      window.localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(contacts));
      window.localStorage.setItem(STORAGE_KEYS.inbox, JSON.stringify(inbox));
      window.localStorage.setItem(STORAGE_KEYS.alarms, JSON.stringify(alarms));
      window.localStorage.setItem(STORAGE_KEYS.reminders, JSON.stringify(reminders));
      window.localStorage.setItem(STORAGE_KEYS.logs, JSON.stringify(logs.slice(0, 30)));
      window.localStorage.setItem(STORAGE_KEYS.voiceProfile, JSON.stringify(voiceProfile));
      window.localStorage.setItem(STORAGE_KEYS.updateConfig, JSON.stringify(updateConfig));
      window.localStorage.setItem(STORAGE_KEYS.installedVersion, JSON.stringify(installedVersion));
      window.localStorage.setItem(STORAGE_KEYS.latestRelease, JSON.stringify(latestRelease));
      window.localStorage.setItem(STORAGE_KEYS.customRules, JSON.stringify(customRules));
      window.localStorage.setItem(STORAGE_KEYS.simConfig, JSON.stringify(simConfig));
      window.localStorage.setItem(STORAGE_KEYS.hardware, JSON.stringify(hardware));
      window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
      window.localStorage.setItem(STORAGE_KEYS.calendarEvents, JSON.stringify(calendarEvents));
      window.localStorage.setItem(STORAGE_KEYS.routines, JSON.stringify(routines));
      window.localStorage.setItem(STORAGE_KEYS.memories, JSON.stringify(memories));
      window.localStorage.setItem(STORAGE_KEYS.expenses, JSON.stringify(expenses));
      window.localStorage.setItem(STORAGE_KEYS.habits, JSON.stringify(habits));
      window.localStorage.setItem(
        STORAGE_KEYS.scheduledReminders,
        JSON.stringify(scheduledReminders)
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [
    permissions,
    contacts,
    inbox,
    alarms,
    reminders,
    logs,
    voiceProfile,
    updateConfig,
    installedVersion,
    latestRelease,
    customRules,
    simConfig,
    hardware,
    notes,
    calendarEvents,
    routines,
    memories,
    expenses,
    habits,
    scheduledReminders,
  ]);

  // Firebase Auth & Real-Time Firestore Vault Sync
  useEffect(() => {
    const unsubAuth = subscribeAuthState((user) => {
      setCloudUser(user);
      setCloudError(null);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!cloudUser) return;
    void upsertUserProfile(cloudUser.uid, {
      displayName: cloudUser.displayName ?? cloudUser.email ?? 'Jarvis User',
      assistantName: voiceProfile.assistantName,
      greetingPrefix: voiceProfile.greetingPrefix,
      assistantGender: voiceProfile.assistantGender,
      speechLocale,
    }).catch((err) => {
      setCloudError(err instanceof Error ? err.message : 'Profile sync failed.');
    });

    const unsubVault = subscribeUserVault(cloudUser.uid, {
      onMemories: (cloudItems) => {
        if (cloudItems.length > 0) setMemories(cloudItems);
      },
      onExpenses: (cloudItems) => {
        if (cloudItems.length > 0) setExpenses(cloudItems);
      },
      onHabits: (cloudItems) => {
        if (cloudItems.length > 0) setHabits(cloudItems);
      },
      onReminders: (cloudItems) => {
        if (cloudItems.length > 0) setScheduledReminders(cloudItems);
      },
      onSyncError: (msg) => setCloudError(msg),
    });

    const unsubAgentSync = subscribeAgentWorkspaceSync(cloudUser.uid, {
      onAgentRuns: setSyncedAgentRuns,
      onResearchReports: setSyncedResearchReports,
      onDeviceCommands: setSyncedDeviceCommands,
    });

    return () => {
      unsubVault();
      unsubAgentSync();
    };
  }, [cloudUser, speechLocale, voiceProfile.assistantGender, voiceProfile.assistantName, voiceProfile.greetingPrefix]);

  useEffect(() => {
    return () => {
      updateTimersRef.current.forEach((id) => window.clearTimeout(id));
      ttsAbortRef.current?.abort();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        setAvailableVoices(voices);
      }
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const updateVoiceProfile = useCallback((patch: Partial<VoiceProfileSettings>) => {
    setVoiceProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = speechLocale;
        utterance.rate = voiceProfile.speechRate;
        utterance.volume = voiceProfile.speechVolume;
        utterance.pitch = voiceProfile.assistantGender === 'male' ? 0.96 : 1.05;

        const chosen = pickBestBrowserVoice(
          availableVoices.length > 0 ? availableVoices : window.speechSynthesis.getVoices(),
          voiceProfile.assistantGender,
          speechLocale,
          voiceProfile.preferredVoiceUri
        );
        if (chosen) {
          utterance.voice = chosen;
        }
        utterance.onstart = () => {
          isSpeakingRef.current = true;
        };
        utterance.onend = () => {
          isSpeakingRef.current = false;
        };
        utterance.onerror = () => {
          isSpeakingRef.current = false;
        };
        isSpeakingRef.current = true;
        window.speechSynthesis.speak(utterance);
      } catch {
        isSpeakingRef.current = false;
        // Ignore TTS failures in headless Chromium
      }
    },
    [availableVoices, speechLocale, voiceProfile]
  );

  const speakFeedback = useCallback(
    (text: string, overridePresetId?: string, voiceStyleHint?: string) => {
      if (typeof window === 'undefined') return;
      ttsAbortRef.current?.abort();
      ttsAbortRef.current = null;
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      isSpeakingRef.current = false;
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore cancel error
        }
      }

      if (!ttsEnabled || !text.trim()) {
        setIsSynthesizingVoice(false);
        return;
      }

      if (voiceProfile.voiceEngineMode === 'neural_hd') {
        const controller = new AbortController();
        ttsAbortRef.current = controller;
        const preset = resolveRealisticVoicePreset(
          voiceProfile.assistantGender,
          overridePresetId ?? voiceProfile.neuralVoicePresetId
        );
        setIsSynthesizingVoice(true);

        void synthesizeRealisticSpeech({
          text,
          gender: voiceProfile.assistantGender,
          presetId: preset.id,
          locale: speechLocale,
          voiceStyleHint,
          expressiveMode: expressiveVoiceEnabled,
          signal: controller.signal,
        })
          .then((res) => {
            if (controller.signal.aborted) return;
            const audio = new Audio(res.audioUrl);
            audio.volume = Math.max(0, Math.min(1, voiceProfile.speechVolume));
            audio.playbackRate = Math.max(0.75, Math.min(1.35, voiceProfile.speechRate));
            activeAudioRef.current = audio;
            isSpeakingRef.current = true;
            audio.onended = () => {
              isSpeakingRef.current = false;
              if (activeAudioRef.current === audio) {
                activeAudioRef.current = null;
              }
            };
            audio.onerror = () => {
              isSpeakingRef.current = false;
            };
            void audio.play().catch(() => {
              isSpeakingRef.current = false;
              // Autoplay blocked in headless browser; skip silently
            });
          })
          .catch((err) => {
            isSpeakingRef.current = false;
            if (controller.signal.aborted) return;
            if (err instanceof DOMException && err.name === 'AbortError') return;
            speakWithBrowserFallback(text);
          })
          .finally(() => {
            if (ttsAbortRef.current === controller) {
              setIsSynthesizingVoice(false);
            }
          });
        return;
      }

      setIsSynthesizingVoice(false);
      speakWithBrowserFallback(text);
    },
    [expressiveVoiceEnabled, speechLocale, speakWithBrowserFallback, ttsEnabled, voiceProfile]
  );

  const handleTestVoice = useCallback(
    (overridePresetId?: string) => {
      if (voiceProfile.playWakeChime) {
        playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
      }
      const preset = resolveRealisticVoicePreset(
        voiceProfile.assistantGender,
        overridePresetId ?? voiceProfile.neuralVoicePresetId
      );
      const sampleLine = buildVoiceTestSentence(voiceProfile);
      speakFeedback(sampleLine, preset.id);
      const engineLabel =
        voiceProfile.voiceEngineMode === 'neural_hd'
          ? `${preset.label} (Realistic HD)`
          : `${voiceProfile.assistantGender === 'male' ? 'Male' : 'Female'} Offline Voice`;
      setActiveOverlay({
        statusLabel: `${voiceProfile.assistantName} · ${engineLabel}`,
        transcript: 'Realistic Voice & Greeting Preview',
        spokenResponse: sampleLine,
        result: null,
        isListening: false,
      });
    },
    [speakFeedback, voiceProfile]
  );

  // Live 1-second countdown timer ticker
  const hasRunningTimers = timers.some((t) => t.status === 'running');
  useEffect(() => {
    if (!hasRunningTimers) return;
    const intervalId = window.setInterval(() => {
      let finishedLabel: string | null = null;
      setTimers((prev) =>
        prev.map((t) => {
          if (t.status !== 'running') return t;
          const nextRemaining = Math.max(0, t.remainingSeconds - 1);
          if (nextRemaining === 0) {
            finishedLabel = t.label;
            return { ...t, remainingSeconds: 0, status: 'done' };
          }
          return { ...t, remainingSeconds: nextRemaining };
        })
      );
      if (finishedLabel) {
        playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
        speakFeedback(`${finishedLabel} complete ho gaya hai!`);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [hasRunningTimers, speakFeedback, voiceProfile.soundTheme, voiceProfile.speechVolume]);

  // Exact-Time Speaking Reminders live 1-second scheduler (speaks aloud when dueAtMs hits!)
  const hasPendingSpeakingReminders = scheduledReminders.some((r) => r.status === 'pending');
  useEffect(() => {
    if (!hasPendingSpeakingReminders) return;
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      const dueList = scheduledReminders.filter((r) => r.status === 'pending' && r.dueAtMs <= now);
      if (dueList.length === 0) return;

      const dueIds = new Set(dueList.map((r) => r.id));
      const updatedAt = new Date().toISOString();
      setScheduledReminders((prev) =>
        prev.map((r) => (dueIds.has(r.id) ? { ...r, status: 'triggered', updatedAt } : r))
      );

      for (const item of dueList) {
        if (cloudUser) {
          void saveScheduledReminderToCloud(cloudUser.uid, {
            ...item,
            status: 'triggered',
            updatedAt,
          }).catch(() => {});
        }
        playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
        const announcement = applyGreetingPrefix(
          `Yaad dilane ka time ho gaya hai: ${item.title}`,
          voiceProfile,
          false
        );
        speakFeedback(announcement);
        setActiveOverlay({
          statusLabel: 'Speaking Reminder Due',
          transcript: `Scheduled Alert · ${item.title}`,
          spokenResponse: announcement,
          result: null,
          isListening: false,
        });
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [cloudUser, hasPendingSpeakingReminders, scheduledReminders, speakFeedback, voiceProfile]);

  // Vault CRUD handlers (local state + live Firestore sync when signed in)
  const handleAddMemory = useCallback(
    (key: string, fact: string, category: MemoryCategory) => {
      const nowIso = new Date().toISOString();
      const entry: MemoryFact = {
        id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        key: key.trim().slice(0, 80) || 'Personal Note',
        fact: fact.trim().slice(0, 400),
        category,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setMemories((prev) => [entry, ...prev]);
      if (cloudUser) {
        void saveMemoryToCloud(cloudUser.uid, entry).catch((err) => {
          setCloudError(err instanceof Error ? err.message : 'Cloud save failed.');
        });
      }
      return entry;
    },
    [cloudUser]
  );

  const handleDeleteMemory = useCallback(
    (id: string) => {
      setMemories((prev) => prev.filter((m) => m.id !== id));
      if (cloudUser) {
        void deleteMemoryFromCloud(cloudUser.uid, id).catch(() => {});
      }
    },
    [cloudUser]
  );

  const handleAddExpense = useCallback(
    (amount: number, category: ExpenseCategory, note: string) => {
      const nowIso = new Date().toISOString();
      const entry: ExpenseEntry = {
        id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        amount: Math.round(amount * 100) / 100,
        category,
        note: note.trim().slice(0, 160) || category,
        dateIso: todayIsoDate(),
        createdAt: nowIso,
      };
      setExpenses((prev) => [entry, ...prev]);
      if (cloudUser) {
        void saveExpenseToCloud(cloudUser.uid, entry).catch((err) => {
          setCloudError(err instanceof Error ? err.message : 'Expense sync failed.');
        });
      }
      return entry;
    },
    [cloudUser]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      if (cloudUser) {
        void deleteExpenseFromCloud(cloudUser.uid, id).catch(() => {});
      }
    },
    [cloudUser]
  );

  const handleAddHabit = useCallback(
    (name: string) => {
      const nowIso = new Date().toISOString();
      const entry: HabitEntry = {
        id: `hab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim().slice(0, 100),
        streak: 0,
        lastCheckedDate: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setHabits((prev) => [entry, ...prev]);
      if (cloudUser) {
        void saveHabitToCloud(cloudUser.uid, entry).catch(() => {});
      }
      return entry;
    },
    [cloudUser]
  );

  const handleCheckHabitToday = useCallback(
    (idOrName: string): HabitEntry => {
      const today = todayIsoDate();
      const nowIso = new Date().toISOString();
      const lowerTarget = idOrName.toLowerCase();
      const existing = habits.find(
        (h) => h.id === idOrName || h.name.toLowerCase().includes(lowerTarget)
      );
      const updatedHabit: HabitEntry = existing
        ? {
            ...existing,
            streak: existing.lastCheckedDate === today ? existing.streak : existing.streak + 1,
            lastCheckedDate: today,
            updatedAt: nowIso,
          }
        : {
            id: `hab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: idOrName.trim().slice(0, 100) || 'Daily Habit',
            streak: 1,
            lastCheckedDate: today,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      setHabits((prev) => {
        const idx = prev.findIndex((h) => h.id === updatedHabit.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = updatedHabit;
          return next;
        }
        return [updatedHabit, ...prev];
      });
      if (cloudUser) {
        void saveHabitToCloud(cloudUser.uid, updatedHabit).catch(() => {});
      }
      return updatedHabit;
    },
    [cloudUser, habits]
  );

  const handleDeleteHabit = useCallback(
    (id: string) => {
      setHabits((prev) => prev.filter((h) => h.id !== id));
      if (cloudUser) {
        void deleteHabitFromCloud(cloudUser.uid, id).catch(() => {});
      }
    },
    [cloudUser]
  );

  const handleScheduleSpeakingReminder = useCallback(
    (title: string, dueAtMs: number) => {
      const nowIso = new Date().toISOString();
      const entry: ScheduledReminder = {
        id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim().slice(0, 200),
        dueAtMs,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setScheduledReminders((prev) => [entry, ...prev]);
      if (cloudUser) {
        void saveScheduledReminderToCloud(cloudUser.uid, entry).catch(() => {});
      }
      return entry;
    },
    [cloudUser]
  );

  const handleCompleteScheduledReminder = useCallback(
    (id: string) => {
      const updatedAt = new Date().toISOString();
      let updated: ScheduledReminder | null = null;
      setScheduledReminders((prev) =>
        prev.map((r) => {
          if (r.id === id) {
            updated = { ...r, status: 'completed', updatedAt };
            return updated;
          }
          return r;
        })
      );
      if (updated && cloudUser) {
        void saveScheduledReminderToCloud(cloudUser.uid, updated).catch(() => {});
      }
    },
    [cloudUser]
  );

  const handleDeleteScheduledReminder = useCallback(
    (id: string) => {
      setScheduledReminders((prev) => prev.filter((r) => r.id !== id));
      if (cloudUser) {
        void deleteScheduledReminderFromCloud(cloudUser.uid, id).catch(() => {});
      }
    },
    [cloudUser]
  );

  const handleSignInGoogle = useCallback(async () => {
    setCloudSyncBusy(true);
    setCloudError(null);
    try {
      const user = await signInWithGoogle();
      await pushLocalVaultToCloud(user.uid, {
        memories,
        expenses,
        habits,
        reminders: scheduledReminders,
      });
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setCloudSyncBusy(false);
    }
  }, [expenses, habits, memories, scheduledReminders]);

  const handleSignOutGoogle = useCallback(async () => {
    setCloudError(null);
    try {
      await signOutJarvis();
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Sign-Out failed.');
    }
  }, []);

  const handlePushLocalToCloud = useCallback(async () => {
    if (!cloudUser) return;
    setCloudSyncBusy(true);
    setCloudError(null);
    try {
      await pushLocalVaultToCloud(cloudUser.uid, {
        memories,
        expenses,
        habits,
        reminders: scheduledReminders,
      });
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setCloudSyncBusy(false);
    }
  }, [cloudUser, expenses, habits, memories, scheduledReminders]);

  // Live 1-second REC ticker while hands-free auto-start video recording is active
  const isRecordingVideo = screenState.view === 'video_record';
  useEffect(() => {
    if (!isRecordingVideo) return;
    const intervalId = window.setInterval(() => {
      setScreenState((prev) =>
        prev.view === 'video_record' ? { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 } : prev
      );
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isRecordingVideo]);

  const handleFlipVideoCamera = useCallback(() => {
    setScreenState((prev) =>
      prev.view === 'video_record' ? { ...prev, useFrontCamera: !prev.useFrontCamera } : prev
    );
  }, []);

  const handleStopVideoRecord = useCallback(
    (utteranceLabel = 'Stop & Save Video') => {
      if (screenState.view !== 'video_record') {
        return false;
      }
      const durationSec = Math.max(1, screenState.elapsedSeconds);
      const cameraLabel: 'Front' | 'Back' = screenState.useFrontCamera ? 'Front' : 'Back';
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
        now.getDate()
      ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
        now.getMinutes()
      ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const filename = `Jarvis_${stamp}.mp4`;
      const savedAt = now.toTimeString().slice(0, 5);

      setRecordedClips((prev) => [
        {
          id: `clip-${Date.now()}`,
          filename,
          camera: cameraLabel,
          durationSec,
          savedAt,
        },
        ...prev,
      ]);
      setScreenState({ view: 'idle' });
      const spokenReply = `Video recording band karke Gallery me save kar diya hai (${durationSec}s · ${filename}).`;
      const timestamp = now.toTimeString().slice(0, 8);
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp,
          utterance: utteranceLabel,
          replyText: spokenReply,
          lockMode,
          resultKind: 'ConversationSpoken',
          source: 'local',
          steps: [
            {
              stage: 'JarvisVideoRecorderActivity.stopAndSave',
              outcome: 'pass',
              detail: `Saved ${cameraLabel} camera clip (${durationSec}s) to MediaStore Movies/Jarvis/${filename}.`,
            },
          ],
        },
        ...prev.slice(0, 29),
      ]);
      if (voiceProfile.playSuccessChime) {
        playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
      }
      speakFeedback(spokenReply);
      setActiveOverlay({
        statusLabel: 'Video Saved to Gallery',
        transcript: utteranceLabel,
        spokenResponse: spokenReply,
        result: null,
        isListening: false,
      });
      return true;
    },
    [lockMode, screenState, speakFeedback, voiceProfile]
  );

  const handleRunRoutineDirect = useCallback(
    (routine: SmartRoutine, utteranceLabel?: string) => {
      const summary = executeSmartRoutine(routine, hardware, alarms);
      setHardware(summary.nextHardware);
      if (summary.pauseMedia) {
        setMediaState((prev) => ({ ...prev, isPlaying: false }));
      }
      if (summary.playMood) {
        const moodKey =
          summary.playMood === 'romantic' ||
          summary.playMood === 'party' ||
          summary.playMood === 'lofi' ||
          summary.playMood === 'sad' ||
          summary.playMood === 'workout' ||
          summary.playMood === 'devotional'
            ? summary.playMood
            : 'lofi';
        const playback = buildMoodMusicPlayback(moodKey, 'youtube_online');
        setMediaState((prev) => ({
          isPlaying: true,
          trackIndex: 0,
          tracks: [playback.track, ...prev.tracks.filter((t) => t.title !== playback.track.title)],
        }));
      }
      if (summary.ensureAlarm) {
        const targetAlarm = summary.ensureAlarm;
        setAlarms((prev) => {
          const exists = prev.some((a) => a.time24 === targetAlarm.time24);
          if (exists) {
            return prev.map((a) =>
              a.time24 === targetAlarm.time24 ? { ...a, enabled: true } : a
            );
          }
          return [
            {
              id: `al-${Date.now()}`,
              time24: targetAlarm.time24,
              label: targetAlarm.label,
              enabled: true,
            },
            ...prev,
          ];
        });
      }

      const timestamp = new Date().toTimeString().slice(0, 8);
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp,
          utterance: utteranceLabel || routine.name,
          replyText: summary.spokenSummary,
          lockMode,
          resultKind: 'ConversationSpoken',
          source: 'local',
          steps: summary.executedSteps.map((detail, idx) => ({
            stage: `RoutineStep.${idx + 1}`,
            outcome: 'pass' as const,
            detail,
          })),
        },
        ...prev.slice(0, 29),
      ]);
      if (voiceProfile.playSuccessChime) {
        playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
      }
      speakFeedback(summary.spokenSummary);
      setActiveOverlay({
        statusLabel: `${routine.name} (${summary.executedSteps.length} steps)`,
        transcript: utteranceLabel || routine.name,
        spokenResponse: summary.spokenSummary,
        result: null,
        isListening: false,
      });
    },
    [alarms, hardware, lockMode, speakFeedback, voiceProfile]
  );

  const handleSimulateDrivingIncoming = useCallback(() => {
    setHardware((prev) => ({
      ...prev,
      bluetoothOn: true,
      earbudsConnected: true,
      drivingModeActive: true,
      autoAnnounceIncoming: true,
    }));

    const existingWa = inbox.find((item) => item.channel === 'whatsapp' && item.unread);
    let targetItem = existingWa;
    if (!targetItem) {
      targetItem = {
        id: `wa-drive-${Date.now()}`,
        channel: 'whatsapp',
        senderName: 'Priya Nair',
        senderAddress: '+91 98112 77045',
        body: 'Traffic kaisa hai? Dinner 8:30 par shift kar lein kya?',
        timestamp: new Date().toTimeString().slice(0, 5),
        unread: true,
        supportsInlineReply: true,
        replies: [],
      };
      setInbox((prev) => [targetItem!, ...prev]);
    }

    setLatestNotificationToast(targetItem);
    const channelLabel =
      targetItem.channel === 'whatsapp'
        ? 'WhatsApp'
        : targetItem.channel === 'gmail'
          ? 'Email'
          : 'SMS';
    const promptLine = `${targetItem.senderName} ka ${channelLabel} aaya hai — padh kar sunau?`;
    const quickReplies = ['Haan padho', 'Ignore'];
    setPendingPrompt({
      kind: 'awaiting_driving_read',
      inboxItem: targetItem,
      quickReplies,
    });
    if (voiceProfile.playWakeChime) {
      playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
    }
    speakFeedback(promptLine);
    setActiveOverlay({
      statusLabel: 'Earbuds / Driving Hands-Free Announce',
      transcript: `Incoming ${channelLabel} from ${targetItem.senderName}`,
      spokenResponse: promptLine,
      result: null,
      isListening: true,
      quickReplies,
    });
  }, [inbox, speakFeedback, voiceProfile]);

  const applyDispatchedResult = useCallback(
    (
      utterance: string,
      result: ActionResult,
      effectiveLockMode: DeviceLockMode,
      source: 'gemini' | 'local'
    ) => {
      const timestamp = new Date().toTimeString().slice(0, 8);
      const isFirstTurn = logs.length === 0;
      const rawReplyText =
        result.kind === 'NeedsConfirmation' ? result.prompt : result.spokenResponse;
      const replyText =
        result.kind === 'SpeakerRejected'
          ? rawReplyText
          : applyGreetingPrefix(rawReplyText, voiceProfile, isFirstTurn);

      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp,
          utterance,
          replyText,
          lockMode: effectiveLockMode,
          resultKind: result.kind,
          source,
          steps: result.steps,
        },
        ...prev.slice(0, 29),
      ]);

      if (result.kind === 'SpeakerRejected' || result.kind === 'Error') {
        if (voiceProfile.playRejectAlert) {
          playAssistantChime('reject', voiceProfile.soundTheme, voiceProfile.speechVolume);
        }
      } else if (voiceProfile.playSuccessChime) {
        playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
      }

      speakFeedback(replyText);

      switch (result.kind) {
        case 'CallPlaced':
          setPendingConfirmCommand(null);
          setActiveOverlay(null);
          setScreenState({
            view: 'incall',
            contact: result.contact,
            overKeyguard: effectiveLockMode === 'locked_secure',
            simLabel: result.simLabel,
          });
          break;

        case 'SmsSent':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: `SMS Sent (${result.parts} ${result.parts === 1 ? 'part' : 'parts'})`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'LaunchWhatsApp':
          setPendingConfirmCommand(null);
          setActiveOverlay(null);
          setScreenState({
            view: 'whatsapp',
            contact: result.contact,
            draftText: result.message,
            deepLinkUri: result.deepLinkUri,
            sent: result.autoSendArmed,
            autoSent: result.autoSendArmed,
          });
          break;

        case 'LaunchApp':
          setPendingConfirmCommand(null);
          setActiveOverlay(null);
          if (result.requiresUnlockFirst) {
            setScreenState({ view: 'unlock_challenge', pendingApp: result.app });
          } else {
            setScreenState({ view: 'app', app: result.app });
          }
          break;

        case 'InboxRead': {
          setPendingConfirmCommand(null);
          setLatestNotificationToast(null);
          const readIds = new Set(result.items.map((i) => i.id));
          if (readIds.size > 0) {
            setInbox((prev) =>
              prev.map((m) => (readIds.has(m.id) ? { ...m, unread: false } : m))
            );
          }
          setScreenState({
            view: 'inbox',
            title: result.channelLabel,
            items: result.items.map((i) => ({ ...i, unread: false })),
          });
          setActiveOverlay({
            statusLabel: `${result.channelLabel} Readout`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;
        }

        case 'MessageReplied': {
          setPendingConfirmCommand(null);
          const replyEntry = {
            id: `rep-${Date.now()}`,
            text: result.replyText,
            timestamp: timestamp.slice(0, 5),
            via: result.via,
          };
          const updatedInbox = inbox.map((m) =>
            m.id === result.targetItem.id
              ? { ...m, unread: false, replies: [...m.replies, replyEntry] }
              : m
          );
          setInbox(updatedInbox);
          const updatedTarget =
            updatedInbox.find((m) => m.id === result.targetItem.id) ?? result.targetItem;
          setScreenState({
            view: 'inbox',
            title: `${updatedTarget.channel.toUpperCase()} Thread`,
            items: [updatedTarget],
          });
          setActiveOverlay({
            statusLabel: `Replied via ${result.via}`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;
        }

        case 'BriefingReady':
          setPendingConfirmCommand(null);
          setScreenState({ view: 'briefing', briefing: result.briefing });
          setActiveOverlay({
            statusLabel: 'Morning Briefing',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'AlarmScheduled':
          setPendingConfirmCommand(null);
          setAlarms((prev) => [result.alarm, ...prev]);
          setActiveOverlay({
            statusLabel: `Alarm Set · ${result.alarm.time24}`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'ReminderAdded':
          setPendingConfirmCommand(null);
          setReminders((prev) => [result.reminder, ...prev]);
          setActiveOverlay({
            statusLabel: 'Reminder Saved',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'MediaUpdated':
          setPendingConfirmCommand(null);
          setMediaState((prev) => ({
            ...prev,
            isPlaying: result.nextPlaying,
            trackIndex: result.nextTrackIndex,
          }));
          setActiveOverlay({
            statusLabel: result.nextPlaying ? 'Media Playing' : 'Media Paused',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'ConversationSpoken':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: `${voiceProfile.assistantName} Reply`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'NeedsConfirmation':
          setPendingConfirmCommand(result.commandToConfirm);
          setActiveOverlay({
            statusLabel: 'Confirmation Required',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'RequiresUnlock':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: 'Unlock Required',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'PermissionMissing':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: `Missing ${result.permission}`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'SpeakerRejected':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: `Voice Match Rejected (${Math.round(result.similarityScore * 100)}%)`,
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;

        case 'Error':
          setPendingConfirmCommand(null);
          setActiveOverlay({
            statusLabel: 'Command Blocked',
            transcript: utterance,
            spokenResponse: replyText,
            result,
            isListening: false,
          });
          break;
      }
    },
    [inbox, logs.length, speakFeedback, voiceProfile]
  );

  const handleConfirmPendingDraft = useCallback(() => {
    if (!pendingDraft) return;
    const draft = pendingDraft;
    setPendingDraft(null);
    const snapshot = {
      contacts,
      apps: SEED_APPS,
      inbox,
      alarms,
      reminders,
      media: mediaState,
    };
    if (draft.channel === 'email') {
      const reply = applyGreetingPrefix(
        `${draft.target || 'Recipient'} ke liye email draft bhej diya gaya hai: "${draft.message}"`,
        voiceProfile,
        false
      );
      speakFeedback(reply);
      setActiveOverlay({
        statusLabel: 'Email Draft Sent',
        transcript: `Send Email to ${draft.target}`,
        spokenResponse: reply,
        result: null,
        isListening: false,
      });
      return;
    }
    const cmd: VoiceCommand =
      draft.channel === 'sms'
        ? { type: 'SendSms', recipientQuery: draft.target, message: draft.message }
        : { type: 'SendWhatsApp', recipientQuery: draft.target, message: draft.message };
    const result = dispatchVoiceCommand(
      cmd,
      {
        lockMode,
        allowLockedCalls,
        allowLockedSms,
        allowLockedNotifications,
        isConfirmed: true,
        permissions,
      },
      snapshot
    );
    applyDispatchedResult(`Send draft to ${draft.target}`, result, lockMode, 'local');
  }, [
    alarms,
    allowLockedCalls,
    allowLockedNotifications,
    allowLockedSms,
    applyDispatchedResult,
    contacts,
    inbox,
    lockMode,
    mediaState,
    pendingDraft,
    permissions,
    reminders,
    speakFeedback,
    voiceProfile,
  ]);

  const runCommandPipeline = useCallback(
    async (
      utterance: string,
      opts?: {
        confirmed?: boolean;
        overrideLockMode?: DeviceLockMode;
        overrideCommand?: VoiceCommand;
        forceLocal?: boolean;
        liveVoiceVector?: number[] | null;
      }
    ) => {
      setApiError(null);
      const effectiveLockMode = opts?.overrideLockMode ?? lockMode;

      // Owner-Only Voice Match verification gate (blocks non-owner voices before any action)
      const speakerCheck = verifySpeakerAccess(voiceProfile, opts?.liveVoiceVector);
      if (!speakerCheck.allowed) {
        applyDispatchedResult(
          utterance,
          {
            kind: 'SpeakerRejected',
            similarityScore: speakerCheck.similarityScore,
            threshold: speakerCheck.threshold,
            spokenResponse: speakerCheck.spokenRejection,
            steps: [
              {
                stage: 'VoiceInteractionSession',
                outcome: 'pass',
                detail: 'Audio captured by VoiceInteractionSession.',
              },
              speakerCheck.step,
            ],
          },
          effectiveLockMode,
          'local'
        );
        return;
      }

      const attachSpeakerStep = (res: ActionResult): ActionResult =>
        voiceProfile.ownerVoiceLockEnabled
          ? { ...res, steps: [speakerCheck.step, ...res.steps] }
          : res;

      const snapshot = {
        contacts,
        apps: SEED_APPS,
        inbox,
        alarms,
        reminders,
        media: mediaState,
      };

      // Direct execution when already confirmed or explicitly overridden
      if (opts?.overrideCommand) {
        const result = dispatchVoiceCommand(
          opts.overrideCommand,
          {
            lockMode: effectiveLockMode,
            allowLockedCalls,
            allowLockedSms,
            allowLockedNotifications,
            isConfirmed: Boolean(opts.confirmed),
            permissions,
          },
          snapshot
        );
        applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
        return;
      }

      // Helper to log & speak instant conversational/multi-turn Jarvis responses (works online + offline)
      const recordJarvisTurn = (params: {
        statusLabel: string;
        spokenReply: string;
        stage: string;
        detail: string;
        resultKind?: ActionResult['kind'];
        source?: 'gemini' | 'local';
        isListening?: boolean;
        quickReplies?: string[];
        youtubeUrl?: string | null;
        searchSources?: GroundedSearchSource[];
        voiceStyleHint?: string;
      }) => {
        const timestamp = new Date().toTimeString().slice(0, 8);
        setLogs((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp,
            utterance,
            replyText: params.spokenReply,
            lockMode: effectiveLockMode,
            resultKind: params.resultKind ?? 'ConversationSpoken',
            source: params.source ?? 'local',
            steps: [
              ...(voiceProfile.ownerVoiceLockEnabled ? [speakerCheck.step] : []),
              {
                stage: params.stage,
                outcome: 'pass',
                detail: params.detail,
              },
            ],
          },
          ...prev.slice(0, 29),
        ]);
        if (voiceProfile.playSuccessChime && !params.isListening) {
          playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
        }
        speakFeedback(params.spokenReply, undefined, params.voiceStyleHint);
        setActiveOverlay({
          statusLabel: params.statusLabel,
          transcript: utterance,
          spokenResponse: params.spokenReply,
          result: null,
          isListening: Boolean(params.isListening),
          quickReplies: params.quickReplies,
          youtubeUrl: params.youtubeUrl ?? null,
          searchSources: params.searchSources,
        });
      };

      // Fast local confirmation handling when a pending confirmation exists
      const localQuickParse = parseVoiceCommand(utterance);
      if (pendingConfirmCommand && localQuickParse.type === 'ConfirmAction') {
        const target = pendingConfirmCommand;
        setPendingConfirmCommand(null);
        await runCommandPipeline('Yes / Haan (Confirmed)', {
          confirmed: true,
          overrideLockMode: effectiveLockMode,
          overrideCommand: target,
        });
        return;
      }
      if (pendingConfirmCommand && localQuickParse.type === 'CancelAction') {
        setPendingConfirmCommand(null);
        const cancelText = applyGreetingPrefix(
          'Theek hai, cancel kar diya.',
          voiceProfile,
          false
        );
        setActiveOverlay({
          statusLabel: 'Cancelled',
          transcript: utterance,
          spokenResponse: cancelText,
          result: null,
          isListening: false,
        });
        speakFeedback(cancelText);
        return;
      }

      // Fast confirmation handling for Smart Message Drafts ("Haan bhej do" / "Cancel")
      if (pendingDraft) {
        const lowerDraftReply = utterance.trim().toLowerCase();
        if (/\b(haan|ha|han|yes|bhej|bhejo|send|ok|okay|confirm)\b/.test(lowerDraftReply)) {
          handleConfirmPendingDraft();
          return;
        }
        if (/\b(nahi|na|no|cancel|mat\s+bhejo|chhodo|rehne\s+do)\b/.test(lowerDraftReply)) {
          setPendingDraft(null);
          recordJarvisTurn({
            statusLabel: 'Draft Cancelled',
            spokenReply: 'Theek hai, message draft cancel kar diya.',
            stage: 'SmartDraftComposer',
            detail: 'User cancelled pending message draft.',
          });
          return;
        }
      }

      // 1. Multi-turn conversational follow-ups (Dual-SIM Call Selection / Hindi Mood Music)
      if (pendingPrompt) {
        if (localQuickParse.type === 'CancelAction') {
          setPendingPrompt(null);
          recordJarvisTurn({
            statusLabel: 'Cancelled',
            spokenReply: 'Theek hai, cancel kar diya.',
            stage: 'ConversationSession',
            detail: 'User cancelled pending Jarvis follow-up prompt.',
          });
          return;
        }

        if (pendingPrompt.kind === 'awaiting_sim') {
          const simChoice = resolveSimSelection(utterance, simConfig);
          if (simChoice) {
            const targetContactQuery = pendingPrompt.contactQuery;
            setPendingPrompt(null);
            const result = dispatchVoiceCommand(
              {
                type: 'MakeCall',
                recipientQuery: targetContactQuery,
                simLabel: simChoice.simLabel,
              },
              {
                lockMode: effectiveLockMode,
                allowLockedCalls,
                allowLockedSms,
                allowLockedNotifications,
                isConfirmed: Boolean(opts?.confirmed),
                permissions,
              },
              snapshot
            );
            applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
            return;
          }

          // Re-prompt if user didn't name a SIM clearly
          recordJarvisTurn({
            statusLabel: `Choose SIM for ${pendingPrompt.contactDisplayName}`,
            spokenReply: `Samajh nahi aaya — ${simConfig.sim1Name} SIM ya ${simConfig.sim2Name} SIM?`,
            stage: 'DualSimRouter',
            detail: `Waiting for SIM choice (${simConfig.sim1Name} / ${simConfig.sim2Name}).`,
            quickReplies: [simConfig.sim1Name, simConfig.sim2Name, 'Cancel'],
          });
          return;
        }

        if (pendingPrompt.kind === 'awaiting_music_mood') {
          const detectedMood = detectMusicMood(utterance);
          const replySourcePref = detectMusicSourcePreference(utterance);
          const resolvedSource =
            replySourcePref !== 'auto'
              ? replySourcePref
              : pendingPrompt.preferredSource === 'offline'
                ? 'offline'
                : 'youtube_online';

          if (detectedMood) {
            setPendingPrompt(null);
            const playback = buildMoodMusicPlayback(detectedMood, resolvedSource);
            setMediaState((prev) => ({
              isPlaying: true,
              trackIndex: 0,
              tracks: [playback.track, ...prev.tracks.filter((t) => t.title !== playback.track.title)],
            }));
            recordJarvisTurn({
              statusLabel:
                resolvedSource === 'youtube_online'
                  ? 'Playing Hindi Mix · YouTube Online'
                  : 'Playing Hindi Mix · Offline Library',
              spokenReply: playback.spokenReply,
              stage: resolvedSource === 'youtube_online' ? 'YouTubeMusicRouter' : 'OfflineMediaPlayer',
              detail: `${playback.track.title} (${playback.track.appLabel}) started.`,
              resultKind: 'MediaUpdated',
              youtubeUrl: playback.youtubeUrl,
            });
            return;
          }

          // User named a specific song or artist directly after being asked mood
          const cleanSong = utterance
            .replace(/\b(youtube|yt|online|offline|local|play|bajao|song|songs|gaana)\b/gi, '')
            .trim();
          if (cleanSong.length >= 2) {
            setPendingPrompt(null);
            const isOffline = resolvedSource === 'offline';
            const youtubeUrl = isOffline ? null : buildYoutubeSearchUrl(`${cleanSong} hindi song`);
            const track = {
              id: `song-${Date.now()}`,
              title: `${cleanSong} (${isOffline ? 'Offline' : 'YouTube'})`,
              artist: isOffline ? 'Local Device Storage' : 'YouTube Online Stream',
              appLabel: isOffline ? 'Offline Music' : 'YouTube Online',
            };
            setMediaState((prev) => ({
              isPlaying: true,
              trackIndex: 0,
              tracks: [track, ...prev.tracks.filter((t) => t.title !== track.title)],
            }));
            recordJarvisTurn({
              statusLabel: isOffline ? 'Playing Offline Track' : 'Playing on YouTube Online',
              spokenReply: isOffline
                ? `Offline library se "${cleanSong}" play kar raha hoon.`
                : `YouTube par "${cleanSong}" play kar raha hoon.`,
              stage: isOffline ? 'OfflineMediaPlayer' : 'YouTubeMusicRouter',
              detail: `Direct song request "${cleanSong}" launched via ${track.appLabel}.`,
              resultKind: 'MediaUpdated',
              youtubeUrl,
            });
            return;
          }
        }

        if (pendingPrompt.kind === 'awaiting_driving_read') {
          const item = pendingPrompt.inboxItem;
          const lowerReply = utterance.trim().toLowerCase();
          if (/\b(ignore|no|nahi|mat|skip|chhodo|dismiss)\b/.test(lowerReply)) {
            setPendingPrompt(null);
            recordJarvisTurn({
              statusLabel: 'Notification Ignored',
              spokenReply: 'Theek hai, message skip kar diya.',
              stage: 'DrivingHandsFreeAnnouncer',
              detail: `Skipped reading message from ${item.senderName} on user request.`,
            });
            return;
          }
          setInbox((prev) => prev.map((m) => (m.id === item.id ? { ...m, unread: false } : m)));
          setLatestNotificationToast(null);
          const replyPrompts = ['Haan 8:30 theek hai', '10 min me pahunch raha hoon', 'No reply'];
          setPendingPrompt({
            kind: 'awaiting_driving_reply',
            inboxItem: item,
            quickReplies: replyPrompts,
          });
          recordJarvisTurn({
            statusLabel: `Read Aloud · ${item.senderName}`,
            spokenReply: `${item.senderName} ne likha hai: "${item.body}". Kya aapko reply bhejna hai?`,
            stage: 'DrivingHandsFreeAnnouncer',
            detail: `Read message from ${item.senderName} over Bluetooth earbuds and prompted for voice reply.`,
            isListening: true,
            quickReplies: replyPrompts,
          });
          return;
        }

        if (pendingPrompt.kind === 'awaiting_driving_reply') {
          const item = pendingPrompt.inboxItem;
          const lowerReply = utterance.trim().toLowerCase();
          if (/\b(no|nahi|skip|ignore|no reply|rehne do)\b/.test(lowerReply)) {
            setPendingPrompt(null);
            recordJarvisTurn({
              statusLabel: 'Driving Mode Ready',
              spokenReply: 'Theek hai, koi reply nahi bheja.',
              stage: 'DrivingHandsFreeAnnouncer',
              detail: 'User declined voice reply.',
            });
            return;
          }

          // If the user speaks a brand-new command (navigation, hardware, routine, timer, call, wake word),
          // break out of the reply prompt cleanly and execute the new command instead of sending it as a message.
          const isNewAssistantCommand =
            detectWakeWord(utterance, voiceProfile.assistantName).isWakeOnly ||
            isVideoStopCommand(utterance) ||
            isVideoRecordCommand(utterance) ||
            Boolean(matchSmartRoutine(utterance, routines)) ||
            Boolean(tryExecuteHardwareCommand(utterance, hardware)) ||
            Boolean(parseProductivityCommand(utterance, notes, calendarEvents)) ||
            Boolean(parseNavigationCommand(utterance)) ||
            Boolean(
              tryHandleNaturalVoiceTool(utterance, {
                assistantName: voiceProfile.assistantName,
                lastSpokenReply: activeOverlay?.spokenResponse || '',
                hardware,
                contacts,
                notes,
              })
            ) ||
            isLiveWebOrWeatherQuery(utterance) ||
            parseVoiceCommand(utterance).type !== 'Unknown';

          if (isNewAssistantCommand) {
            setPendingPrompt(null);
          } else {
            setPendingPrompt(null);
            const result = dispatchVoiceCommand(
              {
                type: 'ReplyMessage',
                senderQuery: item.senderName,
                channel:
                  item.channel === 'gmail' || item.channel === 'sms' || item.channel === 'whatsapp'
                    ? item.channel
                    : 'auto',
                message: utterance.trim(),
              },
              {
                lockMode: effectiveLockMode,
                allowLockedCalls,
                allowLockedSms,
                allowLockedNotifications: true,
                isConfirmed: false,
                permissions,
              },
              snapshot
            );
            applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
            return;
          }
        }
      }

      // 2. Wake-word detection: "Hey Jarvis" -> immediately speaks "Yes Boss, bataiye" & opens listening overlay
      const wakeCheck = detectWakeWord(utterance, voiceProfile.assistantName);
      if (wakeCheck.isWakeOnly) {
        if (voiceProfile.playWakeChime) {
          playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
        }
        const wakeAck = voiceProfile.greetingPrefix?.trim() || 'Yes Boss';
        recordJarvisTurn({
          statusLabel: `${voiceProfile.assistantName} · ${wakeAck} (Listening...)`,
          spokenReply: `${wakeAck}, bataiye`,
          stage: 'WakeWordEngine',
          detail: `Detected "${utterance}". Replied "${wakeAck}, bataiye" and opened microphone for your command.`,
          isListening: true,
          quickReplies: [
            'Call Ram',
            'Video record karo',
            'Play the music',
            'Notifications padh ke batao',
          ],
        });
        return;
      }

      const rawRemainder = wakeCheck.hasWakeWord ? wakeCheck.remainder : utterance;
      const effectiveUtterance = normalizeHinglishCommand(rawRemainder) || rawRemainder;
      const effectiveQuickParse = parseVoiceCommand(effectiveUtterance);

      // 3. Check user-defined custom Hinglish/English voice trigger rules before standard routing
      const customMatch = matchCustomVoiceRule(effectiveUtterance, customRules);
      if (customMatch) {
        const mapped = customRuleToVoiceCommand(customMatch.rule);
        const result = dispatchVoiceCommand(
          mapped.command,
          {
            lockMode: effectiveLockMode,
            allowLockedCalls,
            allowLockedSms,
            allowLockedNotifications,
            isConfirmed: Boolean(opts?.confirmed),
            permissions,
          },
          snapshot,
          mapped.overrideSpokenReply
        );
        const withRuleStep: ActionResult = {
          ...result,
          steps: [
            {
              stage: 'CustomRuleMatcher',
              outcome: 'pass',
              detail: `Matched custom rule "${customMatch.rule.name}" via trigger "${customMatch.matchedTrigger}".`,
            },
            ...result.steps,
          ],
        };
        applyDispatchedResult(utterance, attachSpeakerStep(withRuleStep), effectiveLockMode, 'local');
        return;
      }

      // 4a. Stop active hands-free video recording & save to Gallery ("Video stop karo" / "Save video")
      if (isVideoStopCommand(effectiveUtterance)) {
        const stopped = handleStopVideoRecord(utterance);
        if (!stopped) {
          recordJarvisTurn({
            statusLabel: 'No Active Recording',
            spokenReply: 'Abhi koi video recording chalu nahi hai.',
            stage: 'JarvisVideoRecorderActivity',
            detail: 'Stop requested while no video recording session was active.',
          });
        }
        return;
      }

      // 4. Direct Auto-Start Video Recording ("Video record karo" / "Front camera se video record karo")
      if (isVideoRecordCommand(effectiveUtterance)) {
        const startedAt = new Date().toTimeString().slice(0, 5);
        const useFrontCamera = wantsFrontCamera(effectiveUtterance);
        setScreenState({
          view: 'video_record',
          startedAt,
          useFrontCamera,
          elapsedSeconds: 0,
          savedClipsCount: recordedClips.length,
        });
        recordJarvisTurn({
          statusLabel: `Auto-Recording (${useFrontCamera ? 'Front' : 'Back'} Camera)`,
          spokenReply: useFrontCamera
            ? 'Front camera se video recording start kar diya hai. Band karne ke liye boliye "Video stop karo".'
            : 'Video recording start kar diya hai aur Gallery me save hoga. Band karne ke liye boliye "Video stop karo".',
          stage: 'JarvisVideoRecorderActivity.Camera2',
          detail: `Auto-started ${useFrontCamera ? 'Front' : 'Back'} Camera2 + MediaRecorder session -> Movies/Jarvis.`,
          quickReplies: ['Video stop karo'],
        });
        return;
      }

      // 4b. Camera direct launch ("Camera open karo" / "Open camera") - works online & offline
      if (isCameraLaunchCommand(effectiveUtterance)) {
        const result = dispatchVoiceCommand(
          { type: 'OpenApp', appNameQuery: 'Camera' },
          {
            lockMode: effectiveLockMode,
            allowLockedCalls,
            allowLockedSms,
            allowLockedNotifications,
            isConfirmed: Boolean(opts?.confirmed),
            permissions,
          },
          snapshot
        );
        applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
        return;
      }

      // 5. Privacy-First 2-Step Pending Notification Queries (Online & Offline)
      if (isPendingNotificationCheck(effectiveUtterance)) {
        const check = buildPendingNotificationCountReply(inbox);
        recordJarvisTurn({
          statusLabel:
            check.unreadCount > 0
              ? `${check.unreadCount} Pending Notifications`
              : 'No Pending Notifications',
          spokenReply: check.spokenReply,
          stage: 'NotificationListenerService.PrivacyCheck',
          detail: `Returned yes/no count (${check.unreadCount}) without exposing message content.`,
          quickReplies:
            check.unreadCount > 0 ? ['Kiska notification hai?', 'Unread notifications padho'] : undefined,
        });
        return;
      }

      if (isNotificationSourceQuery(effectiveUtterance)) {
        const src = buildNotificationSourceReply(inbox);
        recordJarvisTurn({
          statusLabel: 'Notification Sources (Privacy Safe)',
          spokenReply: src.spokenReply,
          stage: 'NotificationListenerService.SourceOnly',
          detail:
            src.sources.length > 0
              ? `Disclosed source apps only: ${src.sources.join(', ')} (message bodies hidden).`
              : 'No unread notification sources found.',
        });
        return;
      }

      // 6. Direct YouTube Online / Mood Hindi Music ("YouTube par Kesariya bajao" / "Romantic Hindi songs")
      const directSong = parseDirectOnlineSongRequest(effectiveUtterance);
      if (directSong) {
        if (directSong.mood) {
          const playback = buildMoodMusicPlayback(directSong.mood, directSong.source);
          setMediaState((prev) => ({
            isPlaying: true,
            trackIndex: 0,
            tracks: [playback.track, ...prev.tracks.filter((t) => t.title !== playback.track.title)],
          }));
          recordJarvisTurn({
            statusLabel:
              directSong.source === 'youtube_online'
                ? 'YouTube Online · Hindi Mood Mix'
                : 'Offline Library · Hindi Mix',
            spokenReply: playback.spokenReply,
            stage: directSong.source === 'youtube_online' ? 'YouTubeMusicRouter' : 'OfflineMediaPlayer',
            detail: `Playing ${playback.track.title} via ${playback.track.appLabel}.`,
            resultKind: 'MediaUpdated',
            youtubeUrl: playback.youtubeUrl,
          });
          return;
        }

        const youtubeUrl = buildYoutubeSearchUrl(directSong.query);
        const track = {
          id: `yt-direct-${Date.now()}`,
          title: `${directSong.query} (YouTube)`,
          artist: 'YouTube Online Search',
          appLabel: 'YouTube Online',
        };
        setMediaState((prev) => ({
          isPlaying: true,
          trackIndex: 0,
          tracks: [track, ...prev.tracks.filter((t) => t.title !== track.title)],
        }));
        recordJarvisTurn({
          statusLabel: 'YouTube Online Stream',
          spokenReply: `YouTube par "${directSong.query}" play kar raha hoon.`,
          stage: 'YouTubeMusicRouter',
          detail: `Launched online YouTube query "${directSong.query}".`,
          resultKind: 'MediaUpdated',
          youtubeUrl,
        });
        return;
      }

      // 7. Generic "Play the music" / "Gaana bajao" -> ask user's mood + Online/Offline choice
      const moodPrompt = isMoodMusicPromptRequest(effectiveUtterance);
      if (moodPrompt.matched) {
        const quickReplies = [
          'Romantic YouTube',
          'Party YouTube',
          'Lo-Fi Offline',
          'Sad Hindi',
          'Workout',
          'Devotional',
        ];
        setPendingPrompt({
          kind: 'awaiting_music_mood',
          preferredSource: moodPrompt.preferredSource,
          quickReplies,
        });
        recordJarvisTurn({
          statusLabel: 'Select Music Mood (Online / Offline)',
          spokenReply:
            'Aaj kaunsa mood hai — Romantic, Party, Lo-Fi, Sad, Workout ya Devotional? Online YouTube par bajau ya offline?',
          stage: 'MusicMoodPrompt',
          detail: 'Prompted user for Hindi music mood and YouTube Online vs Offline preference.',
          quickReplies,
        });
        return;
      }

      // 8. Dual-SIM Conversational Calling ("Call Ram" -> asks Personal or Office SIM)
      if (effectiveQuickParse.type === 'MakeCall') {
        const inlineSim = resolveSimSelection(effectiveUtterance, simConfig);
        const cleanedContactQuery = effectiveQuickParse.recipientQuery
          .replace(
            /\b(from|via|using|with|on|se|sim\s*1|sim\s*2|sim|personal|office|work|private)\b/gi,
            ' '
          )
          .replace(/\s+/g, ' ')
          .trim();
        const contactQuery = cleanedContactQuery || effectiveQuickParse.recipientQuery;
        const matchedContact = resolveContact(contactQuery, contacts);

        if (matchedContact && inlineSim) {
          const result = dispatchVoiceCommand(
            {
              type: 'MakeCall',
              recipientQuery: matchedContact.displayName,
              simLabel: inlineSim.simLabel,
            },
            {
              lockMode: effectiveLockMode,
              allowLockedCalls,
              allowLockedSms,
              allowLockedNotifications,
              isConfirmed: Boolean(opts?.confirmed),
              permissions,
            },
            snapshot
          );
          applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
          return;
        }

        if (matchedContact && !inlineSim) {
          const simReplies = [
            simConfig.sim1Name || 'Personal',
            simConfig.sim2Name || 'Office',
            'Cancel',
          ];
          setPendingPrompt({
            kind: 'awaiting_sim',
            contactQuery: matchedContact.displayName,
            contactDisplayName: matchedContact.displayName,
            quickReplies: simReplies,
          });
          recordJarvisTurn({
            statusLabel: `Select SIM for ${matchedContact.displayName}`,
            spokenReply: `${matchedContact.displayName} ko kaunse SIM se call karu — ${simReplies[0]} ya ${simReplies[1]}?`,
            stage: 'DualSimPrompt',
            detail: `Resolved ${matchedContact.displayName}; waiting for user to pick ${simReplies[0]} or ${simReplies[1]} SIM.`,
            quickReplies: simReplies,
          });
          return;
        }
      }

      // 8B. Multi-Step Smart Routines ("Good Night Jarvis", "Office Mode", "Driving Mode")
      const matchedRoutine = matchSmartRoutine(effectiveUtterance, routines);
      if (matchedRoutine) {
        handleRunRoutineDirect(matchedRoutine, utterance);
        return;
      }

      // 8B.5 Compound Chained Commands ("Torch on karo aur brightness full karo")
      const chainedParts = splitCompoundCommands(effectiveUtterance);
      if (chainedParts.length > 1) {
        let chainedHardware = hardware;
        const replies: string[] = [];
        const details: string[] = [];
        for (const part of chainedParts) {
          const hwPart = tryExecuteHardwareCommand(part, chainedHardware);
          if (hwPart) {
            chainedHardware = hwPart.nextState;
            replies.push(hwPart.spokenReply);
            details.push(hwPart.detail);
            continue;
          }
          const toolPart = tryHandleNaturalVoiceTool(part, {
            assistantName: voiceProfile.assistantName,
            lastSpokenReply: activeOverlay?.spokenResponse || '',
            hardware: chainedHardware,
            contacts,
            notes,
          });
          if (toolPart) {
            if (toolPart.nextHardware) chainedHardware = toolPart.nextHardware;
            replies.push(toolPart.spokenReply);
            details.push(toolPart.detail);
          }
        }
        if (replies.length > 0) {
          setHardware(chainedHardware);
          recordJarvisTurn({
            statusLabel: `Chained (${replies.length} actions)`,
            spokenReply: replies.join(' '),
            stage: 'CompoundCommandEngine',
            detail: details.join(' | '),
          });
          return;
        }
      }

      // 8C. Offline Device & Hardware Controls (Torch, Wi-Fi, Bluetooth, Brightness, Volume, DND, Battery)
      const hwOutcome = tryExecuteHardwareCommand(effectiveUtterance, hardware);
      if (hwOutcome) {
        setHardware(hwOutcome.nextState);
        recordJarvisTurn({
          statusLabel: hwOutcome.statusLabel,
          spokenReply: hwOutcome.spokenReply,
          stage: 'DeviceHardwareController',
          detail: hwOutcome.detail,
        });
        return;
      }

      // 8D. Notes, Shopping List, Countdown Timers & Calendar Events (100% offline-ready)
      const prodAction = parseProductivityCommand(effectiveUtterance, notes, calendarEvents);
      if (prodAction) {
        const nowTime = new Date().toTimeString().slice(0, 5);
        switch (prodAction.kind) {
          case 'add_note': {
            const newItem: PersonalNote = {
              id: `note-${Date.now()}`,
              content: prodAction.content,
              category: prodAction.category,
              completed: false,
              createdAt: nowTime,
            };
            setNotes((prev) => [newItem, ...prev]);
            recordJarvisTurn({
              statusLabel:
                prodAction.category === 'shopping' ? 'Shopping List Updated' : 'Note Saved',
              spokenReply: prodAction.spokenReply,
              stage: 'PersonalProductivityStore',
              detail: `Saved ${prodAction.category}: "${prodAction.content}".`,
            });
            return;
          }
          case 'read_notes':
            recordJarvisTurn({
              statusLabel:
                prodAction.category === 'shopping' ? 'Shopping List Readout' : 'Notes Readout',
              spokenReply: prodAction.spokenReply,
              stage: 'PersonalProductivityStore',
              detail: `Read ${prodAction.category} items aloud.`,
            });
            return;
          case 'start_timer': {
            const newTimer: CountdownTimer = {
              id: `timer-${Date.now()}`,
              label: prodAction.label,
              totalSeconds: prodAction.durationSeconds,
              remainingSeconds: prodAction.durationSeconds,
              status: 'running',
            };
            setTimers((prev) => [newTimer, ...prev]);
            recordJarvisTurn({
              statusLabel: `Timer Started · ${prodAction.label}`,
              spokenReply: prodAction.spokenReply,
              stage: 'AlarmClock.ACTION_SET_TIMER',
              detail: `Started countdown timer (${prodAction.durationSeconds}s) for "${prodAction.label}".`,
            });
            return;
          }
          case 'stop_timers':
            setTimers((prev) =>
              prev.map((t) => (t.status === 'running' ? { ...t, status: 'paused' } : t))
            );
            recordJarvisTurn({
              statusLabel: 'Timers Paused',
              spokenReply: prodAction.spokenReply,
              stage: 'AlarmClock.ACTION_SET_TIMER',
              detail: 'Paused all active countdown timers.',
            });
            return;
          case 'add_calendar_event': {
            const newEv: CalendarEventItem = {
              id: `cal-${Date.now()}`,
              title: prodAction.title,
              dateLabel: prodAction.dateLabel,
              timeLabel: prodAction.timeLabel,
            };
            setCalendarEvents((prev) => [newEv, ...prev]);
            recordJarvisTurn({
              statusLabel: 'Calendar Event Added',
              spokenReply: prodAction.spokenReply,
              stage: 'CalendarContract.Events',
              detail: `Scheduled "${prodAction.title}" (${prodAction.dateLabel} ${prodAction.timeLabel}).`,
            });
            return;
          }
          case 'read_calendar':
            recordJarvisTurn({
              statusLabel: 'Calendar Schedule',
              spokenReply: prodAction.spokenReply,
              stage: 'CalendarContract.Events',
              detail: `Read ${calendarEvents.length} upcoming calendar events.`,
            });
            return;
        }
      }

      // 8E. Turn-by-Turn Google Maps Navigation
      const navReq = parseNavigationCommand(effectiveUtterance);
      if (navReq) {
        setScreenState({
          view: 'navigation',
          destination: navReq.destination,
          mapsUrl: navReq.mapsUrl,
        });
        recordJarvisTurn({
          statusLabel: `Navigating to ${navReq.destination}`,
          spokenReply: navReq.spokenReply,
          stage: 'GoogleMapsNavigationIntent',
          detail: `Launched google.navigation:q=${encodeURIComponent(navReq.destination)}`,
        });
        return;
      }

      // 8E.5 Natural Hinglish Tools (24+ features: Math, Unit Converter, Phone Health, Selfie, Voice Memo,
      // Amazon/Flipkart/PlayStore/YouTube/Google Search, Nearby Maps, Contact Lookup, Redial, Email,
      // Alarms/Timers, Clipboard/Share, SOS, Coin/Dice/Jokes/Motivation, Repeat & Help)
      const toolOutcome = tryHandleNaturalVoiceTool(effectiveUtterance, {
        assistantName: voiceProfile.assistantName,
        lastSpokenReply: activeOverlay?.spokenResponse || '',
        hardware,
        contacts,
        notes,
      });
      if (toolOutcome) {
        if (toolOutcome.nextHardware) {
          setHardware(toolOutcome.nextHardware);
        }
        if (toolOutcome.clearNotesCategory) {
          const cat = toolOutcome.clearNotesCategory;
          setNotes((prev) => (cat === 'all' ? [] : prev.filter((n) => n.category !== cat)));
        }
        if (toolOutcome.deleteLatestNoteCategory) {
          const cat = toolOutcome.deleteLatestNoteCategory;
          setNotes((prev) => {
            const idx = prev.findIndex((n) => cat === 'all' || n.category === cat);
            if (idx === -1) return prev;
            return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
          });
        }
        if (toolOutcome.clipboardText && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(toolOutcome.clipboardText).catch(() => {});
        }
        if (toolOutcome.navigationDestination) {
          setScreenState({
            view: 'navigation',
            destination: toolOutcome.navigationDestination,
            mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(toolOutcome.navigationDestination)}`,
          });
        }
        recordJarvisTurn({
          statusLabel: toolOutcome.statusLabel,
          spokenReply: toolOutcome.spokenReply,
          stage: toolOutcome.stage,
          detail: toolOutcome.detail,
          quickReplies: toolOutcome.quickReplies,
        });
        return;
      }

      // 8F. Live Weather, News & Real-Time Web Search (Gemini + Google Search Grounding)
      if (isLiveWebOrWeatherQuery(effectiveUtterance)) {
        if (brainMode === 'local' || opts?.forceLocal) {
          recordJarvisTurn({
            statusLabel: 'Offline Mode · Live Search Paused',
            spokenReply:
              'Live weather aur web search ke liye Gemini AI (Online) mode chalu kijiye — baaki sab device controls offline chal rahe hain.',
            stage: 'HybridSearchBridge',
            detail: 'Skipped Google Search grounding because Local Rules offline mode is active.',
          });
          return;
        }

        setIsThinking(true);
        setActiveOverlay({
          statusLabel: `${voiceProfile.assistantName} Searching Google...`,
          transcript: utterance,
          spokenResponse: 'Live weather / Google Search se taza jaankari laa raha hoon...',
          result: null,
          isListening: false,
          isThinking: true,
        });

        try {
          const liveSearch = await searchLiveWithJarvis({
            query: effectiveUtterance,
            assistantName: voiceProfile.assistantName,
            locale: speechLocale,
          });
          setIsThinking(false);
          recordJarvisTurn({
            statusLabel:
              liveSearch.sources.length > 0
                ? `Live Search (${liveSearch.sources.length} sources)`
                : 'Live Web Answer',
            spokenReply: liveSearch.answer,
            stage: 'Gemini.GoogleSearchGrounding',
            detail:
              liveSearch.sources.length > 0
                ? `Grounded answer with ${liveSearch.sources.length} verified web sources.`
                : 'Returned live answer via Gemini Search Grounding.',
            source: 'gemini',
            searchSources: liveSearch.sources,
          });
          return;
        } catch (err) {
          setIsThinking(false);
          const errMsg = err instanceof Error ? err.message : 'Live search unreachable.';
          setApiError(errMsg);
          recordJarvisTurn({
            statusLabel: 'Live Search Offline Fallback',
            spokenReply:
              'Abhi internet / Google Search connect nahi ho paya — offline commands (Torch, Timer, Call, Notes, Routines) bina net ke kaam kar rahe hain.',
            stage: 'HybridSearchBridge.Fallback',
            detail: errMsg,
          });
          return;
        }
      }

      // 8G. Offline Personal Vault commands (Long-Term Memory, Expenses, Habits & Exact-Time Speaking Reminders)
      const offlineVaultAction = matchOfflineVaultCommand(effectiveUtterance, {
        memories,
        expenses,
        habits,
      });
      if (offlineVaultAction && (brainMode === 'local' || opts?.forceLocal)) {
        switch (offlineVaultAction.kind) {
          case 'remember': {
            const saved = handleAddMemory(
              offlineVaultAction.key,
              offlineVaultAction.fact,
              offlineVaultAction.category
            );
            recordJarvisTurn({
              statusLabel: 'Memory Saved',
              spokenReply: `Hamesha ke liye yaad rakh liya: ${saved.fact}.`,
              stage: 'PersonalVault.Memory',
              detail: `Saved long-term memory (${saved.category}): ${saved.key}`,
            });
            return;
          }
          case 'recall': {
            const text =
              offlineVaultAction.matches.length > 0
                ? `Mujhe yaad hai: ${offlineVaultAction.matches
                    .slice(0, 3)
                    .map((m) => m.fact)
                    .join('. ')}.`
                : 'Is baare me abhi koi saved memory nahi mili.';
            recordJarvisTurn({
              statusLabel: 'Memory Recalled',
              spokenReply: text,
              stage: 'PersonalVault.Memory',
              detail: `Recalled ${offlineVaultAction.matches.length} matching memories.`,
            });
            return;
          }
          case 'log_expense': {
            const saved = handleAddExpense(
              offlineVaultAction.amount,
              offlineVaultAction.category,
              offlineVaultAction.note
            );
            recordJarvisTurn({
              statusLabel: `Expense ₹${saved.amount}`,
              spokenReply: `${saved.amount} rupaye (${saved.note}) aapke ${saved.category} kharche me note kar liye hain.`,
              stage: 'PersonalVault.Expense',
              detail: `Logged ₹${saved.amount} (${saved.category}).`,
            });
            return;
          }
          case 'expense_summary': {
            const sum = formatExpenseSummary(expenses, offlineVaultAction.mode);
            recordJarvisTurn({
              statusLabel: 'Expense Summary',
              spokenReply: sum.spokenReply,
              stage: 'PersonalVault.Expense',
              detail: `Calculated ${offlineVaultAction.mode} expense summary (₹${sum.total}).`,
            });
            return;
          }
          case 'habit_done': {
            const h = handleCheckHabitToday(offlineVaultAction.name);
            recordJarvisTurn({
              statusLabel: `Habit Streak ${h?.streak ?? 1}d`,
              spokenReply: `Shabash! "${h?.name ?? offlineVaultAction.name}" aaj ke liye complete mark kar diya — streak ab ${h?.streak ?? 1} din hai.`,
              stage: 'PersonalVault.Habit',
              detail: `Checked habit "${offlineVaultAction.name}" for today.`,
            });
            return;
          }
          case 'habit_add': {
            const h = handleAddHabit(offlineVaultAction.name);
            recordJarvisTurn({
              statusLabel: 'Habit Added',
              spokenReply: `"${h.name}" ko aapki daily habits list me add kar diya hai.`,
              stage: 'PersonalVault.Habit',
              detail: `Added daily habit "${h.name}".`,
            });
            return;
          }
          case 'habit_status': {
            const summary =
              habits.length === 0
                ? 'Abhi koi daily habit track nahi ho rahi hai.'
                : habits.map((h) => `${h.name}: ${h.streak} din streak`).join(', ');
            recordJarvisTurn({
              statusLabel: 'Daily Habits',
              spokenReply: summary,
              stage: 'PersonalVault.Habit',
              detail: `Read ${habits.length} habits.`,
            });
            return;
          }
          case 'schedule_reminder': {
            handleScheduleSpeakingReminder(offlineVaultAction.title, offlineVaultAction.dueAtMs);
            const tLabel = new Date(offlineVaultAction.dueAtMs).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            });
            recordJarvisTurn({
              statusLabel: `Speaking Alert · ${tLabel}`,
              spokenReply: `${tLabel} par main aapko bolkar yaad dila dunga: ${offlineVaultAction.title}.`,
              stage: 'PersonalVault.SpeakingReminder',
              detail: `Scheduled speaking alert for ${tLabel}.`,
            });
            return;
          }
        }
      }

      if (brainMode === 'local' || opts?.forceLocal) {
        const result = dispatchVoiceCommand(
          effectiveQuickParse,
          {
            lockMode: effectiveLockMode,
            allowLockedCalls,
            allowLockedSms,
            allowLockedNotifications,
            isConfirmed: Boolean(opts?.confirmed),
            permissions,
          },
          snapshot
        );
        applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'local');
        return;
      }

      // Unified Online AI Brain via server-side Express proxy (understands indirect natural Hinglish/English,
      // executes single or multi-step device actions, chains live Google Search, and falls back seamlessly offline)
      setIsThinking(true);
      setActiveOverlay({
        statusLabel: `${voiceProfile.assistantName} AI Brain...`,
        transcript: utterance,
        spokenResponse: 'Aapki baat samajh kar smart action le raha hoon...',
        result: null,
        isListening: false,
        isThinking: true,
      });

      try {
        const aiPlan = await understandWithJarvisAi({
          utterance: effectiveUtterance,
          assistantName: voiceProfile.assistantName,
          greetingPrefix: voiceProfile.greetingPrefix,
          greetingMode: voiceProfile.greetingMode,
          gender: voiceProfile.assistantGender,
          locale: speechLocale,
          depthMode: aiDepthMode,
          persona: aiPersona,
          recentTurns: logs
            .slice(0, 16)
            .reverse()
            .map((l) => ({
              utterance: l.utterance,
              reply: l.replyText,
            })),
          deviceSnapshot: {
            localTime: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            batteryPercent: hardware.batteryPct,
            lockMode: effectiveLockMode,
            hasPendingConfirmation: Boolean(pendingConfirmCommand),
            contacts: snapshot.contacts.map((c) => c.displayName),
            unreadNotifications: snapshot.inbox
              .filter((m) => m.unread)
              .slice(0, 6)
              .map((m) => ({
                app: m.channel,
                sender: m.senderName,
                text: m.body.slice(0, 120),
              })),
            apps: snapshot.apps.map((a) => a.label),
            notesCount: notes.length,
            reminders: snapshot.reminders.filter((r) => !r.completed).map((r) => r.title),
            longTermMemories: memories.slice(0, 20).map((m) => ({
              key: m.key,
              fact: m.fact,
            })),
            monthlyExpensesSummary: formatExpenseSummary(expenses, 'month').spokenReply,
            habitsSummary:
              habits.length === 0
                ? 'No habits tracked yet.'
                : habits.map((h) => `${h.name} (${h.streak}d streak)`).join(', '),
          },
        });

        setIsThinking(false);

        // Auto-learn any personal facts casually shared during conversation
        if (aiPlan.autoMemories && aiPlan.autoMemories.length > 0) {
          for (const autoMem of aiPlan.autoMemories) {
            const exists = memories.some(
              (m) =>
                m.key.toLowerCase() === autoMem.key.toLowerCase() ||
                m.fact.toLowerCase() === autoMem.fact.toLowerCase()
            );
            if (!exists) {
              const cat = (
                ['personal', 'family', 'vehicle', 'work', 'preference', 'other'].includes(
                  autoMem.category
                )
                  ? autoMem.category
                  : inferMemoryCategory(autoMem.fact)
              ) as MemoryCategory;
              handleAddMemory(autoMem.key, autoMem.fact, cat);
            }
          }
        }

        // Execute any hardware / productivity / navigation actions planned by the AI Brain
        let nextHw: DeviceHardwareState = { ...hardware };
        let hwChanged = false;
        const executedSteps: string[] = [];
        let primaryTelecomCommand: VoiceCommand | null = null;

        for (const act of aiPlan.actions) {
          switch (act.type) {
            case 'torch':
              nextHw = { ...nextHw, flashlightOn: act.enabled ?? true };
              hwChanged = true;
              executedSteps.push(`Torch ${nextHw.flashlightOn ? 'ON' : 'OFF'}`);
              break;
            case 'dnd':
              nextHw = { ...nextHw, dndEnabled: act.enabled ?? true };
              hwChanged = true;
              executedSteps.push(`DND ${nextHw.dndEnabled ? 'ON' : 'OFF'}`);
              break;
            case 'ringer': {
              const rMode =
                act.mode === 'vibrate' || act.mode === 'normal' || act.mode === 'silent'
                  ? act.mode
                  : 'silent';
              nextHw = { ...nextHw, ringerMode: rMode };
              hwChanged = true;
              executedSteps.push(`Ringer: ${rMode}`);
              break;
            }
            case 'brightness': {
              const pct =
                act.percent ??
                (act.mode === 'low' || act.mode === 'dim'
                  ? 22
                  : act.mode === 'high' || act.mode === 'full'
                    ? 100
                    : 60);
              nextHw = { ...nextHw, brightnessPct: Math.max(10, Math.min(100, pct)) };
              hwChanged = true;
              executedSteps.push(`Brightness ${nextHw.brightnessPct}%`);
              break;
            }
            case 'volume': {
              const pct =
                act.mode === 'mute'
                  ? 0
                  : act.mode === 'max' || act.mode === 'full'
                    ? 100
                    : act.mode === 'up'
                      ? Math.min(100, nextHw.mediaVolumePct + 20)
                      : act.mode === 'down'
                        ? Math.max(0, nextHw.mediaVolumePct - 20)
                        : (act.percent ?? 60);
              nextHw = { ...nextHw, mediaVolumePct: Math.max(0, Math.min(100, pct)) };
              hwChanged = true;
              executedSteps.push(`Volume ${nextHw.mediaVolumePct}%`);
              break;
            }
            case 'smart_routine': {
              const r = (act.routine ?? '').toLowerCase();
              if (r === 'sleep' || r === 'night') {
                nextHw = { ...nextHw, dndEnabled: true, brightnessPct: 15, flashlightOn: false };
                hwChanged = true;
                executedSteps.push('Sleep Routine');
              } else if (r === 'office' || r === 'meeting') {
                nextHw = { ...nextHw, dndEnabled: true, ringerMode: 'vibrate' };
                hwChanged = true;
                executedSteps.push('Office Routine');
              } else if (r === 'driving') {
                nextHw = { ...nextHw, drivingModeActive: true, ringerMode: 'normal', mediaVolumePct: 85 };
                hwChanged = true;
                executedSteps.push('Driving Routine');
              } else if (r === 'study' || r === 'focus') {
                nextHw = { ...nextHw, dndEnabled: true, ringerMode: 'silent' };
                hwChanged = true;
                executedSteps.push('Study Routine');
              } else if (r === 'gym' || r === 'workout') {
                nextHw = { ...nextHw, mediaVolumePct: 90 };
                hwChanged = true;
                executedSteps.push('Gym Routine');
              }
              break;
            }
            case 'add_note': {
              const content = (act.message || act.label || '').trim();
              if (content) {
                const cat: NoteCategory =
                  act.category === 'shopping' || act.category === 'todo' ? act.category : 'note';
                setNotes((prev) => [
                  {
                    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    content,
                    category: cat,
                    completed: false,
                    createdAt: new Date().toTimeString().slice(0, 5),
                  },
                  ...prev,
                ]);
                executedSteps.push(`Saved ${cat}`);
              }
              break;
            }
            case 'set_timer': {
              const secs = Math.max(5, act.seconds ?? 300);
              const label = act.label || 'AI Timer';
              setTimers((prev) => [
                {
                  id: `timer-${Date.now()}`,
                  label,
                  totalSeconds: secs,
                  remainingSeconds: secs,
                  status: 'running',
                },
                ...prev,
              ]);
              executedSteps.push(`Timer (${secs}s)`);
              break;
            }
            case 'navigate': {
              const dest = (act.query || act.target || '').trim();
              if (dest) {
                setScreenState({
                  view: 'navigation',
                  destination: dest,
                  mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dest)}`,
                });
                executedSteps.push(`Maps: ${dest}`);
              }
              break;
            }
            case 'call':
              if (act.target) primaryTelecomCommand = { type: 'MakeCall', recipientQuery: act.target };
              break;
            case 'whatsapp':
              if (act.target) {
                primaryTelecomCommand = {
                  type: 'SendWhatsApp',
                  recipientQuery: act.target,
                  message: act.message || 'Hello',
                };
              }
              break;
            case 'sms':
              if (act.target) {
                primaryTelecomCommand = {
                  type: 'SendSms',
                  recipientQuery: act.target,
                  message: act.message || 'Hello',
                };
              }
              break;
            case 'open_app':
              if (act.appName) primaryTelecomCommand = { type: 'OpenApp', appNameQuery: act.appName };
              break;
            case 'set_alarm': {
              const hh = String(act.hour24 ?? 7).padStart(2, '0');
              const mm = String(act.minute ?? 0).padStart(2, '0');
              primaryTelecomCommand = {
                type: 'SetAlarm',
                time24: `${hh}:${mm}`,
                label: act.label || 'AI Alarm',
              };
              break;
            }
            case 'add_reminder':
              primaryTelecomCommand = {
                type: 'AddReminder',
                timeLabel: act.label || 'Today',
                title: act.message || act.label || 'Voice Reminder',
              };
              break;
            case 'media_control':
            case 'play_music': {
              const m = (act.mode ?? 'play').toLowerCase();
              const action =
                m === 'pause' || m === 'next' || m === 'previous' || m === 'toggle' ? m : 'play';
              primaryTelecomCommand = { type: 'MediaControl', action };
              break;
            }
            case 'read_notifications': {
              const ch =
                act.category === 'gmail' ||
                act.category === 'whatsapp' ||
                act.category === 'sms' ||
                act.category === 'missed_call'
                  ? act.category
                  : 'all';
              primaryTelecomCommand = {
                type: 'ReadInbox',
                channel: ch,
                senderQuery: act.target || undefined,
                unreadOnly: true,
              };
              break;
            }
            case 'reply_notification':
              if (act.target && act.message) {
                primaryTelecomCommand = {
                  type: 'ReplyMessage',
                  senderQuery: act.target,
                  channel: 'auto',
                  message: act.message,
                };
              }
              break;
            case 'morning_briefing':
              primaryTelecomCommand = { type: 'MorningBriefing' };
              break;
            case 'camera_vision': {
              const promptQ = (act.query || effectiveUtterance || 'Is photo mein kya hai?').trim();
              setSuiteVisionPrompt(promptQ);
              setSuiteInitialTab('vision');
              setActiveView('suite');
              executedSteps.push('Opened Camera Vision');
              break;
            }
            case 'remember_fact': {
              const fact = (act.message || act.query || '').trim();
              if (fact) {
                const key = (act.label || fact.split(/\s+/).slice(0, 4).join(' ')).trim();
                const cat = (
                  ['personal', 'family', 'vehicle', 'work', 'preference', 'other'].includes(
                    act.category || ''
                  )
                    ? act.category
                    : inferMemoryCategory(fact)
                ) as MemoryCategory;
                handleAddMemory(key, fact, cat);
                executedSteps.push(`Remembered: ${key}`);
              }
              break;
            }
            case 'recall_memory': {
              executedSteps.push(`Recalled from ${memories.length} memories`);
              break;
            }
            case 'forget_memory': {
              const q = (act.query || act.label || '').toLowerCase().trim();
              const match = memories.find(
                (m) => m.key.toLowerCase().includes(q) || m.fact.toLowerCase().includes(q)
              );
              if (match) {
                handleDeleteMemory(match.id);
                executedSteps.push(`Forgot: ${match.key}`);
              }
              break;
            }
            case 'schedule_reminder': {
              const title = (act.message || act.label || 'Reminder').trim();
              const dueAtMs = computeReminderDueAtMs({
                delayMinutes: act.delayMinutes,
                hour24: act.hour24,
                minute: act.minute,
              });
              handleScheduleSpeakingReminder(title, dueAtMs);
              executedSteps.push(`Speaking Reminder: ${title}`);
              break;
            }
            case 'translate': {
              const sourceText = (act.message || act.query || effectiveUtterance).trim();
              const lang = (act.targetLanguage || act.target || 'English').trim();
              setSuiteTranslateText(sourceText);
              setSuiteTranslateLang(lang);
              try {
                const tr = await translateWithJarvis({ text: sourceText, targetLanguage: lang });
                aiPlan.spokenReply = tr.pronunciationHint
                  ? `${tr.translatedText} (${tr.pronunciationHint})`
                  : tr.translatedText;
                executedSteps.push(`Translated to ${lang}`);
              } catch {
                executedSteps.push(`Translator (${lang})`);
              }
              break;
            }
            case 'log_expense': {
              const amt = Number(act.amount ?? 0);
              if (amt > 0) {
                const note = (act.message || act.label || 'Expense').trim();
                const cat = (
                  ['food', 'transport', 'bills', 'shopping', 'health', 'other'].includes(
                    act.category || ''
                  )
                    ? act.category
                    : inferExpenseCategory(note)
                ) as ExpenseCategory;
                handleAddExpense(amt, cat, note);
                executedSteps.push(`Logged ₹${amt} (${cat})`);
              }
              break;
            }
            case 'expense_summary': {
              const mode = act.mode === 'today' || act.mode === 'all' ? act.mode : 'month';
              const sum = formatExpenseSummary(expenses, mode);
              aiPlan.spokenReply = applyGreetingPrefix(sum.spokenReply, voiceProfile, false);
              executedSteps.push(`Expense Summary (${mode})`);
              break;
            }
            case 'track_habit': {
              const hMode = (act.mode || 'status').toLowerCase();
              const hName = (act.label || act.message || '').trim();
              if (hMode === 'done' || hMode === 'complete') {
                handleCheckHabitToday(hName || habits[0]?.name || 'Daily Habit');
                executedSteps.push(`Habit Done: ${hName || 'Daily Habit'}`);
              } else if (hMode === 'add' || hMode === 'create') {
                if (hName) {
                  handleAddHabit(hName);
                  executedSteps.push(`Habit Added: ${hName}`);
                }
              } else {
                executedSteps.push(`Checked ${habits.length} habits`);
              }
              break;
            }
            case 'draft_message': {
              const ch =
                act.category === 'email' || act.category === 'sms' ? act.category : 'whatsapp';
              const body = (act.message || '').trim();
              if (body) {
                setPendingDraft({
                  channel: ch,
                  target: act.target || '',
                  subject: act.subject || undefined,
                  message: body,
                });
                aiPlan.quickReplies = ['Haan bhej do', 'Cancel karo'];
                executedSteps.push(`Prepared ${ch} draft`);
              }
              break;
            }
            default:
              break;
          }
        }

        if (hwChanged) {
          setHardware(nextHw);
        }

        if (primaryTelecomCommand) {
          const result = dispatchVoiceCommand(
            primaryTelecomCommand,
            {
              lockMode: effectiveLockMode,
              allowLockedCalls,
              allowLockedSms,
              allowLockedNotifications,
              isConfirmed: Boolean(opts?.confirmed),
              permissions,
            },
            snapshot,
            aiPlan.spokenReply
          );
          applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'gemini');
          return;
        }

        const depthSuffix =
          aiPlan.thinkingLevelUsed && aiPlan.thinkingLevelUsed !== 'low'
            ? ` · ${aiPlan.thinkingLevelUsed.toUpperCase()}`
            : '';

        recordJarvisTurn({
          statusLabel:
            aiPlan.sources.length > 0
              ? `${aiPlan.statusBadge} (${aiPlan.sources.length} sources)`
              : `${aiPlan.statusBadge}${depthSuffix}`,
          spokenReply: aiPlan.spokenReply,
          stage: aiPlan.needsLiveSearch ? 'OnlineAiBrain.LiveSearch' : 'OnlineAiBrain.Gemini',
          detail:
            executedSteps.length > 0
              ? `Executed AI plan (${aiPlan.detectedEmotion}): ${executedSteps.join(', ')}.`
              : aiPlan.sources.length > 0
                ? `Grounded answer with ${aiPlan.sources.length} web sources.`
                : `Natural AI (${aiPersona} · ${aiPlan.detectedEmotion}).`,
          source: 'gemini',
          quickReplies: aiPlan.quickReplies,
          searchSources: aiPlan.sources,
          voiceStyleHint: aiPlan.voiceStyleHint,
        });
      } catch (err) {
        setIsThinking(false);
        // Automatic offline resilience: execute via local offline rule engine if network/API is unreachable
        if (effectiveQuickParse.type !== 'Unknown') {
          const offlineResult = dispatchVoiceCommand(
            effectiveQuickParse,
            {
              lockMode: effectiveLockMode,
              allowLockedCalls,
              allowLockedSms,
              allowLockedNotifications,
              isConfirmed: Boolean(opts?.confirmed),
              permissions,
            },
            snapshot
          );
          applyDispatchedResult(
            utterance,
            attachSpeakerStep(offlineResult),
            effectiveLockMode,
            'local'
          );
          return;
        }

        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach Gemini assistant service.';
        setApiError(msg);
        setActiveOverlay({
          statusLabel: 'Offline Mode Fallback',
          transcript: utterance,
          spokenResponse:
            'Network unavailable hai — offline commands (Call, Camera, Music, Notifications, Alarm, Custom Rules) abhi bhi chal rahe hain.',
          result: null,
          isListening: false,
        });
      }
    },
    [
      alarms,
      allowLockedCalls,
      allowLockedNotifications,
      allowLockedSms,
      applyDispatchedResult,
      brainMode,
      calendarEvents,
      contacts,
      customRules,
      expenses,
      habits,
      handleAddExpense,
      handleAddHabit,
      handleAddMemory,
      handleCheckHabitToday,
      handleConfirmPendingDraft,
      handleDeleteMemory,
      handleRunRoutineDirect,
      handleScheduleSpeakingReminder,
      handleStopVideoRecord,
      hardware,
      inbox,
      lockMode,
      logs,
      mediaState,
      memories,
      notes,
      pendingConfirmCommand,
      pendingDraft,
      pendingPrompt,
      permissions,
      recordedClips.length,
      reminders,
      routines,
      simConfig,
      speakFeedback,
      speechLocale,
      voiceProfile,
    ]
  );

  // Hands-free "Hey Jarvis" browser wake-word listener when toggled On
  useEffect(() => {
    if (
      !wakeWordEnabled ||
      !SpeechRecognitionCtor ||
      isListeningMic ||
      isStudioMicRecording ||
      activeView === 'live'
    ) {
      try {
        wakeRecognitionRef.current?.abort?.();
        wakeRecognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      wakeRecognitionRef.current = null;
      return;
    }

    let cancelled = false;
    const Ctor = SpeechRecognitionCtor as new () => BrowserSpeechRecognition;
    const wakeRec = new Ctor();
    wakeRec.lang = speechLocale;
    wakeRec.continuous = true;
    wakeRec.interimResults = true;
    wakeRec.maxAlternatives = 2;

    wakeRec.onresult = (event) => {
      // Ignore microphone pickup while assistant is speaking out loud (prevents self-echo loop!)
      if (isSpeakingRef.current) return;
      const len = event.results.length;
      const latest = event.results[len - 1]?.[0]?.transcript?.trim() ?? '';
      if (!latest) return;
      const wake = detectWakeWord(latest, voiceProfile.assistantName);
      if (wake.hasWakeWord) {
        try {
          wakeRec.stop();
        } catch {
          // ignore
        }
        setCommandInput(latest);
        void runCommandPipeline(latest);
      }
    };

    wakeRec.onerror = () => {
      // Silently ignore no-speech / abort errors in wake standby
    };

    wakeRec.onend = () => {
      if (!cancelled && wakeWordEnabled && !isListeningMic && !isStudioMicRecording) {
        window.setTimeout(() => {
          if (!cancelled) {
            try {
              wakeRec.start();
            } catch {
              // Ignore already-started recognition
            }
          }
        }, 500);
      }
    };

    wakeRecognitionRef.current = wakeRec;
    try {
      wakeRec.start();
    } catch {
      // Ignore permission/autoplay errors in restricted environments
    }

    return () => {
      cancelled = true;
      try {
        wakeRec.abort?.();
        wakeRec.stop();
      } catch {
        // Ignore
      }
      wakeRecognitionRef.current = null;
    };
  }, [
    SpeechRecognitionCtor,
    activeView,
    isListeningMic,
    isStudioMicRecording,
    runCommandPipeline,
    speechLocale,
    voiceProfile.assistantName,
    wakeWordEnabled,
  ]);

  const stopAllActiveSpeechPlayback = () => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    isSpeakingRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  };

  const handleToggleMic = () => {
    if (!SpeechRecognitionCtor) return;
    if (isListeningMic) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListeningMic(false);
      setActiveOverlay((prev) => (prev ? { ...prev, isListening: false } : null));
      return;
    }

    // Stop any wake listener & TTS audio cleanly BEFORE opening the command microphone
    const hadWakeMic = Boolean(wakeRecognitionRef.current);
    if (wakeRecognitionRef.current) {
      try {
        wakeRecognitionRef.current.abort?.();
        wakeRecognitionRef.current.stop();
      } catch {
        // ignore
      }
      wakeRecognitionRef.current = null;
    }
    stopAllActiveSpeechPlayback();
    setApiError(null);

    const startCommandRecognition = () => {
      const Ctor = SpeechRecognitionCtor as new () => BrowserSpeechRecognition;
      const recognition = new Ctor();
      recognition.lang = speechLocale;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 5;

      let latestInterim = '';
      let deliveredFinal = false;

      const liveVectorPromise: Promise<number[] | null> =
        voiceProfile.ownerVoiceLockEnabled &&
        voiceProfile.ownerVoiceprint &&
        voiceProfile.simulatedSpeaker === 'owner'
          ? captureMicrophoneVoiceVector(1400).catch(() => null)
          : Promise.resolve(null);

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res?.[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (res?.isFinal) {
            finalText += (finalText ? ' ' : '') + text;
          } else {
            interimText += (interimText ? ' ' : '') + text;
          }
        }
        const liveText = (finalText || interimText).trim();
        if (liveText) {
          latestInterim = liveText;
          setCommandInput(liveText);
          setActiveOverlay((prev) =>
            prev
              ? {
                  ...prev,
                  statusLabel: `Sun raha hoon (${speechLocale})...`,
                  transcript: `"${liveText}"`,
                  isListening: true,
                }
              : null
          );
        }

        if (finalText.trim() && !deliveredFinal) {
          deliveredFinal = true;
          setIsListeningMic(false);
          const clean = finalText.trim();
          setCommandInput(clean);
          void liveVectorPromise.then((liveVoiceVector) =>
            runCommandPipeline(clean, { liveVoiceVector })
          );
        }
      };

      recognition.onerror = (ev) => {
        const errCode = ev?.error || '';
        setIsListeningMic(false);
        // Rescue captured interim speech on timeout/no-speech/aborted
        if (!deliveredFinal && latestInterim.trim()) {
          deliveredFinal = true;
          const rescued = latestInterim.trim();
          setCommandInput(rescued);
          void liveVectorPromise.then((liveVoiceVector) =>
            runCommandPipeline(rescued, { liveVoiceVector })
          );
          return;
        }
        const errMessage =
          errCode === 'not-allowed' || errCode === 'service-not-allowed'
            ? 'Microphone permission blocked hai — browser address bar me Mic Allow karein.'
            : errCode === 'audio-capture'
              ? 'Microphone device nahi mila ya kisi aur app me busy hai.'
              : errCode === 'network'
                ? 'Browser speech service ke liye network issue hai — HD AI Mic try karein.'
                : errCode === 'no-speech'
                  ? 'Koi clear awaaz sunai nahi di. Mic ke paas boliye ya HD AI Mic use karein.'
                  : errCode
                    ? `Mic error (${errCode}) — HD AI Mic try karein.`
                    : '';
        if (errMessage) {
          setApiError(errMessage);
        }
        setActiveOverlay((prev) =>
          prev
            ? {
                ...prev,
                statusLabel: 'Mic Standby',
                spokenResponse: errMessage || 'Mic ready hai — dobara Speak dabayein.',
                isListening: false,
              }
            : null
        );
      };

      recognition.onend = () => {
        setIsListeningMic(false);
        if (!deliveredFinal && latestInterim.trim()) {
          deliveredFinal = true;
          const rescued = latestInterim.trim();
          setCommandInput(rescued);
          void liveVectorPromise.then((liveVoiceVector) =>
            runCommandPipeline(rescued, { liveVoiceVector })
          );
          return;
        }
        setActiveOverlay((prev) => (prev?.isListening ? { ...prev, isListening: false } : prev));
      };

      recognitionRef.current = recognition;
      setIsListeningMic(true);
      setActiveOverlay({
        statusLabel: `Mic OPEN (${speechLocale}) — Boliye...`,
        transcript: `${voiceProfile.assistantName} sun raha hai...`,
        spokenResponse: '',
        result: null,
        isListening: true,
      });
      try {
        recognition.start();
      } catch {
        setIsListeningMic(false);
        setApiError('Mic start nahi ho paaya — dobara Speak dabayein ya HD AI Mic use karein.');
      }
    };

    if (hadWakeMic) {
      window.setTimeout(startCommandRecognition, 150);
    } else {
      startCommandRecognition();
    }
  };

  // Direct Gemini Neural Studio Mic (Captures noise-suppressed audio with auto-silence stop -> sends directly to /api/assistant/understand-audio)
  const handleToggleStudioMic = async () => {
    if (isStudioMicRecording && studioRecorderRef.current) {
      if (studioVadTimerRef.current !== null) {
        window.clearInterval(studioVadTimerRef.current);
        studioVadTimerRef.current = null;
      }
      if (studioAudioCtxRef.current && studioAudioCtxRef.current.state !== 'closed') {
        void studioAudioCtxRef.current.close();
        studioAudioCtxRef.current = null;
      }
      if (studioRecorderRef.current.state !== 'inactive') {
        studioRecorderRef.current.stop();
      }
      setIsStudioMicRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setApiError('Direct Studio Audio recording is not supported in this browser.');
      return;
    }

    // Release wake listener & active TTS cleanly before opening raw HD audio mic
    if (wakeRecognitionRef.current) {
      try {
        wakeRecognitionRef.current.abort?.();
        wakeRecognitionRef.current.stop();
      } catch {
        // ignore
      }
      wakeRecognitionRef.current = null;
    }
    stopAllActiveSpeechPlayback();

    try {
      setApiError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const resolvedMime = (preferredMime || recorder.mimeType || 'audio/webm').split(';')[0];
      studioAudioChunksRef.current = [];
      studioRecorderRef.current = recorder;

      // Live RMS & Auto-Silence Stop so user doesn't even have to click Stop manually!
      let heardVoice = false;
      let lastVoiceMs = Date.now();
      const startedMs = lastVoiceMs;
      let noiseFloor = 0.008;
      try {
        const vadCtx = new AudioContext();
        if (vadCtx.state === 'suspended') {
          await vadCtx.resume();
        }
        studioAudioCtxRef.current = vadCtx;
        const src = vadCtx.createMediaStreamSource(stream);
        const analyser = vadCtx.createAnalyser();
        analyser.fftSize = 1024;
        src.connect(analyser);
        const timeBuf = new Float32Array(analyser.fftSize);

        studioVadTimerRef.current = window.setInterval(() => {
          if (recorder.state !== 'recording') return;
          analyser.getFloatTimeDomainData(timeBuf);
          let sumSq = 0;
          for (let i = 0; i < timeBuf.length; i++) {
            sumSq += timeBuf[i] * timeBuf[i];
          }
          const rms = Math.sqrt(sumSq / timeBuf.length);
          const threshold = Math.max(0.012, Math.min(0.05, noiseFloor * 2.2));
          const now = Date.now();
          if (!heardVoice) {
            if (rms < threshold) {
              noiseFloor = noiseFloor * 0.9 + rms * 0.1;
            } else {
              heardVoice = true;
              lastVoiceMs = now;
              setActiveOverlay((prev) =>
                prev
                  ? {
                      ...prev,
                      statusLabel: 'HD AI Mic · Voice Detected!',
                      transcript: 'Sun raha hoon... chup hote hi auto-send hoga (ya Stop dabayein)',
                    }
                  : prev
              );
            }
          } else if (rms > threshold * 0.7) {
            lastVoiceMs = now;
          } else if (now - lastVoiceMs >= 1450) {
            // Auto-stop cleanly after 1.45s silence
            recorder.stop();
          }

          if (now - startedMs >= 12000) {
            recorder.stop();
          }
        }, 120);
      } catch {
        // Continue with manual stop if AudioContext is unavailable
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) studioAudioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (studioVadTimerRef.current !== null) {
          window.clearInterval(studioVadTimerRef.current);
          studioVadTimerRef.current = null;
        }
        if (studioAudioCtxRef.current && studioAudioCtxRef.current.state !== 'closed') {
          void studioAudioCtxRef.current.close();
          studioAudioCtxRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        studioRecorderRef.current = null;
        setIsStudioMicRecording(false);
        const blob = new Blob(studioAudioChunksRef.current, { type: resolvedMime });
        if (blob.size < 400) {
          setApiError('Koi clear audio record nahi hua — mic permission aur volume check karein.');
          setActiveOverlay(null);
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          if (!base64) return;

          setIsThinking(true);
          setActiveOverlay({
            statusLabel: 'Studio AI Audio Brain...',
            transcript: 'Listening to your raw voice & tone...',
            spokenResponse: 'Aapki awaaz aur mood dono samajh raha hoon...',
            result: null,
            isListening: false,
            isThinking: true,
          });

          void understandAudioWithJarvisAi({
            audioBase64: base64,
            mimeType: resolvedMime || 'audio/webm',
            assistantName: voiceProfile.assistantName,
            greetingPrefix: voiceProfile.greetingPrefix,
            greetingMode: voiceProfile.greetingMode,
            gender: voiceProfile.assistantGender,
            locale: speechLocale,
            depthMode: aiDepthMode,
            persona: aiPersona,
            recentTurns: logs
              .slice(0, 16)
              .reverse()
              .map((l) => ({ utterance: l.utterance, reply: l.replyText })),
            deviceSnapshot: {
              localTime: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
              batteryPercent: hardware.batteryPct,
              lockMode,
              contacts: contacts.map((c) => c.displayName),
              apps: SEED_APPS.map((a) => a.label),
              longTermMemories: memories.slice(0, 20).map((m) => ({ key: m.key, fact: m.fact })),
              monthlyExpensesSummary: formatExpenseSummary(expenses, 'month').spokenReply,
            },
          })
            .then((plan: AiBrainPlan) => {
              setIsThinking(false);
              const heard = plan.heardTranscript || '(Voice Audio Command)';
              setCommandInput(heard);

              // Auto-save learned memories
              for (const autoMem of plan.autoMemories ?? []) {
                const exists = memories.some(
                  (m) => m.key.toLowerCase() === autoMem.key.toLowerCase()
                );
                if (!exists) {
                  handleAddMemory(autoMem.key, autoMem.fact, inferMemoryCategory(autoMem.fact));
                }
              }

              // Execute quick hardware/vault actions returned by Audio Brain
              let nextHw = { ...hardware };
              let hwChanged = false;
              for (const act of plan.actions) {
                if (act.type === 'torch') {
                  nextHw = { ...nextHw, flashlightOn: act.enabled ?? true };
                  hwChanged = true;
                } else if (act.type === 'dnd') {
                  nextHw = { ...nextHw, dndEnabled: act.enabled ?? true };
                  hwChanged = true;
                } else if (act.type === 'brightness') {
                  nextHw = { ...nextHw, brightnessPct: Math.max(10, Math.min(100, act.percent ?? 40)) };
                  hwChanged = true;
                } else if (act.type === 'volume') {
                  nextHw = { ...nextHw, mediaVolumePct: Math.max(0, Math.min(100, act.percent ?? 60)) };
                  hwChanged = true;
                } else if (act.type === 'remember_fact' && (act.message || act.query)) {
                  const fact = (act.message || act.query || '').trim();
                  handleAddMemory(act.label || fact.split(/\s+/).slice(0, 4).join(' '), fact, inferMemoryCategory(fact));
                } else if (act.type === 'schedule_reminder') {
                  handleScheduleSpeakingReminder(
                    act.message || act.label || 'Reminder',
                    computeReminderDueAtMs({
                      delayMinutes: act.delayMinutes,
                      hour24: act.hour24,
                      minute: act.minute,
                    })
                  );
                } else if (act.type === 'log_expense' && Number(act.amount ?? 0) > 0) {
                  const note = act.message || act.label || 'Expense';
                  handleAddExpense(Number(act.amount), inferExpenseCategory(note), note);
                }
              }
              if (hwChanged) setHardware(nextHw);

              const ts = new Date().toTimeString().slice(0, 8);
              setLogs((prev) => [
                {
                  id: `${Date.now()}-aud`,
                  timestamp: ts,
                  utterance: heard,
                  replyText: plan.spokenReply,
                  lockMode,
                  resultKind: 'ConversationSpoken',
                  source: 'gemini',
                  steps: [
                    {
                      stage: 'DirectAudioBrain.Gemini',
                      outcome: 'pass',
                      detail: `Direct HD Audio (${plan.detectedEmotion}) · ${plan.actions.length} action(s)`,
                    },
                  ],
                },
                ...prev.slice(0, 29),
              ]);
              speakFeedback(plan.spokenReply, undefined, plan.voiceStyleHint);
              setActiveOverlay({
                statusLabel: `${plan.statusBadge} · HD Audio`,
                transcript: heard,
                spokenResponse: plan.spokenReply,
                result: null,
                isListening: false,
                quickReplies: plan.quickReplies,
                searchSources: plan.sources,
              });
            })
            .catch((err) => {
              setIsThinking(false);
              setApiError(err instanceof Error ? err.message : 'Studio Audio Brain failed.');
            });
        };
        reader.readAsDataURL(blob);
      };

      setIsStudioMicRecording(true);
      setActiveOverlay({
        statusLabel: 'Studio HD AI Mic OPEN...',
        transcript: 'Boliye — chup hote hi auto-send hoga (ya Stop dabayein)',
        spokenResponse: '',
        result: null,
        isListening: true,
      });
      recorder.start();
    } catch {
      setApiError('Microphone permission required for HD AI Audio Mic.');
      setIsStudioMicRecording(false);
    }
  };

  // Handle tool calls triggered mid-conversation during a Real-Time Gemini 4 Live Voice Call
  const handleRunAgentMissionRef = useRef<((goal: string) => Promise<void>) | null>(null);

  const handleLiveToolCall = useCallback(
    (ev: LiveToolCallEvent) => {
      const args = ev.args;
      if (ev.name === 'save_personal_memory') {
        const key = String(args.key || '').trim();
        const fact = String(args.fact || '').trim();
        if (fact) {
          handleAddMemory(key || fact.split(/\s+/).slice(0, 4).join(' '), fact, inferMemoryCategory(fact));
        }
        return;
      }
      if (ev.name === 'schedule_speaking_reminder') {
        const title = String(args.title || 'Live Reminder').trim();
        const mins = Math.max(1, Number(args.delayMinutes || 5));
        handleScheduleSpeakingReminder(title, computeReminderDueAtMs({ delayMinutes: mins }));
        return;
      }
      if (ev.name === 'log_expense_or_habit') {
        const kind = String(args.kind || 'expense').toLowerCase();
        const label = String(args.label || 'Item').trim();
        if (kind === 'habit') {
          handleCheckHabitToday(label);
        } else {
          const amt = Number(args.amount || 0);
          if (amt > 0) handleAddExpense(amt, inferExpenseCategory(label), label);
        }
        return;
      }
      if (ev.name === 'draft_workspace_action') {
        const actionType =
          String(args.actionType || '') === 'create_calendar_event'
            ? 'create_calendar_event'
            : 'send_gmail';
        const subject = String(args.subject || 'New Action').trim();
        setPendingAgentConfirmation({
          id: `cfm_live_${Date.now()}`,
          actionType,
          title:
            actionType === 'send_gmail'
              ? `Confirm Email: ${subject}`
              : `Confirm Calendar Event: ${subject}`,
          summary:
            actionType === 'send_gmail'
              ? `To: ${String(args.to || '(enter recipient)')}`
              : `Start: ${String(args.startIso || '(confirm time)')}`,
          payload: {
            to: String(args.to || ''),
            subject,
            eventSummary: subject,
            body: String(args.body || ''),
            startIso: String(args.startIso || ''),
            endIso: String(args.endIso || ''),
            location: String(args.location || ''),
          },
        });
        setActiveView('agent');
        return;
      }
      if (ev.name === 'run_agent_mission') {
        const goal = String(args.goal || '').trim();
        if (goal) {
          setActiveView('agent');
          void handleRunAgentMissionRef.current?.(goal);
        }
        return;
      }
      if (ev.name === 'start_deep_research') {
        const topic = String(args.topic || '').trim();
        if (topic) {
          setPendingResearchTopic(topic);
          setActiveView('research');
        }
        return;
      }
      if (ev.name === 'execute_phone_action') {
        const actionType = String(args.actionType || '').toLowerCase();
        const commandText = String(args.command || `${actionType} ${String(args.target || '')}`).trim();
        if (cloudUser && commandText) {
          void queueAndroidDeviceCommand(cloudUser.uid, {
            commandText,
            actionType: actionType || 'general',
            target: String(args.target || args.routine || ''),
            source: 'live_call',
          }).catch(() => {});
        }
        if (actionType === 'torch') {
          setHardware((prev) => ({ ...prev, flashlightOn: args.enabled !== false }));
        } else if (actionType === 'dnd') {
          setHardware((prev) => ({ ...prev, dndEnabled: args.enabled !== false }));
        } else if (actionType === 'brightness') {
          const pct = Math.max(10, Math.min(100, Number(args.valueNumber ?? 35)));
          setHardware((prev) => ({ ...prev, brightnessPct: pct }));
        } else if (actionType === 'volume') {
          const pct = Math.max(0, Math.min(100, Number(args.valueNumber ?? 70)));
          setHardware((prev) => ({ ...prev, mediaVolumePct: pct }));
        } else if (actionType === 'add_note' && args.message) {
          setNotes((prev) => [
            {
              id: `note-${Date.now()}`,
              content: String(args.message),
              category: 'note',
              completed: false,
              createdAt: new Date().toTimeString().slice(0, 5),
            },
            ...prev,
          ]);
        } else if (actionType === 'set_timer') {
          const secs = Math.max(5, Number(args.valueNumber ?? 120));
          setTimers((prev) => [
            {
              id: `timer-${Date.now()}`,
              label: String(args.target || 'Live Timer'),
              totalSeconds: secs,
              remainingSeconds: secs,
              status: 'running',
            },
            ...prev,
          ]);
        } else if (actionType === 'smart_routine') {
          const r = String(args.routine || 'sleep').toLowerCase();
          if (r === 'sleep') {
            setHardware((prev) => ({ ...prev, dndEnabled: true, brightnessPct: 15, flashlightOn: false }));
          } else if (r === 'office') {
            setHardware((prev) => ({ ...prev, dndEnabled: true, ringerMode: 'vibrate' }));
          } else if (r === 'driving') {
            setHardware((prev) => ({ ...prev, drivingModeActive: true, mediaVolumePct: 85 }));
          }
        }
      }
    },
    [cloudUser, handleAddExpense, handleAddMemory, handleCheckHabitToday, handleScheduleSpeakingReminder]
  );

  const handleRefreshWorkspace = useCallback(async () => {
    if (!getWorkspaceAccessToken()) {
      setWorkspaceAccessToken(null);
      return;
    }
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const summary = await fetchWorkspaceSummary();
      setWorkspaceData(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync Google Workspace.';
      setWorkspaceError(msg);
      if (!getWorkspaceAccessToken()) {
        setWorkspaceAccessToken(null);
      }
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  const handleConnectWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const { accessToken } = await connectGoogleWorkspacePopup();
      setWorkspaceAccessToken(accessToken);
      const summary = await fetchWorkspaceSummary();
      setWorkspaceData(summary);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Could not connect Google Workspace.'
      );
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  const handleQueueAndroidCommand = useCallback(
    async (commandText: string, actionType: string, target?: string) => {
      const clean = commandText.trim();
      if (!clean) return;
      if (cloudUser) {
        await queueAndroidDeviceCommand(cloudUser.uid, {
          commandText: clean,
          actionType,
          target,
          source: 'web',
        });
      }
      // Also mirror immediately inside the local simulator state
      void runCommandPipeline(clean);
    },
    [cloudUser, runCommandPipeline]
  );

  const handleRunAgentMission = useCallback(
    async (goal: string) => {
      setAgentBusy(true);
      setAgentError(null);
      try {
        const mission = await runAutonomousAgentMission({
          goal,
          assistantName: voiceProfile.assistantName,
          locale: speechLocale,
          memories: memories.slice(0, 12).map((m) => ({ key: m.key, fact: m.fact })),
          reminders: scheduledReminders
            .slice(0, 8)
            .map((r) => ({ title: r.title, dueAtMs: r.dueAtMs, status: r.status })),
          habits: habits.slice(0, 8).map((h) => ({ name: h.name, streak: h.streak })),
        });
        setActiveAgentMission(mission);
        setPendingAgentConfirmation(mission.pendingConfirmation);

        // Execute safe non-destructive side effects returned by the agent
        for (const eff of mission.clientSideEffects) {
          if (eff.kind === 'schedule_reminder') {
            const title = String(eff.payload.title || 'Agent Reminder').trim();
            const delayMinutes = Math.max(1, Number(eff.payload.delayMinutes || 10));
            handleScheduleSpeakingReminder(title, computeReminderDueAtMs({ delayMinutes }));
          } else if (eff.kind === 'save_memory') {
            const fact = String(eff.payload.fact || eff.payload.title || '').trim();
            const key = String(eff.payload.key || fact.split(/\s+/).slice(0, 3).join(' ')).trim();
            if (fact) handleAddMemory(key, fact, inferMemoryCategory(fact));
          } else if (eff.kind === 'android_command') {
            const cmd = String(eff.payload.command || eff.payload.title || '').trim();
            const actType = String(eff.payload.actionType || 'voice_command');
            if (cmd) {
              if (cloudUser) {
                void queueAndroidDeviceCommand(cloudUser.uid, {
                  commandText: cmd,
                  actionType: actType,
                  target: String(eff.payload.target || ''),
                  source: 'agent',
                }).catch(() => {});
              }
              void runCommandPipeline(cmd);
            }
          } else if (eff.kind === 'start_research') {
            const t = String(eff.payload.topic || eff.payload.title || '').trim();
            if (t) {
              setPendingResearchTopic(t);
              setActiveView('research');
            }
          }
        }

        if (cloudUser) {
          void saveAgentRunToCloud(cloudUser.uid, {
            id: mission.id,
            goal: mission.goal,
            status: mission.status,
            stepCount: mission.steps.length,
            summary: mission.summaryMarkdown.replace(/\*\*/g, '').slice(0, 1000),
            spokenReply: mission.spokenReply,
          }).catch(() => {});
        }

        if (mission.spokenReply) {
          speakFeedback(mission.spokenReply);
        }
      } catch (err) {
        setAgentError(err instanceof Error ? err.message : 'Unable to run autonomous mission.');
      } finally {
        setAgentBusy(false);
      }
    },
    [
      cloudUser,
      habits,
      handleAddMemory,
      handleScheduleSpeakingReminder,
      memories,
      runCommandPipeline,
      scheduledReminders,
      speakFeedback,
      speechLocale,
      voiceProfile.assistantName,
    ]
  );

  useEffect(() => {
    handleRunAgentMissionRef.current = handleRunAgentMission;
  }, [handleRunAgentMission]);

  const handleConfirmAgentAction = useCallback(
    async (editedPayload: Record<string, unknown>) => {
      if (!pendingAgentConfirmation) return;
      setAgentError(null);
      try {
        const res = await confirmAgentAction({
          actionType: pendingAgentConfirmation.actionType,
          payload: editedPayload,
        });
        if (res.dispatchToAndroid) {
          const contact = String(editedPayload.contactTarget || editedPayload.to || '').trim();
          const msgBody = String(editedPayload.body || '').trim();
          const cmdText =
            pendingAgentConfirmation.actionType === 'android_whatsapp'
              ? `WhatsApp ${contact}: ${msgBody}`
              : `Call ${contact}`;
          if (cloudUser) {
            await queueAndroidDeviceCommand(cloudUser.uid, {
              commandText: cmdText,
              actionType: pendingAgentConfirmation.actionType,
              target: contact,
              source: 'agent',
            });
          }
          void runCommandPipeline(cmdText, { confirmed: true });
        }
        if (activeAgentMission && cloudUser) {
          void saveAgentRunToCloud(cloudUser.uid, {
            id: activeAgentMission.id,
            goal: activeAgentMission.goal,
            status: 'completed',
            stepCount: activeAgentMission.steps.length,
            summary: `${activeAgentMission.summaryMarkdown.slice(0, 800)} — Confirmed & executed.`,
            spokenReply: res.spokenReply,
          }).catch(() => {});
        }
        setPendingAgentConfirmation(null);
        if (workspaceAccessToken) {
          void handleRefreshWorkspace();
        }
        speakFeedback(res.spokenReply);
      } catch (err) {
        setAgentError(
          err instanceof Error ? err.message : 'Failed to execute confirmed action.'
        );
      }
    },
    [
      activeAgentMission,
      cloudUser,
      handleRefreshWorkspace,
      pendingAgentConfirmation,
      runCommandPipeline,
      speakFeedback,
      workspaceAccessToken,
    ]
  );

  const handleResearchCompleted = useCallback(
    (job: DeepResearchJob) => {
      if (!cloudUser) return;
      void saveResearchReportToCloud(cloudUser.uid, {
        id: job.id,
        topic: job.topic,
        status: job.status === 'failed' ? 'failed' : 'completed',
        executiveSummary: job.executiveSummary || 'Report completed.',
        reportMarkdown: job.reportMarkdown || job.executiveSummary || 'No content.',
        citationCount: job.citations.length,
      }).catch(() => {});
    },
    [cloudUser]
  );

  const handleRefreshBriefing = useCallback(
    async (city: string) => {
      setBriefingLoading(true);
      setBriefingError(null);
      try {
        const res = await fetchDailyBriefing({
          assistantName: voiceProfile.assistantName,
          userName: cloudUser?.displayName?.split(' ')[0] || 'Boss',
          locale: speechLocale,
          city,
          reminders: scheduledReminders
            .filter((r) => r.status === 'pending')
            .slice(0, 10)
            .map((r) => ({ title: r.title, dueAtMs: r.dueAtMs, status: r.status })),
          habits: habits.slice(0, 8).map((h) => ({ name: h.name, streak: h.streak })),
        });
        setDailyBriefing(res);
      } catch (err) {
        setBriefingError(
          err instanceof Error ? err.message : 'Could not generate daily briefing.'
        );
      } finally {
        setBriefingLoading(false);
      }
    },
    [
      cloudUser?.displayName,
      habits,
      scheduledReminders,
      speechLocale,
      voiceProfile.assistantName,
    ]
  );

  const handleTriggerAssist = () => {
    if (voiceProfile.playWakeChime) {
      playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
    }
    const greetingLine = applyGreetingPrefix('Haan boliye, main kya madad karoon?', voiceProfile, true);
    speakFeedback(greetingLine);
    if (screenState.view !== 'app') {
      setScreenState({ view: 'idle' });
    }
    setActiveOverlay({
      statusLabel:
        lockMode === 'direct_boot'
          ? 'Direct Boot Blocked'
          : lockMode === 'unlocked'
            ? `${voiceProfile.assistantName} Listening`
            : `Keyguard ${voiceProfile.assistantName} Listening`,
      transcript: greetingLine,
      spokenResponse:
        lockMode === 'direct_boot'
          ? 'Direct Boot active: pehle ek baar phone unlock kijiye.'
          : 'Try "Morning briefing sunao", "Unread mails padho", ya "Call Mom".',
      result: null,
      isListening: lockMode !== 'direct_boot',
    });
  };

  const handleUnlockDevice = () => {
    setLockMode('unlocked');
    if (screenState.view === 'unlock_challenge') {
      setScreenState({ view: 'app', app: screenState.pendingApp });
    } else {
      setActiveOverlay(null);
    }
  };

  const handleMediaControlDirect = (action: MediaActionType) => {
    void runCommandPipeline(`Media ${action}`, {
      overrideCommand: { type: 'MediaControl', action },
    });
  };

  const handleInjectInboxItem = (data: {
    channel: Exclude<InboxChannel, 'missed_call'>;
    senderName: string;
    subject: string;
    body: string;
  }) => {
    const newItem: InboxItem = {
      id: `msg-${Date.now()}`,
      channel: data.channel,
      senderName: data.senderName,
      senderAddress:
        data.channel === 'gmail'
          ? `${data.senderName.toLowerCase().replace(/\s+/g, '.')}@mail.com`
          : '+91 98100 00123',
      subject: data.subject || undefined,
      body: data.body,
      timestamp: new Date().toTimeString().slice(0, 5),
      unread: true,
      supportsInlineReply: true,
      replies: [],
    };
    setInbox((prev) => [newItem, ...prev]);
    setLatestNotificationToast(newItem);
  };

  const handleTogglePermission = (key: PermissionKey) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAddContact = (displayName: string, phoneNumber: string, hasWhatsApp: boolean) => {
    const digits = phoneNumber.replace(/\D/g, '');
    const record: ContactRecord = {
      id: `c-${Date.now()}`,
      displayName,
      phoneNumber,
      e164Digits: digits.length === 10 ? `91${digits}` : digits,
      email: `${displayName.toLowerCase().replace(/\s+/g, '.')}@mail.com`,
      hasWhatsApp,
      relation: 'Custom',
    };
    setContacts((prev) => [record, ...prev]);
  };

  const handleSaveCustomRule = useCallback((rule: CustomVoiceRule) => {
    setCustomRules((prev) => {
      const idx = prev.findIndex((r) => r.id === rule.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = rule;
        return next;
      }
      return [rule, ...prev];
    });
  }, []);

  const handleToggleCustomRule = useCallback((id: string) => {
    setCustomRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  }, []);

  const handleDeleteCustomRule = useCallback((id: string) => {
    setCustomRules((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleRestoreStarterRules = useCallback(() => {
    setCustomRules(SEED_CUSTOM_RULES);
  }, []);

  const handleImportCustomRules = useCallback((imported: CustomVoiceRule[]) => {
    setCustomRules((prev) => {
      const merged = new Map<string, CustomVoiceRule>();
      for (const rule of imported) {
        merged.set(rule.id, rule);
      }
      for (const existing of prev) {
        if (!merged.has(existing.id)) {
          merged.set(existing.id, existing);
        }
      }
      return Array.from(merged.values());
    });
  }, []);

  const clearUpdateTimers = useCallback(() => {
    updateTimersRef.current.forEach((id) => window.clearTimeout(id));
    updateTimersRef.current = [];
  }, []);

  const handleUpdateConfig = useCallback((patch: Partial<AutoUpdateConfig>) => {
    setUpdateConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSimulateGitPush = useCallback(
    (commitMessage: string) => {
      clearUpdateTimers();
      setUpdatePhase('building_ci');
      setCiStageIndex(0);
      setUpdateDownloadProgress(0);

      const baseCode = Math.max(
        installedVersion.versionCode,
        latestRelease?.versionCode ?? installedVersion.versionCode
      );
      const nextRelease = buildNextSimulatedRelease(baseCode, commitMessage, updateConfig);

      const schedule = (ms: number, fn: () => void) => {
        const id = window.setTimeout(fn, ms);
        updateTimersRef.current.push(id);
      };

      schedule(350, () => setCiStageIndex(1));
      schedule(750, () => setCiStageIndex(2));
      schedule(1150, () => setCiStageIndex(3));
      schedule(1500, () => {
        setCiStageIndex(4);
        setLatestRelease(nextRelease);
        setUpdatePhase('update_available');
        if (voiceProfile.playSuccessChime) {
          playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
        }
        const announce = applyGreetingPrefix(
          `New update ${nextRelease.tagName} build ho kar aa gaya hai. Aap phone screen se direct install kar sakte hain.`,
          voiceProfile,
          true
        );
        speakFeedback(announce);
      });
    },
    [
      clearUpdateTimers,
      installedVersion.versionCode,
      latestRelease?.versionCode,
      speakFeedback,
      updateConfig,
      voiceProfile,
    ]
  );

  const handleStartInstallUpdate = useCallback(() => {
    if (!latestRelease) return;
    clearUpdateTimers();
    setUpdatePhase('downloading');
    setUpdateDownloadProgress(18);

    const schedule = (ms: number, fn: () => void) => {
      const id = window.setTimeout(fn, ms);
      updateTimersRef.current.push(id);
    };

    schedule(300, () => setUpdateDownloadProgress(56));
    schedule(600, () => setUpdateDownloadProgress(94));
    schedule(850, () => {
      setUpdateDownloadProgress(100);
      setUpdatePhase(updateConfig.verifySha256 ? 'verifying_sha256' : 'installing');
    });
    schedule(1200, () => {
      setUpdatePhase('installing');
    });
    schedule(1600, () => {
      const nowTime = new Date().toTimeString().slice(0, 5);
      setInstalledVersion({
        versionCode: latestRelease.versionCode,
        versionName: latestRelease.versionName,
        installedAt: `Updated in-app at ${nowTime}`,
      });
      setUpdatePhase('installed');
      if (voiceProfile.playSuccessChime) {
        playAssistantChime('success', voiceProfile.soundTheme, voiceProfile.speechVolume);
      }
      const doneMsg = applyGreetingPrefix(
        `New version ${latestRelease.tagName} install ho gaya hai.`,
        voiceProfile,
        false
      );
      speakFeedback(doneMsg);
    });
  }, [clearUpdateTimers, latestRelease, speakFeedback, updateConfig.verifySha256, voiceProfile]);

  const handleGrantUnknownSourcesAndInstall = useCallback(() => {
    setUpdateConfig((prev) => ({ ...prev, allowUnknownSources: true }));
    handleStartInstallUpdate();
  }, [handleStartInstallUpdate]);

  const handleCheckForUpdate = useCallback(() => {
    if (isUpdateAvailable(installedVersion, latestRelease)) {
      setUpdatePhase('update_available');
      const msg = applyGreetingPrefix(
        `New update ${latestRelease?.tagName} available hai, phone screen par install option khul gaya hai.`,
        voiceProfile,
        false
      );
      speakFeedback(msg);
    } else {
      const msg = applyGreetingPrefix(
        `Aapka app latest version v${installedVersion.versionName} par up to date hai.`,
        voiceProfile,
        false
      );
      speakFeedback(msg);
      setActiveOverlay({
        statusLabel: 'App Up To Date',
        transcript: 'Check for Update',
        spokenResponse: msg,
        result: null,
        isListening: false,
      });
    }
  }, [installedVersion, latestRelease, speakFeedback, voiceProfile]);

  const handleDownloadProjectZip = () => {
    const archiveBytes = buildZipArchive(
      androidProjectFiles.map((file) => ({
        path: file.path,
        content: file.content,
      }))
    );
    const buffer = archiveBytes.buffer.slice(
      archiveBytes.byteOffset,
      archiveBytes.byteOffset + archiveBytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'VoiceAssistJarvis-Android-Kotlin.zip';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleSimulatePreset = (utterance: string, targetLockMode: DeviceLockMode) => {
    setActiveView('simulator');
    setLockMode(targetLockMode);
    setScreenState({ view: 'idle' });
    setPendingConfirmCommand(null);
    setCommandInput(utterance);
    void runCommandPipeline(utterance, { overrideLockMode: targetLockMode });
  };

  const primaryNavItems: { id: WorkspaceView; label: string; mobileLabel: string; icon: typeof PhoneCall }[] = [
    { id: 'live', label: 'Live Call', mobileLabel: 'Live', icon: PhoneCall },
    { id: 'agent', label: 'Agent', mobileLabel: 'Agent', icon: Bot },
    { id: 'research', label: 'Research', mobileLabel: 'Research', icon: BookOpen },
    { id: 'briefing', label: 'Briefing', mobileLabel: 'Briefing', icon: Sun },
    { id: 'workspace', label: 'Workspace', mobileLabel: 'Workspace', icon: Briefcase },
  ];

  const androidToolTabs: { id: WorkspaceView; label: string; icon: typeof Smartphone }[] = [
    { id: 'simulator', label: 'Phone Simulator', icon: Smartphone },
    { id: 'suite', label: 'Vault & Vision', icon: Sparkles },
    { id: 'source', label: 'Android APK Code', icon: Code2 },
    { id: 'matrix', label: 'Lock-Screen Rules', icon: Lock },
    { id: 'permissions', label: 'Setup Guide', icon: ShieldCheck },
  ];

  const isInAndroidTools =
    activeView === 'simulator' ||
    activeView === 'suite' ||
    activeView === 'source' ||
    activeView === 'matrix' ||
    activeView === 'permissions';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen flex-col">
        {/* Clean 3-Zone Top Bar Contract (Brand | 5 Single-Line Nav Links | 1 Primary Account Action) */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setActiveView('live')}
              className="flex shrink-0 items-center gap-2 font-display text-base font-bold tracking-tight text-slate-950 whitespace-nowrap"
            >
              <span>{voiceProfile.assistantName}</span>
            </button>

            <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
              {primaryNavItems.map((item) => {
                const isActive =
                  activeView === item.id || (item.id === 'workspace' && isInAndroidTools);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveView(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`whitespace-nowrap py-1 text-sm font-medium transition-colors ${
                      isActive
                        ? 'text-emerald-800'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2.5">
              {cloudUser ? (
                <button
                  type="button"
                  onClick={() => setActiveView('workspace')}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 whitespace-nowrap transition hover:bg-slate-50"
                >
                  <Cloud className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{workspaceAccessToken ? 'Workspace Synced' : 'Account Synced'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConnectWorkspace()}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-emerald-800 px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition hover:bg-emerald-900"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  <span>Sign In</span>
                </button>
              )}
            </div>
          </div>

          {/* Secondary Sub-Bar shown ONLY inside Android APK & Simulator Tools */}
          {isInAndroidTools && (
            <div className="border-t border-slate-100 bg-slate-50/90">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveView('workspace')}
                    className="mr-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-950"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Workspace
                  </button>
                  {androidToolTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeView === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveView(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                          active
                            ? 'bg-white text-emerald-900 shadow-xs ring-1 ring-slate-200'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleDownloadProjectZip}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Android APK Project
                </button>
              </div>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-10 lg:px-8">
            {activeView === 'simulator' && (
              <SimulatorWorkspace
                brainMode={brainMode}
                onBrainModeChange={setBrainMode}
                aiDepthMode={aiDepthMode}
                onAiDepthModeChange={setAiDepthMode}
                aiPersona={aiPersona}
                onAiPersonaChange={setAiPersona}
                expressiveVoiceEnabled={expressiveVoiceEnabled}
                onToggleExpressiveVoice={() => setExpressiveVoiceEnabled((v) => !v)}
                isStudioMicRecording={isStudioMicRecording}
                onToggleStudioMic={() => void handleToggleStudioMic()}
                onOpenLiveCall={() => setActiveView('live')}
                speechLocale={speechLocale}
                onSpeechLocaleChange={setSpeechLocale}
                isThinking={isThinking}
                apiError={apiError}
                onDismissApiError={() => setApiError(null)}
                lockMode={lockMode}
                onLockModeChange={(mode) => {
                  setLockMode(mode);
                  setScreenState({ view: 'idle' });
                  setActiveOverlay(null);
                  setPendingConfirmCommand(null);
                }}
                allowLockedCalls={allowLockedCalls}
                onToggleLockedCalls={() => setAllowLockedCalls((v) => !v)}
                allowLockedSms={allowLockedSms}
                onToggleLockedSms={() => setAllowLockedSms((v) => !v)}
                allowLockedNotifications={allowLockedNotifications}
                onToggleLockedNotifications={() => setAllowLockedNotifications((v) => !v)}
                permissions={permissions}
                onTogglePermission={handleTogglePermission}
                ttsEnabled={ttsEnabled}
                onToggleTts={() => setTtsEnabled((v) => !v)}
                commandInput={commandInput}
                onCommandInputChange={setCommandInput}
                onSubmitCommand={(utterance) => void runCommandPipeline(utterance)}
                isListeningMic={isListeningMic}
                micSupported={micSupported}
                onToggleMic={handleToggleMic}
                screenState={screenState}
                latestNotificationToast={latestNotificationToast}
                activeOverlay={activeOverlay}
                wakeWordEnabled={wakeWordEnabled}
                onToggleWakeWord={() => setWakeWordEnabled((v) => !v)}
                simConfig={simConfig}
                onUpdateSimConfig={(patch) => setSimConfig((prev) => ({ ...prev, ...patch }))}
                onQuickReplySelect={(reply) => {
                  setCommandInput(reply);
                  void runCommandPipeline(reply);
                }}
                onTriggerAssist={handleTriggerAssist}
                onDismissOverlay={() => {
                  if (isListeningMic) {
                    recognitionRef.current?.stop();
                    setIsListeningMic(false);
                  }
                  setActiveOverlay(null);
                  setPendingConfirmCommand(null);
                  setPendingPrompt(null);
                }}
                onConfirmAction={() => {
                  if (pendingConfirmCommand) {
                    const cmd = pendingConfirmCommand;
                    setPendingConfirmCommand(null);
                    void runCommandPipeline('Yes / Haan (Confirmed)', {
                      confirmed: true,
                      overrideCommand: cmd,
                    });
                  }
                }}
                onCancelAction={() => {
                  setPendingConfirmCommand(null);
                  setActiveOverlay(null);
                }}
                onUnlockDevice={handleUnlockDevice}
                onEndCall={() => setScreenState({ view: 'idle' })}
                onSendWhatsAppManual={() => {
                  if (screenState.view === 'whatsapp') {
                    setScreenState({ ...screenState, sent: true, autoSent: false });
                  }
                }}
                onReturnIdle={() => setScreenState({ view: 'idle' })}
                onOpenAppDirect={(app: InstalledAppRecord) =>
                  setScreenState({ view: 'app', app })
                }
                logs={logs}
                onClearLogs={() => setLogs([])}
                contacts={contacts}
                onAddContact={handleAddContact}
                installedApps={SEED_APPS}
                inbox={inbox}
                onInjectInboxItem={handleInjectInboxItem}
                onMarkInboxRead={(id) =>
                  setInbox((prev) => prev.map((m) => (m.id === id ? { ...m, unread: false } : m)))
                }
                alarms={alarms}
                onToggleAlarm={(id) =>
                  setAlarms((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a))
                  )
                }
                reminders={reminders}
                onToggleReminder={(id) =>
                  setReminders((prev) =>
                    prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
                  )
                }
                mediaState={mediaState}
                onMediaControl={handleMediaControlDirect}
                voiceProfile={voiceProfile}
                onUpdateVoiceProfile={updateVoiceProfile}
                availableVoices={availableVoices}
                onTestVoice={handleTestVoice}
                isSynthesizingVoice={isSynthesizingVoice}
                updateConfig={updateConfig}
                onUpdateConfig={handleUpdateConfig}
                installedVersion={installedVersion}
                latestRelease={latestRelease}
                updatePhase={updatePhase}
                ciStageIndex={ciStageIndex}
                updateDownloadProgress={updateDownloadProgress}
                onSimulateGitPush={handleSimulateGitPush}
                onCheckForUpdate={handleCheckForUpdate}
                onStartInstallUpdate={handleStartInstallUpdate}
                onGrantUnknownSourcesAndInstall={handleGrantUnknownSourcesAndInstall}
                onDismissUpdatePrompt={() => setUpdatePhase('idle')}
                onOpenKotlinUpdaterCode={() => setActiveView('source')}
                customRules={customRules}
                onSaveCustomRule={handleSaveCustomRule}
                onToggleCustomRule={handleToggleCustomRule}
                onDeleteCustomRule={handleDeleteCustomRule}
                onRestoreStarterRules={handleRestoreStarterRules}
                onImportCustomRules={handleImportCustomRules}
                hardware={hardware}
                onUpdateHardware={(patch) => setHardware((prev) => ({ ...prev, ...patch }))}
                onSimulateDrivingIncoming={handleSimulateDrivingIncoming}
                routines={routines}
                onRunRoutine={(routine) => handleRunRoutineDirect(routine)}
                onToggleRoutine={(id) =>
                  setRoutines((prev) =>
                    prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
                  )
                }
                onAddRoutine={(routine) => setRoutines((prev) => [routine, ...prev])}
                onDeleteRoutine={(id) =>
                  setRoutines((prev) => prev.filter((r) => r.id !== id))
                }
                notes={notes}
                timers={timers}
                calendarEvents={calendarEvents}
                onAddNote={(content: string, category: NoteCategory) =>
                  setNotes((prev) => [
                    {
                      id: `note-${Date.now()}`,
                      content,
                      category,
                      completed: false,
                      createdAt: new Date().toTimeString().slice(0, 5),
                    },
                    ...prev,
                  ])
                }
                onToggleNote={(id) =>
                  setNotes((prev) =>
                    prev.map((n) => (n.id === id ? { ...n, completed: !n.completed } : n))
                  )
                }
                onDeleteNote={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
                onReadShoppingListVoice={() => {
                  const cmd = 'Shopping list padho';
                  setCommandInput(cmd);
                  void runCommandPipeline(cmd);
                }}
                onStartTimer={(seconds, label) => {
                  const timer: CountdownTimer = {
                    id: `timer-${Date.now()}`,
                    label,
                    totalSeconds: seconds,
                    remainingSeconds: seconds,
                    status: 'running',
                  };
                  setTimers((prev) => [timer, ...prev]);
                  speakFeedback(`${label} start kar diya hai.`);
                }}
                onToggleTimer={(id) =>
                  setTimers((prev) =>
                    prev.map((t) =>
                      t.id === id
                        ? { ...t, status: t.status === 'running' ? 'paused' : 'running' }
                        : t
                    )
                  )
                }
                onResetTimer={(id) =>
                  setTimers((prev) =>
                    prev.map((t) =>
                      t.id === id
                        ? { ...t, remainingSeconds: t.totalSeconds, status: 'paused' }
                        : t
                    )
                  )
                }
                onDeleteTimer={(id) => setTimers((prev) => prev.filter((t) => t.id !== id))}
                onAddCalendarEvent={(title, dateLabel, timeLabel, location) =>
                  setCalendarEvents((prev) => [
                    {
                      id: `cal-${Date.now()}`,
                      title,
                      dateLabel,
                      timeLabel,
                      location: location || undefined,
                    },
                    ...prev,
                  ])
                }
                onDeleteCalendarEvent={(id) =>
                  setCalendarEvents((prev) => prev.filter((ev) => ev.id !== id))
                }
                onFlipVideoCamera={handleFlipVideoCamera}
                onStopVideoRecord={() => {
                  handleStopVideoRecord('Stop & Save Video');
                }}
              />
            )}

            {activeView === 'live' && (
              <LiveVoiceCallStudio
                assistantName={voiceProfile.assistantName}
                assistantGender={voiceProfile.assistantGender}
                greetingPrefix={voiceProfile.greetingPrefix}
                speechLocale={speechLocale}
                defaultVoiceName={
                  resolveRealisticVoicePreset(
                    voiceProfile.assistantGender,
                    voiceProfile.neuralVoicePresetId
                  ).geminiVoice
                }
                persona={aiPersona}
                onChangePersona={setAiPersona}
                memories={memories}
                workspaceAccessToken={workspaceAccessToken}
                onConnectWorkspace={handleConnectWorkspace}
                onLiveToolCall={handleLiveToolCall}
              />
            )}

            {activeView === 'agent' && (
              <AgentMissionPanel
                assistantName={voiceProfile.assistantName}
                workspaceConnected={Boolean(workspaceAccessToken)}
                isRunning={agentBusy}
                activeMission={activeAgentMission}
                pendingConfirmation={pendingAgentConfirmation}
                syncedRuns={syncedAgentRuns}
                errorMessage={agentError}
                onRunMission={handleRunAgentMission}
                onConfirmAction={handleConfirmAgentAction}
                onCancelConfirmation={() => setPendingAgentConfirmation(null)}
                onSpeakText={speakFeedback}
                onConnectWorkspace={handleConnectWorkspace}
              />
            )}

            {activeView === 'research' && (
              <DeepResearchPanel
                speechLocale={speechLocale}
                savedReports={syncedResearchReports}
                initialTopic={pendingResearchTopic}
                onConsumeInitialTopic={() => setPendingResearchTopic('')}
                onReportCompleted={handleResearchCompleted}
                onSpeakText={speakFeedback}
              />
            )}

            {activeView === 'briefing' && (
              <DailyBriefingPanel
                assistantName={voiceProfile.assistantName}
                workspaceConnected={Boolean(workspaceAccessToken)}
                briefing={dailyBriefing}
                briefingLoading={briefingLoading}
                briefingError={briefingError}
                reminders={scheduledReminders}
                habits={habits}
                onRefreshBriefing={handleRefreshBriefing}
                onSpeakBriefing={speakFeedback}
                onAddReminder={(title, mins) =>
                  handleScheduleSpeakingReminder(title, computeReminderDueAtMs({ delayMinutes: mins }))
                }
                onCompleteReminder={handleCompleteScheduledReminder}
                onCheckInHabit={(id) => {
                  const found = habits.find((h) => h.id === id);
                  if (found) handleCheckHabitToday(found.name);
                }}
                onConnectWorkspace={handleConnectWorkspace}
              />
            )}

            {activeView === 'workspace' && (
              <WorkspaceAndroidPanel
                workspaceConnected={Boolean(workspaceAccessToken)}
                workspaceLoading={workspaceLoading}
                workspaceError={workspaceError}
                workspaceData={workspaceData}
                deviceCommands={syncedDeviceCommands}
                isSignedIn={Boolean(cloudUser)}
                onConnectWorkspace={handleConnectWorkspace}
                onRefreshWorkspace={handleRefreshWorkspace}
                onRequestConfirmation={(confirmation) => {
                  setPendingAgentConfirmation(confirmation);
                  setActiveView('agent');
                }}
                onQueueAndroidCommand={handleQueueAndroidCommand}
                onOpenAndroidTools={() => setActiveView('simulator')}
              />
            )}

            {activeView === 'suite' && (
              <SuperAssistantSuite
                initialTab={suiteInitialTab}
                initialVisionPrompt={suiteVisionPrompt}
                initialTranslateText={suiteTranslateText}
                initialTranslateLang={suiteTranslateLang}
                assistantName={voiceProfile.assistantName}
                speechLocale={speechLocale}
                cloudUser={cloudUser}
                cloudSyncBusy={cloudSyncBusy}
                cloudError={cloudError}
                onSignInGoogle={() => void handleSignInGoogle()}
                onSignOutGoogle={() => {
                  clearWorkspaceAccessToken();
                  setWorkspaceAccessToken(null);
                  setWorkspaceData(null);
                  void handleSignOutGoogle();
                }}
                onPushLocalToCloud={() => void handlePushLocalToCloud()}
                memories={memories}
                onAddMemory={handleAddMemory}
                onDeleteMemory={handleDeleteMemory}
                expenses={expenses}
                onAddExpense={handleAddExpense}
                onDeleteExpense={handleDeleteExpense}
                habits={habits}
                onAddHabit={handleAddHabit}
                onCheckHabitToday={handleCheckHabitToday}
                onDeleteHabit={handleDeleteHabit}
                scheduledReminders={scheduledReminders}
                onScheduleReminder={handleScheduleSpeakingReminder}
                onCompleteReminder={handleCompleteScheduledReminder}
                onDeleteReminder={handleDeleteScheduledReminder}
                pendingDraft={pendingDraft}
                onConfirmDraft={handleConfirmPendingDraft}
                onCancelDraft={() => setPendingDraft(null)}
                onSpeakText={speakFeedback}
              />
            )}

            {activeView === 'source' && (
              <KotlinSourceExplorer
                files={androidProjectFiles}
                onDownloadZip={handleDownloadProjectZip}
              />
            )}

            {activeView === 'matrix' && (
              <LockMatrixView onSimulatePreset={handleSimulatePreset} />
            )}

            {activeView === 'permissions' && (
              <PermissionsGuideView
                permissions={permissions}
                onTogglePermission={handleTogglePermission}
                onResetPermissions={() => setPermissions({ ...DEFAULT_PERMISSIONS })}
              />
            )}
          </main>

        {/* Mobile Thumb-Zone Fixed Bottom Tab Bar (44px+ hitboxes, ≤15% sticky height) */}
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 items-center border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
        >
          {primaryNavItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeView === item.id || (item.id === 'workspace' && isInAndroidTools);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  isActive ? 'text-emerald-800' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
