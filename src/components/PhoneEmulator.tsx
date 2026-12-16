import {
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Music,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import type {
  InstalledAppVersion,
  ReleaseManifest,
  UpdateInstallPhase,
} from '../engine/updateManager';
import type {
  ActionResult,
  BriefingSummary,
  ContactRecord,
  DeviceLockMode,
  InboxItem,
  InstalledAppRecord,
  MediaActionType,
  MediaPlayerState,
} from '../engine/types';
import {
  formatSecondsClock,
  type CountdownTimer,
  type DeviceHardwareState,
} from '../engine/assistantPowerSuite';
import type { GroundedSearchSource } from '../services/jarvisApi';
import { VoiceWaveform } from './VoiceWaveform';

export type PhoneScreenState =
  | { view: 'idle' }
  | { view: 'incall'; contact: ContactRecord; overKeyguard: boolean; simLabel?: string }
  | {
      view: 'whatsapp';
      contact: ContactRecord;
      draftText: string;
      deepLinkUri: string;
      sent: boolean;
      autoSent: boolean;
    }
  | { view: 'app'; app: InstalledAppRecord }
  | { view: 'unlock_challenge'; pendingApp: InstalledAppRecord }
  | { view: 'inbox'; title: string; items: InboxItem[] }
  | { view: 'briefing'; briefing: BriefingSummary }
  | { view: 'navigation'; destination: string; mapsUrl: string }
  | {
      view: 'video_record';
      startedAt: string;
      useFrontCamera: boolean;
      elapsedSeconds: number;
      savedClipsCount: number;
    };

interface PhoneEmulatorProps {
  assistantName?: string;
  lockMode: DeviceLockMode;
  screenState: PhoneScreenState;
  mediaState: MediaPlayerState;
  hardware?: DeviceHardwareState;
  activeTimer?: CountdownTimer | null;
  unreadCount: number;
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
  installedApps: InstalledAppRecord[];
  onTriggerAssist: () => void;
  onDismissOverlay: () => void;
  onConfirmAction: () => void;
  onCancelAction: () => void;
  onQuickReplySelect?: (reply: string) => void;
  onUnlockDevice: () => void;
  onEndCall: () => void;
  onSendWhatsAppManual: () => void;
  onReturnIdle: () => void;
  onOpenAppDirect: (app: InstalledAppRecord) => void;
  onMediaControl: (action: MediaActionType) => void;
  onReadToastNotification: (item: InboxItem) => void;
  onQuickReplyPrompt: (item: InboxItem) => void;
  installedVersion?: InstalledAppVersion;
  pendingUpdateRelease?: ReleaseManifest | null;
  updatePhase?: UpdateInstallPhase;
  updateDownloadProgress?: number;
  allowUnknownSources?: boolean;
  onInstallUpdateNow?: () => void;
  onGrantUnknownSourcesAndInstall?: () => void;
  onDismissUpdatePrompt?: () => void;
  onFlipVideoCamera?: () => void;
  onStopVideoRecord?: () => void;
}

function getAppIcon(packageName: string) {
  switch (packageName) {
    case 'com.spotify.music':
      return Music;
    case 'com.google.android.apps.maps':
      return MapPin;
    case 'com.google.android.youtube':
      return Play;
    case 'com.whatsapp':
      return MessageCircle;
    case 'com.android.camera2':
      return Camera;
    case 'com.google.android.gm':
      return Mail;
    case 'com.android.settings':
      return Settings;
    case 'com.android.deskclock':
      return Clock;
    default:
      return Phone;
  }
}

export function PhoneEmulator({
  assistantName = 'Jarvis',
  lockMode,
  screenState,
  mediaState,
  hardware,
  activeTimer,
  unreadCount,
  latestNotificationToast,
  activeOverlay,
  installedApps,
  onTriggerAssist,
  onDismissOverlay,
  onConfirmAction,
  onCancelAction,
  onQuickReplySelect,
  onUnlockDevice,
  onEndCall,
  onSendWhatsAppManual,
  onReturnIdle,
  onOpenAppDirect,
  onMediaControl,
  onReadToastNotification,
  onQuickReplyPrompt,
  installedVersion,
  pendingUpdateRelease,
  updatePhase = 'idle',
  updateDownloadProgress = 0,
  allowUnknownSources = true,
  onInstallUpdateNow,
  onGrantUnknownSourcesAndInstall,
  onDismissUpdatePrompt,
  onFlipVideoCamera,
  onStopVideoRecord,
}: PhoneEmulatorProps) {
  const showUpdateDialog =
    Boolean(pendingUpdateRelease) &&
    (updatePhase === 'update_available' ||
      updatePhase === 'downloading' ||
      updatePhase === 'verifying_sha256' ||
      updatePhase === 'installing' ||
      updatePhase === 'installed');
  const isLocked = lockMode !== 'unlocked';
  const currentTrack = mediaState.tracks[mediaState.trackIndex];
  const brightnessFilter = hardware
    ? `brightness(${(0.45 + (Math.max(10, Math.min(100, hardware.brightnessPct)) / 100) * 0.55).toFixed(2)})`
    : undefined;

  return (
    <section
      aria-label="Android Device Simulator"
      className="mx-auto w-full max-w-[356px] select-none"
    >
      {/* Hardware chassis */}
      <div className="relative rounded-[34px] border border-slate-800 bg-slate-950 p-2.5 shadow-sm">
        {/* Physical Torch Top-Edge Indicator */}
        {hardware?.flashlightOn && (
          <div
            data-testid="phone-torch-bar"
            aria-label="Flashlight active"
            className="mx-auto mb-1.5 h-1.5 w-24 rounded-full bg-amber-300 shadow-[0_0_14px_rgba(252,211,77,0.95)]"
          />
        )}

        {/* Screen viewport */}
        <div
          data-testid="phone-screen"
          data-lock-mode={lockMode}
          data-screen-view={screenState.view}
          data-torch-on={hardware?.flashlightOn ? 'true' : 'false'}
          data-dnd-on={hardware?.dndEnabled ? 'true' : 'false'}
          style={brightnessFilter ? { filter: brightnessFilter } : undefined}
          className="relative flex h-[640px] flex-col overflow-hidden rounded-[26px] bg-slate-900 text-slate-50 transition-[filter] duration-200"
        >
          {/* Android System Status Bar */}
          <div className="flex items-center justify-between px-4 pt-3 pb-2 text-xs font-medium text-slate-300 tabular-nums">
            <div className="flex items-center gap-1.5">
              <span>09:41</span>
              {activeTimer && (
                <span
                  data-testid="phone-status-timer"
                  className="font-mono text-[10px] font-semibold text-amber-300"
                >
                  {formatSecondsClock(activeTimer.remainingSeconds)}
                </span>
              )}
              {!activeTimer && unreadCount > 0 && (
                <span className="font-mono text-[10px] text-emerald-300">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div
              className="h-3.5 w-3.5 rounded-full bg-slate-950 ring-1 ring-slate-800"
              aria-hidden="true"
            />
            <div className="flex items-center gap-1.5 text-[10px]">
              {hardware?.flashlightOn && (
                <span className="font-mono font-semibold text-amber-300">TORCH</span>
              )}
              {hardware?.dndEnabled && (
                <span className="font-mono font-semibold text-amber-300">DND</span>
              )}
              {hardware?.drivingModeActive && (
                <span className="font-mono font-semibold text-emerald-300">DRV</span>
              )}
              {hardware?.earbudsConnected && (
                <span className="font-mono font-semibold text-emerald-300">BT</span>
              )}
              {!hardware?.flashlightOn && !hardware?.dndEnabled && installedVersion && (
                <span className="font-mono text-[10px] text-slate-400">
                  v{installedVersion.versionName}
                </span>
              )}
              <span>{hardware?.batteryPct ?? 94}%</span>
            </div>
          </div>

          {/* Incoming Notification Banner */}
          {latestNotificationToast && (
            <button
              type="button"
              onClick={() => onReadToastNotification(latestNotificationToast)}
              className="mx-3 mb-2 flex items-start gap-2.5 rounded-xl border border-slate-700 bg-slate-800/95 px-3 py-2 text-left transition-colors hover:bg-slate-700"
            >
              <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-semibold text-white">
                  {latestNotificationToast.senderName} ·{' '}
                  {latestNotificationToast.channel.toUpperCase()}
                </p>
                <p className="truncate text-[11px] text-slate-300">
                  {latestNotificationToast.subject || latestNotificationToast.body}
                </p>
              </div>
              <span className="text-[10px] font-medium text-emerald-300 whitespace-nowrap">
                Read
              </span>
            </button>
          )}

          {/* Primary Screen Content */}
          <div className="relative flex flex-1 flex-col overflow-hidden">
            {screenState.view === 'incall' && (
              <div className="flex flex-1 flex-col items-center justify-between bg-slate-900 px-6 py-10 text-center">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-emerald-400">
                    {screenState.overKeyguard
                      ? 'Telecom InCallUI · Displayed Over Keyguard'
                      : 'Telecom InCallUI · Calling'}
                  </p>
                  <div className="mx-auto mt-4 flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 text-2xl font-semibold text-white">
                    {screenState.contact.displayName.slice(0, 1)}
                  </div>
                  <h3 className="pt-2 text-2xl font-semibold text-white">
                    {screenState.contact.displayName}
                  </h3>
                  <p className="font-mono text-xs text-slate-400 tabular-nums">
                    {screenState.contact.phoneNumber}
                  </p>
                  {screenState.simLabel && (
                    <p
                      data-testid="incall-sim-label"
                      className="pt-0.5 font-mono text-[11px] font-medium text-amber-300"
                    >
                      Calling via {screenState.simLabel} SIM
                    </p>
                  )}
                  <p className="pt-1 font-mono text-xs text-emerald-300 tabular-nums">
                    Connected · 00:04
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onEndCall}
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-500"
                  aria-label="End Call"
                >
                  <PhoneOff className="h-6 w-6" />
                </button>
              </div>
            )}

            {screenState.view === 'inbox' && (
              <div className="flex flex-1 flex-col bg-slate-900 text-slate-100">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {screenState.title} Reader
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NotificationListenerService · {screenState.items.length} item(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Close
                  </button>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 pb-40">
                  {screenState.items.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400">
                      No matching unread notifications.
                    </p>
                  ) : (
                    screenState.items.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-800 bg-slate-800/70 p-3 text-left"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-white">{item.senderName}</span>
                          <span className="font-mono text-[10px] text-emerald-300 uppercase">
                            {item.channel} · {item.timestamp}
                          </span>
                        </div>
                        {item.subject && (
                          <p className="mt-1 text-xs font-medium text-slate-200">{item.subject}</p>
                        )}
                        <p className="mt-1 text-xs leading-relaxed text-slate-300">{item.body}</p>

                        {item.replies.length > 0 && (
                          <div className="mt-2 border-t border-slate-700/80 pt-2">
                            {item.replies.map((rep) => (
                              <p key={rep.id} className="text-[11px] text-emerald-300">
                                You ({rep.via}): {rep.text}
                              </p>
                            ))}
                          </div>
                        )}

                        {item.channel !== 'missed_call' && (
                          <button
                            type="button"
                            onClick={() => onQuickReplyPrompt(item)}
                            className="mt-2 text-[11px] font-medium text-emerald-400 hover:underline"
                          >
                            Draft Voice Reply
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {screenState.view === 'briefing' && (
              <div className="flex flex-1 flex-col bg-slate-900 text-slate-100">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {assistantName} Morning Briefing
                    </p>
                    <p className="text-[10px] text-slate-400">Mon, Dec 14 · Live Summary</p>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Close
                  </button>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4 pb-44 text-xs">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-slate-800 bg-slate-800/70 p-2.5">
                      <p className="font-mono text-lg font-semibold text-white tabular-nums">
                        {screenState.briefing.unreadEmails.length}
                      </p>
                      <p className="text-[10px] text-slate-400">Mails</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-800/70 p-2.5">
                      <p className="font-mono text-lg font-semibold text-white tabular-nums">
                        {screenState.briefing.unreadMessages.length}
                      </p>
                      <p className="text-[10px] text-slate-400">Messages</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-800/70 p-2.5">
                      <p className="font-mono text-lg font-semibold text-white tabular-nums">
                        {screenState.briefing.missedCalls.length}
                      </p>
                      <p className="text-[10px] text-slate-400">Missed</p>
                    </div>
                  </div>

                  {screenState.briefing.unreadEmails.length > 0 && (
                    <div>
                      <p className="font-medium text-slate-400">Unread Emails</p>
                      <ul className="mt-1 space-y-1">
                        {screenState.briefing.unreadEmails.map((e) => (
                          <li key={e.id} className="text-slate-200">
                            {e.senderName} — {e.subject}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {screenState.briefing.unreadMessages.length > 0 && (
                    <div>
                      <p className="font-medium text-slate-400">Messages</p>
                      <ul className="mt-1 space-y-1">
                        {screenState.briefing.unreadMessages.map((m) => (
                          <li key={m.id} className="text-slate-200">
                            {m.senderName} ({m.channel.toUpperCase()}): {m.body}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {screenState.briefing.pendingReminders.length > 0 && (
                    <div>
                      <p className="font-medium text-slate-400">Upcoming Reminders</p>
                      <ul className="mt-1 space-y-1">
                        {screenState.briefing.pendingReminders.slice(0, 3).map((r) => (
                          <li key={r.id} className="text-slate-200">
                            <span className="font-mono text-emerald-300">{r.timeLabel}</span> ·{' '}
                            {r.title}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {screenState.view === 'whatsapp' && (
              <div className="flex flex-1 flex-col bg-slate-100 text-slate-900">
                <div className="flex items-center justify-between bg-emerald-800 px-4 py-3 text-white">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {screenState.contact.displayName}
                    </p>
                    <p className="truncate font-mono text-[11px] text-emerald-100 tabular-nums">
                      WhatsApp · +{screenState.contact.e164Digits}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="rounded-md px-2.5 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-700"
                  >
                    Close
                  </button>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600">
                    <p className="font-medium text-slate-800">Intent Deep-Link Hand-Off</p>
                    <p className="mt-1 break-all font-mono text-[10px] text-slate-500">
                      {screenState.deepLinkUri}
                    </p>
                  </div>

                  {screenState.sent && (
                    <div className="ml-auto max-w-[85%] rounded-xl bg-emerald-100 px-3.5 py-2.5 text-sm text-slate-900">
                      <p>{screenState.draftText}</p>
                      <p className="mt-1 text-right text-[10px] text-emerald-800">
                        {screenState.autoSent
                          ? 'Sent via AccessibilityService · 09:41'
                          : 'Sent manually · 09:41'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-200 bg-white p-3">
                  {screenState.sent ? (
                    <p className="text-center text-xs font-medium text-emerald-700">
                      Message delivered in WhatsApp chat
                    </p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                        {screenState.draftText}
                      </div>
                      <button
                        type="button"
                        onClick={onSendWhatsAppManual}
                        className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white transition-colors hover:bg-emerald-600"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {screenState.view === 'app' && (
              <div className="flex flex-1 flex-col bg-white text-slate-900">
                <div
                  className="flex items-center justify-between px-4 py-3 text-white"
                  style={{ backgroundColor: screenState.app.accentHex }}
                >
                  <div>
                    <p className="text-sm font-semibold">{screenState.app.label}</p>
                    <p className="font-mono text-[10px] opacity-85">
                      {screenState.app.packageName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="rounded-md bg-black/20 px-2.5 py-1 text-xs font-medium text-white hover:bg-black/30"
                  >
                    Home
                  </button>
                </div>
                <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    {screenState.app.label} is running
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Launched via <span className="font-mono">startAssistantActivity()</span> using
                    the active <span className="font-mono">VoiceInteractionSession</span> exemption.
                  </p>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="mt-5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Return to Launcher
                  </button>
                </div>
              </div>
            )}

            {screenState.view === 'navigation' && (
              <div className="flex flex-1 flex-col bg-slate-900 text-slate-100">
                <div className="flex items-center justify-between bg-emerald-800 px-4 py-3 text-white">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-emerald-100">
                      Google Maps · Turn-by-Turn
                    </p>
                    <p className="truncate text-sm font-semibold">{screenState.destination}</p>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="rounded-md bg-black/20 px-2.5 py-1 text-xs font-medium text-white hover:bg-black/30"
                  >
                    Exit
                  </button>
                </div>
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div className="space-y-3">
                    <div className="rounded-xl border border-slate-700 bg-slate-800/80 p-4">
                      <div className="flex items-center gap-2.5">
                        <MapPin className="h-5 w-5 shrink-0 text-emerald-400" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">
                            Navigating to {screenState.destination}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-300">
                            Voice guidance ready · Intent: google.navigation:q=
                            {encodeURIComponent(screenState.destination)}
                          </p>
                        </div>
                      </div>
                    </div>
                    <a
                      href={screenState.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open in Google Maps</span>
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="w-full rounded-lg border border-slate-700 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    End Navigation
                  </button>
                </div>
              </div>
            )}

            {screenState.view === 'video_record' && (
              <div
                data-testid="phone-video-recorder"
                data-camera-facing={screenState.useFrontCamera ? 'front' : 'back'}
                className={`flex flex-1 flex-col justify-between bg-slate-950 px-5 pt-5 text-center ${
                  activeOverlay ? 'pb-44' : 'pb-6'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span
                    data-testid="phone-video-timer"
                    className="inline-flex items-center gap-1.5 rounded bg-rose-600/20 px-2.5 py-1 font-mono text-[11px] font-semibold text-rose-400 tabular-nums"
                  >
                    <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                    REC {formatSecondsClock(screenState.elapsedSeconds)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    {screenState.useFrontCamera ? 'Front Camera' : 'Back Camera'} · 1080p
                  </span>
                </div>

                <div className="my-auto flex flex-col items-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/10 text-rose-400">
                    <Video className="h-8 w-8" />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-white">
                    Auto-Recording to Gallery
                  </h3>
                  <p className="mt-1 max-w-[235px] text-xs leading-relaxed text-slate-400">
                    Native <span className="font-mono text-slate-200">Camera2 + MediaRecorder</span>{' '}
                    active ({screenState.useFrontCamera ? 'Front' : 'Back'} lens). Saved to{' '}
                    <span className="font-mono text-slate-200">Movies/Jarvis</span>.
                  </p>
                  {screenState.savedClipsCount > 0 && (
                    <p className="mt-1.5 font-mono text-[11px] text-emerald-400 tabular-nums">
                      {screenState.savedClipsCount} clip(s) saved in Gallery
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {onFlipVideoCamera && (
                    <button
                      type="button"
                      onClick={onFlipVideoCamera}
                      className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      Flip Camera
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStopVideoRecord ?? onReturnIdle}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap"
                  >
                    <span>Stop &amp; Save Video</span>
                  </button>
                </div>
              </div>
            )}

            {screenState.view === 'unlock_challenge' && (
              <div className="flex flex-1 flex-col items-center justify-center bg-slate-900 px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
                  <Lock className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-white">Unlock Required</h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {screenState.pendingApp.label} does not declare{' '}
                  <span className="font-mono text-slate-100">showWhenLocked</span>. Verify PIN or
                  biometrics to continue.
                </p>
                <div className="mt-6 flex w-full flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={onUnlockDevice}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
                  >
                    <Unlock className="h-4 w-4" />
                    <span>Unlock &amp; Open {screenState.pendingApp.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onReturnIdle}
                    className="w-full rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {screenState.view === 'idle' && isLocked && (
              <div className="flex flex-1 flex-col items-center justify-between px-5 pt-10 pb-6 text-center">
                <div>
                  <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center text-slate-300">
                    {lockMode === 'direct_boot' ? (
                      <ShieldAlert className="h-5 w-5 text-amber-400" />
                    ) : (
                      <Lock className="h-5 w-5 text-slate-300" />
                    )}
                  </div>
                  <p className="font-display text-5xl font-semibold tracking-tight text-white tabular-nums">
                    09:41
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    Mon, Dec 14 ·{' '}
                    {lockMode === 'direct_boot'
                      ? 'Direct Boot (Encrypted)'
                      : 'Secure PIN Active'}
                  </p>
                </div>

                {/* Lock Screen Media Player Widget */}
                {currentTrack && (
                  <div className="w-full rounded-xl border border-slate-800 bg-slate-800/70 px-3.5 py-2.5 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-white">
                          {currentTrack.title}
                        </p>
                        <p className="truncate text-[10px] text-slate-400">
                          {currentTrack.artist} · {mediaState.isPlaying ? 'Playing' : 'Paused'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onMediaControl('previous')}
                          aria-label="Previous track"
                          className="rounded p-1 text-slate-300 hover:bg-slate-700"
                        >
                          <SkipBack className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMediaControl('toggle')}
                          aria-label={mediaState.isPlaying ? 'Pause music' : 'Play music'}
                          className="rounded bg-slate-700 p-1.5 text-white hover:bg-slate-600"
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
                          className="rounded p-1 text-slate-300 hover:bg-slate-700"
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="w-full space-y-2.5">
                  <button
                    type="button"
                    onClick={onTriggerAssist}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-800 px-4 py-3 text-xs font-medium text-slate-100 ring-1 ring-slate-700 transition-colors hover:bg-slate-700"
                  >
                    <Mic className="h-4 w-4 text-emerald-400" />
                    <span>Trigger Keyguard {assistantName} Assist</span>
                  </button>
                  <button
                    type="button"
                    onClick={onUnlockDevice}
                    className="w-full py-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
                  >
                    Swipe / Unlock Device
                  </button>
                </div>
              </div>
            )}

            {screenState.view === 'idle' && !isLocked && (
              <div className="flex flex-1 flex-col justify-between bg-slate-900 px-5 pt-4 pb-5">
                <div>
                  <p className="text-xs text-slate-400">Monday, December 14</p>
                  <p className="mt-0.5 text-lg font-semibold text-white">Home Launcher</p>

                  <div className="mt-5 grid grid-cols-4 gap-x-2 gap-y-4">
                    {installedApps.map((app) => {
                      const Icon = getAppIcon(app.packageName);
                      return (
                        <button
                          key={app.packageName}
                          type="button"
                          onClick={() => onOpenAppDirect(app)}
                          className="group flex flex-col items-center gap-1.5 text-center focus-visible:outline-none"
                        >
                          <span
                            className="flex h-11 w-11 items-center justify-center rounded-xl text-white transition-transform duration-150 group-hover:scale-105"
                            style={{ backgroundColor: app.accentHex }}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className="max-w-[62px] truncate text-[11px] text-slate-200">
                            {app.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {currentTrack && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-800/60 px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-white">
                          {currentTrack.title}
                        </p>
                        <p className="truncate text-[10px] text-slate-400">
                          {currentTrack.artist} · {mediaState.isPlaying ? 'Playing' : 'Paused'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onMediaControl('toggle')}
                        aria-label={mediaState.isPlaying ? 'Pause music' : 'Play music'}
                        className="rounded-md bg-slate-700 p-1.5 text-white hover:bg-slate-600"
                      >
                        {mediaState.isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={onTriggerAssist}
                    className="flex w-full items-center justify-between rounded-xl bg-slate-800 px-4 py-3 text-xs font-medium text-slate-100 ring-1 ring-slate-700 transition-colors hover:bg-slate-700"
                  >
                    <span>Talk to {assistantName} (Hold Power)</span>
                    <Mic className="h-4 w-4 text-emerald-400" />
                  </button>
                </div>
              </div>
            )}

            {/* VoiceInteractionSession Overlay (TYPE_VOICE_INTERACTION) */}
            {activeOverlay && (
              <div
                role="dialog"
                aria-label="VoiceInteractionSession Overlay"
                className="absolute inset-x-0 bottom-0 z-20 rounded-t-2xl border-t border-slate-700 bg-slate-950/95 p-4 text-left backdrop-blur-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      activeOverlay.result?.kind === 'SpeakerRejected'
                        ? 'text-red-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {activeOverlay.isThinking
                      ? `${assistantName} Thinking...`
                      : activeOverlay.statusLabel}
                  </span>
                  <button
                    type="button"
                    onClick={onDismissOverlay}
                    aria-label="Close voice overlay"
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {screenState.view === 'app' && (
                  <p
                    data-testid="floating-overlay-app-context"
                    className="mt-1 font-mono text-[10px] text-slate-400"
                  >
                    Floating Overlay · Over {screenState.app.label}
                  </p>
                )}

                <p className="mt-1.5 text-sm font-medium text-white">
                  {activeOverlay.transcript || 'Listening for command...'}
                </p>

                {(activeOverlay.isListening || activeOverlay.isThinking) && (
                  <VoiceWaveform
                    mode={activeOverlay.isThinking ? 'thinking' : 'listening'}
                    connectLiveMic={activeOverlay.isListening}
                  />
                )}

                {activeOverlay.spokenResponse && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    {activeOverlay.spokenResponse}
                  </p>
                )}

                {activeOverlay.youtubeUrl && (
                  <div className="mt-3">
                    <a
                      href={activeOverlay.youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open on YouTube</span>
                    </a>
                  </div>
                )}

                {activeOverlay.searchSources && activeOverlay.searchSources.length > 0 && (
                  <div
                    data-testid="search-grounding-sources"
                    className="mt-3 space-y-1 border-t border-slate-800 pt-2.5"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Google Search Sources
                    </p>
                    <div className="flex flex-col gap-1">
                      {activeOverlay.searchSources.slice(0, 3).map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-[11px] text-emerald-300 hover:border-emerald-600 hover:text-emerald-200"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {activeOverlay.quickReplies &&
                  activeOverlay.quickReplies.length > 0 &&
                  onQuickReplySelect && (
                    <div
                      role="group"
                      aria-label="Jarvis quick replies"
                      className="mt-3 flex flex-wrap gap-1.5"
                    >
                      {activeOverlay.quickReplies.map((reply) => (
                        <button
                          key={reply}
                          type="button"
                          onClick={() => onQuickReplySelect(reply)}
                          className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition-colors hover:border-emerald-500 hover:bg-emerald-700 hover:text-white"
                        >
                          {reply}
                        </button>
                      ))}
                    </div>
                  )}

                {activeOverlay.result?.kind === 'NeedsConfirmation' && (
                  <div className="mt-3.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onConfirmAction}
                      className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-500 whitespace-nowrap"
                    >
                      Say &ldquo;Yes / Haan&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={onCancelAction}
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      Say &ldquo;No / Nahi&rdquo;
                    </button>
                  </div>
                )}

                {activeOverlay.result?.kind === 'RequiresUnlock' && (
                  <div className="mt-3.5">
                    <button
                      type="button"
                      onClick={onUnlockDevice}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-amber-500"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      <span>Unlock Device</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* In-App Auto-Update Dialog (GitHub Releases + FileProvider Installer) */}
            {showUpdateDialog && pendingUpdateRelease && (
              <div
                role="dialog"
                aria-label="In-App Auto-Update Dialog"
                className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
              >
                <div className="w-full rounded-2xl border border-slate-700 bg-slate-900 p-4 text-left shadow-lg">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {updatePhase === 'installed' ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                      ) : (
                        <Download className="h-4 w-4 shrink-0 text-emerald-400" />
                      )}
                      <h3 className="text-xs font-semibold text-white">
                        {updatePhase === 'installed'
                          ? `Updated to ${pendingUpdateRelease.tagName}`
                          : `New Update ${pendingUpdateRelease.tagName} Available`}
                      </h3>
                    </div>
                    {onDismissUpdatePrompt &&
                      (updatePhase === 'update_available' || updatePhase === 'installed') && (
                        <button
                          type="button"
                          onClick={onDismissUpdatePrompt}
                          aria-label="Close update dialog"
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                  </div>

                  <p className="mt-2 font-mono text-[10px] text-slate-400 tabular-nums">
                    Installed: v{installedVersion?.versionName ?? '1.0.1'} → New:{' '}
                    {pendingUpdateRelease.tagName} ({pendingUpdateRelease.sizeMb} MB)
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                    {pendingUpdateRelease.changelog}
                  </p>
                  <p className="mt-1.5 flex items-center gap-1 font-mono text-[10px] text-emerald-300">
                    <ShieldCheck className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      SHA-256: {pendingUpdateRelease.sha256.slice(0, 16)}…
                    </span>
                  </p>

                  {(updatePhase === 'downloading' ||
                    updatePhase === 'verifying_sha256' ||
                    updatePhase === 'installing') && (
                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-300">
                        <span>
                          {updatePhase === 'downloading'
                            ? 'Downloading APK...'
                            : updatePhase === 'verifying_sha256'
                              ? 'Verifying SHA-256...'
                              : 'Installing via FileProvider...'}
                        </span>
                        <span className="font-mono tabular-nums">{updateDownloadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-150"
                          style={{ width: `${updateDownloadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {updatePhase === 'update_available' && (
                    <div className="mt-3.5 space-y-2">
                      {allowUnknownSources ? (
                        <button
                          type="button"
                          onClick={onInstallUpdateNow}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Update &amp; Install Now</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onGrantUnknownSourcesAndInstall}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-amber-500"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>Allow Install Permission &amp; Update</span>
                        </button>
                      )}
                      {onDismissUpdatePrompt && (
                        <button
                          type="button"
                          onClick={onDismissUpdatePrompt}
                          className="w-full rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                        >
                          Later
                        </button>
                      )}
                    </div>
                  )}

                  {updatePhase === 'installed' && onDismissUpdatePrompt && (
                    <button
                      type="button"
                      onClick={onDismissUpdatePrompt}
                      className="mt-3.5 w-full rounded-lg bg-emerald-600 py-2 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      Done · Open v{pendingUpdateRelease.versionName}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Gesture Bar */}
          <div className="flex justify-center py-2">
            <div className="h-1 w-24 rounded-full bg-slate-700" aria-hidden="true" />
          </div>
        </div>
      </div>
    </section>
  );
}
