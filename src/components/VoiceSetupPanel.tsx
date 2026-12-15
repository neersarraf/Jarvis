import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserX,
  Volume2,
} from 'lucide-react';
import {
  computeVoiceprintCentroid,
  createCalibratedDemoSamples,
  ENROLLMENT_PHRASES,
  GREETING_PRESETS,
  type AssistantGender,
  type GreetingMode,
  type SoundTheme,
  type SpeakerTestMode,
  type VoiceProfileSettings,
  type VoiceSampleRecord,
} from '../engine/voiceProfile';
import {
  getVoicePresetsForGender,
  resolveRealisticVoicePreset,
  type VoiceEngineMode,
} from '../engine/realisticVoice';
import {
  captureMicrophoneVoiceVector,
  playAssistantChime,
  type ChimeKind,
} from '../services/soundEffects';

interface VoiceSetupPanelProps {
  profile: VoiceProfileSettings;
  onUpdateProfile: (patch: Partial<VoiceProfileSettings>) => void;
  availableVoices: SpeechSynthesisVoice[];
  ttsEnabled: boolean;
  onToggleTts: () => void;
  onTestVoice: (overridePresetId?: string) => void;
  isSynthesizingVoice?: boolean;
}

export function VoiceSetupPanel({
  profile,
  onUpdateProfile,
  availableVoices,
  ttsEnabled,
  onToggleTts,
  onTestVoice,
  isSynthesizingVoice = false,
}: VoiceSetupPanelProps) {
  const [recordingPhraseIdx, setRecordingPhraseIdx] = useState<number | null>(null);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [enrollError, setEnrollError] = useState<string | null>(null);

  const isEnrolled = Boolean(profile.ownerVoiceprint && profile.enrolledSamples.length >= 3);
  const genderPresets = getVoicePresetsForGender(profile.assistantGender);
  const activeNeuralPreset = resolveRealisticVoicePreset(
    profile.assistantGender,
    profile.neuralVoicePresetId
  );

  const handleGenderChange = (gender: AssistantGender) => {
    const defaultPreset = resolveRealisticVoicePreset(gender);
    onUpdateProfile({
      assistantGender: gender,
      assistantName: gender === 'male' ? 'Jarvis' : 'Friday',
      neuralVoicePresetId: defaultPreset.id,
      preferredVoiceUri: '',
    });
  };

  const handleRecordSample = async (phraseIdx: number) => {
    const phrase = ENROLLMENT_PHRASES[phraseIdx];
    setEnrollError(null);
    setRecordingPhraseIdx(phraseIdx);
    setLiveMicLevel(0);

    try {
      const vector = await captureMicrophoneVoiceVector(2400, (lvl) => setLiveMicLevel(lvl));
      const newSample: VoiceSampleRecord = {
        id: `mic-sample-${phraseIdx + 1}-${Date.now()}`,
        phrase,
        vector,
        capturedAt: new Date().toTimeString().slice(0, 5),
        source: 'microphone',
      };

      const nextSamples = [
        ...profile.enrolledSamples.filter((s) => s.phrase !== phrase),
        newSample,
      ];
      const centroid =
        nextSamples.length >= 3 ? computeVoiceprintCentroid(nextSamples) : profile.ownerVoiceprint;

      onUpdateProfile({
        enrolledSamples: nextSamples,
        ownerVoiceprint: centroid,
        ownerVoiceLockEnabled: nextSamples.length >= 3 ? true : profile.ownerVoiceLockEnabled,
        simulatedSpeaker: 'owner',
      });

      if (profile.playSuccessChime) {
        playAssistantChime('success', profile.soundTheme, profile.speechVolume);
      }
    } catch (err) {
      setEnrollError(
        err instanceof Error
          ? err.message
          : 'Microphone unavailable. You can use Quick Calibrate to test Owner Voice Lock.'
      );
    } finally {
      setRecordingPhraseIdx(null);
      setLiveMicLevel(0);
    }
  };

  const handleQuickCalibrate = () => {
    setEnrollError(null);
    const samples = createCalibratedDemoSamples();
    const centroid = computeVoiceprintCentroid(samples);
    onUpdateProfile({
      enrolledSamples: samples,
      ownerVoiceprint: centroid,
      ownerVoiceLockEnabled: true,
      simulatedSpeaker: 'owner',
    });
    if (profile.playSuccessChime) {
      playAssistantChime('success', profile.soundTheme, profile.speechVolume);
    }
  };

  const handleResetVoiceprint = () => {
    setEnrollError(null);
    onUpdateProfile({
      enrolledSamples: [],
      ownerVoiceprint: null,
      ownerVoiceLockEnabled: false,
      simulatedSpeaker: 'owner',
    });
  };

  const handlePreviewChime = (kind: ChimeKind) => {
    playAssistantChime(kind, profile.soundTheme === 'silent' ? 'jarvis_scifi' : profile.soundTheme, profile.speechVolume);
  };

  const greetingPreview =
    profile.greetingMode === 'off'
      ? 'Aapke paas 2 unread emails hain.'
      : `${profile.greetingPrefix.trim() || 'Yes Boss'}, aapke paas 2 unread emails hain.`;

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Greeting Setup ("Yes Boss") */}
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Greeting Style (&ldquo;Yes Boss&rdquo; Setup)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Choose how {profile.assistantName} greets you before replying to your commands.
            </p>
          </div>
          <div
            role="group"
            aria-label="Greeting frequency"
            className="inline-flex rounded-lg bg-slate-100 p-0.5"
          >
            {(
              [
                { id: 'always', label: 'Every Reply' },
                { id: 'wake_only', label: 'Wake Only' },
                { id: 'off', label: 'Off' },
              ] as { id: GreetingMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={profile.greetingMode === opt.id}
                onClick={() => onUpdateProfile({ greetingMode: opt.id })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  profile.greetingMode === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {GREETING_PRESETS.map((preset) => {
            const active = profile.greetingPrefix.toLowerCase() === preset.toLowerCase();
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateProfile({ greetingPrefix: preset, greetingMode: 'always' })}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="custom-greeting-input" className="block font-medium text-slate-700">
              Custom Greeting Phrase
            </label>
            <input
              id="custom-greeting-input"
              type="text"
              maxLength={40}
              value={profile.greetingPrefix}
              onChange={(e) => onUpdateProfile({ greetingPrefix: e.target.value })}
              placeholder="e.g. Yes Boss"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[11px] font-medium text-slate-500">Live Reply Preview</p>
            <p className="mt-1 font-medium text-slate-900">&ldquo;{greetingPreview}&rdquo;</p>
          </div>
        </div>
      </div>

      {/* 2. Realistic Human Male / Female Assistant Voice & Speech Controls */}
      <div className="space-y-3.5 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Realistic Human Voice (Male / Female)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Natural human-like neural voices for both Male (Jarvis) and Female (Friday) with automatic offline fallback.
            </p>
          </div>

          <div
            role="group"
            aria-label="Assistant voice gender"
            className="inline-flex rounded-lg bg-slate-100 p-0.5"
          >
            <button
              type="button"
              aria-pressed={profile.assistantGender === 'male'}
              onClick={() => handleGenderChange('male')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                profile.assistantGender === 'male'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Male · Jarvis
            </button>
            <button
              type="button"
              aria-pressed={profile.assistantGender === 'female'}
              onClick={() => handleGenderChange('female')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                profile.assistantGender === 'female'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Female · Friday
            </button>
          </div>
        </div>

        {/* Voice Engine Quality Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <p className="font-medium text-slate-900">Voice Quality Engine</p>
              <p className="text-[11px] text-slate-500">
                {profile.voiceEngineMode === 'neural_hd'
                  ? 'Natural studio human speech (non-robotic) · auto-switches to device voice if offline'
                  : 'Fast on-device browser speech (100% offline, zero network calls)'}
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Voice quality engine"
            className="inline-flex rounded-lg bg-slate-200/80 p-0.5"
          >
            {(
              [
                { id: 'neural_hd', label: 'Realistic Human HD' },
                { id: 'device_offline', label: 'Offline Device' },
              ] as { id: VoiceEngineMode; label: string }[]
            ).map((engine) => (
              <button
                key={engine.id}
                type="button"
                aria-pressed={profile.voiceEngineMode === engine.id}
                onClick={() => onUpdateProfile({ voiceEngineMode: engine.id })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  profile.voiceEngineMode === engine.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {engine.label}
              </button>
            ))}
          </div>
        </div>

        {/* Curated Realistic Male / Female Human Voice Presets */}
        {profile.voiceEngineMode === 'neural_hd' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-medium text-slate-700">
                Select {profile.assistantGender === 'male' ? 'Male (Jarvis)' : 'Female (Friday)'} Realistic Voice
              </p>
              <span className="text-[11px] text-slate-500">
                Active: {activeNeuralPreset.label}
              </span>
            </div>
            <div
              role="group"
              aria-label="Realistic human voice presets"
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              {genderPresets.map((preset) => {
                const active = activeNeuralPreset.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateProfile({ neuralVoicePresetId: preset.id })}
                    className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-emerald-700 bg-emerald-50/90 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-semibold text-xs">{preset.label}</span>
                    <span className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      {preset.tagline}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="system-voice-select" className="block font-medium text-slate-700">
              {profile.voiceEngineMode === 'neural_hd'
                ? 'Offline Fallback Device Voice'
                : 'System Speech Voice'}
            </label>
            <select
              id="system-voice-select"
              value={profile.preferredVoiceUri}
              onChange={(e) => onUpdateProfile({ preferredVoiceUri: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
            >
              <option value="">
                Auto ({profile.assistantGender === 'male' ? 'Best Male Voice' : 'Best Female Voice'})
              </option>
              {availableVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="button"
              disabled={isSynthesizingVoice}
              onClick={() => onTestVoice()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-900 disabled:opacity-70 whitespace-nowrap"
            >
              {isSynthesizingVoice ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span>
                {isSynthesizingVoice ? 'Generating HD Voice...' : 'Test Voice & Greeting'}
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleTts}
              aria-pressed={ttsEnabled}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {ttsEnabled ? 'TTS On' : 'TTS Muted'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
          <label className="block">
            <span className="flex items-center justify-between font-medium text-slate-700">
              <span>Speech Speed</span>
              <span className="font-mono text-slate-500 tabular-nums">
                {profile.speechRate.toFixed(2)}x
              </span>
            </span>
            <input
              type="range"
              min="0.8"
              max="1.25"
              step="0.05"
              value={profile.speechRate}
              onChange={(e) => onUpdateProfile({ speechRate: Number(e.target.value) })}
              className="mt-1.5 w-full accent-emerald-800"
            />
          </label>

          <label className="block">
            <span className="flex items-center justify-between font-medium text-slate-700">
              <span>Voice &amp; Chime Volume</span>
              <span className="font-mono text-slate-500 tabular-nums">
                {Math.round(profile.speechVolume * 100)}%
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={profile.speechVolume}
              onChange={(e) => onUpdateProfile({ speechVolume: Number(e.target.value) })}
              className="mt-1.5 w-full accent-emerald-800"
            />
          </label>
        </div>
      </div>

      {/* 3. Sound Effects & Audio Chimes */}
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Sound Options &amp; Chimes</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Configure audio cues for listening, command confirmation, and voice-mismatch alerts.
            </p>
          </div>

          <div
            role="group"
            aria-label="Sound effects theme"
            className="inline-flex rounded-lg bg-slate-100 p-0.5"
          >
            {(
              [
                { id: 'jarvis_scifi', label: 'Jarvis Sci-Fi' },
                { id: 'minimal', label: 'Minimal' },
                { id: 'silent', label: 'Silent' },
              ] as { id: SoundTheme; label: string }[]
            ).map((theme) => (
              <button
                key={theme.id}
                type="button"
                aria-pressed={profile.soundTheme === theme.id}
                onClick={() => onUpdateProfile({ soundTheme: theme.id })}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  profile.soundTheme === theme.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {theme.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={profile.playWakeChime}
                onChange={() => onUpdateProfile({ playWakeChime: !profile.playWakeChime })}
                className="h-3.5 w-3.5 accent-emerald-800"
              />
              <span>Wake Chime</span>
            </label>
            <button
              type="button"
              onClick={() => handlePreviewChime('wake')}
              className="text-[11px] font-medium text-emerald-800 hover:underline"
            >
              Play
            </button>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={profile.playSuccessChime}
                onChange={() => onUpdateProfile({ playSuccessChime: !profile.playSuccessChime })}
                className="h-3.5 w-3.5 accent-emerald-800"
              />
              <span>Reply Chime</span>
            </label>
            <button
              type="button"
              onClick={() => handlePreviewChime('success')}
              className="text-[11px] font-medium text-emerald-800 hover:underline"
            >
              Play
            </button>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={profile.playRejectAlert}
                onChange={() => onUpdateProfile({ playRejectAlert: !profile.playRejectAlert })}
                className="h-3.5 w-3.5 accent-emerald-800"
              />
              <span>Reject Alert</span>
            </label>
            <button
              type="button"
              onClick={() => handlePreviewChime('reject')}
              className="text-[11px] font-medium text-emerald-800 hover:underline"
            >
              Play
            </button>
          </div>
        </div>
      </div>

      {/* 4. Owner-Only Voice Lock ("Sirf Meri Voice") */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Owner Voice Lock (&ldquo;Only My Voice&rdquo;)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Enroll your voiceprint across 3 phrases so {profile.assistantName} replies only to you and rejects other voices.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isEnrolled && (
              <button
                type="button"
                onClick={handleResetVoiceprint}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-red-700"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleQuickCalibrate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              <span>{isEnrolled ? 'Recalibrate Demo Profile' : 'Quick Calibrate Owner Voice'}</span>
            </button>
          </div>
        </div>

        {/* 3-Phrase Voice Enrollment Samples */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800">
              Voiceprint Samples ({profile.enrolledSamples.length}/3)
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {isEnrolled ? 'Enrolled · Ready to Verify' : 'Record 3 phrases or Quick Calibrate'}
            </span>
          </div>

          <ul className="divide-y divide-slate-200/80">
            {ENROLLMENT_PHRASES.map((phrase, idx) => {
              const recorded = profile.enrolledSamples.find((s) => s.phrase === phrase);
              const isRecording = recordingPhraseIdx === idx;
              return (
                <li
                  key={phrase}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${
                        recorded ? 'text-emerald-700' : 'text-slate-300'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {idx + 1}. &ldquo;{phrase}&rdquo;
                      </p>
                      {recorded && (
                        <p className="text-[11px] text-slate-500">
                          Captured at {recorded.capturedAt} ({recorded.source})
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={recordingPhraseIdx !== null}
                    onClick={() => void handleRecordSample(idx)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      isRecording
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50'
                    }`}
                  >
                    <Mic className="h-3 w-3" />
                    <span>
                      {isRecording
                        ? 'Listening (2.4s)...'
                        : recorded
                          ? 'Re-record'
                          : 'Record Sample'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {recordingPhraseIdx !== null && (
            <div className="pt-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-emerald-700 transition-all duration-75"
                  style={{ width: `${Math.max(8, Math.round(liveMicLevel * 100))}%` }}
                />
              </div>
            </div>
          )}

          {enrollError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {enrollError}
            </p>
          )}
        </div>

        {/* Voice Lock Toggle, Strictness, and Active Speaker Simulator */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={profile.ownerVoiceLockEnabled}
                onChange={() =>
                  onUpdateProfile({ ownerVoiceLockEnabled: !profile.ownerVoiceLockEnabled })
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-800"
              />
              <span>
                <span className="block font-medium text-slate-900">
                  Enforce Owner-Only Voice Lock
                </span>
                <span className="text-slate-500">
                  Ignore commands when speaker voice does not match your voiceprint
                </span>
              </span>
            </label>

            <div className="flex items-center justify-between pt-1">
              <span className="font-medium text-slate-700">Match Strictness</span>
              <div role="group" aria-label="Voice match strictness" className="inline-flex rounded-md bg-slate-100 p-0.5">
                {[
                  { label: 'Balanced (72%)', value: 0.72 },
                  { label: 'Strict (82%)', value: 0.82 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={profile.strictnessThreshold === opt.value}
                    onClick={() => onUpdateProfile({ strictnessThreshold: opt.value })}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      profile.strictnessThreshold === opt.value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <p className="font-medium text-slate-900">Test Speaker Verification</p>
            <p className="text-slate-500">
              Switch to &ldquo;Other Voice&rdquo; and run any command to see {profile.assistantName}{' '}
              reject non-owner voices.
            </p>
            <div
              role="group"
              aria-label="Simulated active speaker"
              className="grid grid-cols-2 gap-1.5 pt-1"
            >
              {(
                [
                  { id: 'owner', label: 'Owner (My Voice)', icon: UserCheck },
                  { id: 'guest', label: 'Other Voice', icon: UserX },
                ] as { id: SpeakerTestMode; label: string; icon: typeof UserCheck }[]
              ).map((sp) => {
                const Icon = sp.icon;
                const active = profile.simulatedSpeaker === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateProfile({ simulatedSpeaker: sp.id })}
                    className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? sp.id === 'owner'
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                          : 'border-red-300 bg-red-50 text-red-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{sp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
