import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Download, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { buildAndroidProjectFiles } from './data/androidProjectFiles';
import { dispatchVoiceCommand } from './engine/commandDispatcher';
import { parseVoiceCommand } from './engine/commandParser';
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
import { converseWithJarvis } from './services/jarvisApi';
import { captureMicrophoneVoiceVector, playAssistantChime } from './services/soundEffects';
import { buildZipArchive } from './utils/zipBuilder';
import { KotlinSourceExplorer } from './components/KotlinSourceExplorer';
import { LockMatrixView } from './components/LockMatrixView';
import { PermissionsGuideView } from './components/PermissionsGuideView';
import type { PhoneScreenState } from './components/PhoneEmulator';
import {
  SimulatorWorkspace,
  type AssistantBrainMode,
  type SpeechLocale,
} from './components/SimulatorWorkspace';

type WorkspaceView = 'simulator' | 'source' | 'matrix' | 'permissions';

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
};

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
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
  const [activeView, setActiveView] = useState<WorkspaceView>('simulator');
  const [brainMode, setBrainMode] = useState<AssistantBrainMode>('gemini');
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
  const [updatePhase, setUpdatePhase] = useState<UpdateInstallPhase>('idle');
  const [ciStageIndex, setCiStageIndex] = useState(0);
  const [updateDownloadProgress, setUpdateDownloadProgress] = useState(0);
  const updateTimersRef = useRef<number[]>([]);

  const androidProjectFiles = useMemo(
    () => buildAndroidProjectFiles(updateConfig),
    [updateConfig]
  );

  const [commandInput, setCommandInput] = useState('Jarvis, morning briefing sunao');
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [pendingConfirmCommand, setPendingConfirmCommand] = useState<VoiceCommand | null>(null);
  const [latestNotificationToast, setLatestNotificationToast] = useState<InboxItem | null>(null);
  const [screenState, setScreenState] = useState<PhoneScreenState>({ view: 'idle' });
  const [activeOverlay, setActiveOverlay] = useState<{
    statusLabel: string;
    transcript: string;
    spokenResponse: string;
    result: ActionResult | null;
    isListening: boolean;
    isThinking?: boolean;
  } | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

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
  ]);

  useEffect(() => {
    return () => {
      updateTimersRef.current.forEach((id) => window.clearTimeout(id));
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

  const speakFeedback = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = speechLocale;
        utterance.rate = voiceProfile.speechRate;
        utterance.volume = voiceProfile.speechVolume;
        utterance.pitch = voiceProfile.assistantGender === 'male' ? 0.92 : 1.12;

        const chosen = pickBestBrowserVoice(
          availableVoices.length > 0 ? availableVoices : window.speechSynthesis.getVoices(),
          voiceProfile.assistantGender,
          speechLocale,
          voiceProfile.preferredVoiceUri
        );
        if (chosen) {
          utterance.voice = chosen;
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS failures in headless Chromium
      }
    },
    [availableVoices, speechLocale, ttsEnabled, voiceProfile]
  );

  const handleTestVoice = useCallback(() => {
    if (voiceProfile.playWakeChime) {
      playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
    }
    const sampleLine = applyGreetingPrefix(
      `Main ${voiceProfile.assistantName} hoon. Bataiye kya kaam karna hai?`,
      voiceProfile,
      true
    );
    speakFeedback(sampleLine);
    setActiveOverlay({
      statusLabel: `${voiceProfile.assistantName} · ${voiceProfile.assistantGender === 'male' ? 'Male' : 'Female'} Voice Test`,
      transcript: 'Voice & Greeting Preview',
      spokenResponse: sampleLine,
      result: null,
      isListening: false,
    });
  }, [speakFeedback, voiceProfile]);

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

      // Check user-defined custom Hinglish/English voice trigger rules before standard routing
      const customMatch = matchCustomVoiceRule(utterance, customRules);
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

      if (brainMode === 'local' || opts?.forceLocal) {
        const result = dispatchVoiceCommand(
          localQuickParse,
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

      // Gemini AI conversational NLU via server-side Express proxy
      setIsThinking(true);
      setActiveOverlay({
        statusLabel: `${voiceProfile.assistantName} Thinking...`,
        transcript: utterance,
        spokenResponse: 'Processing your Hinglish/English request...',
        result: null,
        isListening: false,
        isThinking: true,
      });

      try {
        const aiRes = await converseWithJarvis({
          utterance,
          lockMode: effectiveLockMode,
          hasPendingConfirmation: Boolean(pendingConfirmCommand),
          greetingPrefix: voiceProfile.greetingPrefix,
          greetingMode: voiceProfile.greetingMode,
          assistantName: voiceProfile.assistantName,
          assistantGender: voiceProfile.assistantGender,
          recentTurns: logs.slice(0, 4).map((l) => ({
            utterance: l.utterance,
            reply: l.replyText,
          })),
          snapshot,
        });

        setIsThinking(false);

        if (pendingConfirmCommand && aiRes.command.type === 'ConfirmAction') {
          const target = pendingConfirmCommand;
          setPendingConfirmCommand(null);
          const confirmedRes = dispatchVoiceCommand(
            target,
            {
              lockMode: effectiveLockMode,
              allowLockedCalls,
              allowLockedSms,
              allowLockedNotifications,
              isConfirmed: true,
              permissions,
            },
            snapshot,
            aiRes.spokenReply
          );
          applyDispatchedResult(
            utterance,
            attachSpeakerStep(confirmedRes),
            effectiveLockMode,
            'gemini'
          );
          return;
        }

        const result = dispatchVoiceCommand(
          aiRes.command,
          {
            lockMode: effectiveLockMode,
            allowLockedCalls,
            allowLockedSms,
            allowLockedNotifications,
            isConfirmed: Boolean(opts?.confirmed),
            permissions,
          },
          snapshot,
          aiRes.spokenReply
        );
        applyDispatchedResult(utterance, attachSpeakerStep(result), effectiveLockMode, 'gemini');
      } catch (err) {
        setIsThinking(false);
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach Gemini assistant service.';
        setApiError(msg);
        setActiveOverlay({
          statusLabel: 'Gemini API Error',
          transcript: utterance,
          spokenResponse: msg,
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
      contacts,
      customRules,
      inbox,
      lockMode,
      logs,
      mediaState,
      pendingConfirmCommand,
      permissions,
      reminders,
      speakFeedback,
      voiceProfile,
    ]
  );

  const handleToggleMic = () => {
    if (!SpeechRecognitionCtor) return;
    if (isListeningMic) {
      recognitionRef.current?.stop();
      setIsListeningMic(false);
      return;
    }

    const Ctor = SpeechRecognitionCtor as new () => BrowserSpeechRecognition;
    const recognition = new Ctor();
    recognition.lang = speechLocale;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    const liveVectorPromise: Promise<number[] | null> =
      voiceProfile.ownerVoiceLockEnabled &&
      voiceProfile.ownerVoiceprint &&
      voiceProfile.simulatedSpeaker === 'owner'
        ? captureMicrophoneVoiceVector(1400).catch(() => null)
        : Promise.resolve(null);

    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      setIsListeningMic(false);
      if (transcript) {
        setCommandInput(transcript);
        void liveVectorPromise.then((liveVoiceVector) =>
          runCommandPipeline(transcript, { liveVoiceVector })
        );
      }
    };
    recognition.onerror = () => setIsListeningMic(false);
    recognition.onend = () => setIsListeningMic(false);

    if (voiceProfile.playWakeChime) {
      playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
    }

    recognitionRef.current = recognition;
    setIsListeningMic(true);
    setActiveOverlay({
      statusLabel: `Listening (${speechLocale})...`,
      transcript: `Boliye — ${voiceProfile.assistantName} sun raha hai`,
      spokenResponse: '',
      result: null,
      isListening: true,
    });
    recognition.start();
  };

  const handleTriggerAssist = () => {
    if (voiceProfile.playWakeChime) {
      playAssistantChime('wake', voiceProfile.soundTheme, voiceProfile.speechVolume);
    }
    const greetingLine = applyGreetingPrefix('Haan boliye, main kya madad karoon?', voiceProfile, true);
    speakFeedback(greetingLine);
    setScreenState({ view: 'idle' });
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

  const navItems: { id: WorkspaceView; label: string; icon: typeof Smartphone }[] = [
    { id: 'simulator', label: 'Live Simulator', icon: Smartphone },
    { id: 'source', label: 'Kotlin Source', icon: Code2 },
    { id: 'matrix', label: 'Lock-Screen Matrix', icon: Lock },
    { id: 'permissions', label: 'Permissions & Guide', icon: ShieldCheck },
  ];

  const activeNavTitle = navItems.find((item) => item.id === activeView)?.label ?? 'Live Simulator';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col md:flex-row">
        {/* Desktop Sidebar Navigation (240px) */}
        <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
          <div className="border-b border-slate-200 px-6 py-5">
            <span className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap">
              VoiceAssist Studio
            </span>
          </div>

          <nav aria-label="Workspace sections" className="flex-1 space-y-1 p-3">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
            <p className="font-medium text-slate-800">Android Jarvis Stack</p>
            <p className="mt-1 leading-relaxed">
              Kotlin · VoiceInteractionService · NotificationListenerService · RemoteInput · Gemini
            </p>
          </div>
        </aside>

        {/* Main Workspace Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-display font-semibold text-slate-950 md:hidden whitespace-nowrap">
                VoiceAssist Studio
              </span>
              <span className="hidden text-slate-400 md:inline">Jarvis Mobile Workbench</span>
              <span className="hidden text-slate-300 md:inline" aria-hidden="true">
                /
              </span>
              <h1 className="hidden truncate font-display text-sm font-semibold text-slate-900 md:block">
                {activeNavTitle}
              </h1>
            </div>

            <button
              type="button"
              onClick={handleDownloadProjectZip}
              className="flex items-center gap-2 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">Export ZIP</span>
              <span className="hidden sm:inline">Download Android Project</span>
            </button>
          </header>

          {/* Mobile Section Navigation */}
          <nav
            aria-label="Mobile workspace sections"
            className="grid grid-cols-4 gap-1 border-b border-slate-200 bg-white px-3 py-2 md:hidden"
          >
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              const mobileLabel =
                item.id === 'simulator'
                  ? 'Simulator'
                  : item.id === 'source'
                    ? 'Source'
                    : item.id === 'matrix'
                      ? 'Lock Matrix'
                      : 'Permissions';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`truncate rounded-md px-2 py-2 text-center text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {mobileLabel}
                </button>
              );
            })}
          </nav>

          <main className="flex-1 p-4 sm:p-6 lg:p-8">
            {activeView === 'simulator' && (
              <SimulatorWorkspace
                brainMode={brainMode}
                onBrainModeChange={setBrainMode}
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
                onTriggerAssist={handleTriggerAssist}
                onDismissOverlay={() => {
                  if (isListeningMic) {
                    recognitionRef.current?.stop();
                    setIsListeningMic(false);
                  }
                  setActiveOverlay(null);
                  setPendingConfirmCommand(null);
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
        </div>
      </div>
    </div>
  );
}
