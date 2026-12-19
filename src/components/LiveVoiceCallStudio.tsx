import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  Globe,
  Languages,
  Mail,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneCall,
  PhoneOff,
  Send,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react';
import type { AiPersonaMode } from '../engine/aiBrain';
import type { MemoryFact } from '../engine/personalVault';
import { REALISTIC_VOICE_PRESETS } from '../engine/realisticVoice';

export interface LiveToolCallEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

interface LiveTranscriptLine {
  id: string;
  speaker: 'user' | 'assistant' | 'system';
  text: string;
  time: string;
}

interface LiveSearchCitation {
  query: string;
  answer: string;
  sources: Array<{ title: string; url: string }>;
}

interface LiveActivityEntry {
  id: string;
  label: string;
  detail: string;
  time: string;
}

type LiveSessionMode = 'assistant' | 'interpreter';

export interface LiveVoiceCallStudioProps {
  assistantName: string;
  assistantGender: 'male' | 'female';
  greetingPrefix: string;
  speechLocale: string;
  defaultVoiceName: string;
  persona: AiPersonaMode;
  onChangePersona: (next: AiPersonaMode) => void;
  memories: MemoryFact[];
  workspaceAccessToken: string | null;
  onConnectWorkspace: () => Promise<void>;
  onLiveToolCall: (event: LiveToolCallEvent) => void;
}

const PERSONA_OPTIONS: { id: AiPersonaMode; label: string }[] = [
  { id: 'companion', label: 'Natural Companion' },
  { id: 'executive', label: 'Executive Chief of Staff' },
  { id: 'tutor', label: 'Study & Interview Coach' },
  { id: 'coder', label: 'Engineering Partner' },
  { id: 'wellness', label: 'Calm Wellness Buddy' },
];

const INTERPRETER_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'bn', label: 'Bengali' },
  { code: 'mr', label: 'Marathi' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'pa', label: 'Punjabi' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ar', label: 'Arabic' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
];

function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate: number
): Float32Array {
  if (inputRate <= 0 || targetRate <= 0 || inputRate === targetRate) {
    return input;
  }
  const ratio = inputRate / targetRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, input.length - 1)] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

function float32ToPcm16Base64(float32: Float32Array, inputSampleRate = 16000): string {
  const resampled = downsampleFloat32(float32, inputSampleRate, 16000);
  const int16 = new Int16Array(resampled.length);
  for (let i = 0; i < resampled.length; i++) {
    const s = Math.max(-1, Math.min(1, resampled[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = window.atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(byteLen / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function LiveVoiceCallStudio({
  assistantName,
  assistantGender,
  greetingPrefix,
  speechLocale,
  defaultVoiceName,
  persona,
  onChangePersona,
  memories,
  workspaceAccessToken,
  onConnectWorkspace,
  onLiveToolCall,
}: LiveVoiceCallStudioProps) {
  const [sessionMode, setSessionMode] = useState<LiveSessionMode>('assistant');
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [statusNote, setStatusNote] = useState('Tap the ring to start a natural two-way voice call');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [videoSource, setVideoSource] = useState<'off' | 'camera' | 'screen'>('off');
  const [proactiveMode, setProactiveMode] = useState(false);
  const [voiceName, setVoiceName] = useState(
    defaultVoiceName || (assistantGender === 'female' ? 'Kore' : 'Charon')
  );
  const [liveThinking, setLiveThinking] = useState<'minimal' | 'low' | 'medium' | 'high'>('low');
  const [interpreterTargetLang, setInterpreterTargetLang] = useState('en');
  const [mirrorVoice, setMirrorVoice] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [liveInputDraft, setLiveInputDraft] = useState('');
  const [liveOutputDraft, setLiveOutputDraft] = useState('');
  const [typedPing, setTypedPing] = useState('');
  const [transcripts, setTranscripts] = useState<LiveTranscriptLine[]>([]);
  const [liveActivities, setLiveActivities] = useState<LiveActivityEntry[]>([]);
  const [liveSearchCitations, setLiveSearchCitations] = useState<LiveSearchCitation[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef<boolean>(false);
  const visualStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoTimerRef = useRef<number | null>(null);
  const inputBufferRef = useRef<string>('');
  const outputBufferRef = useRef<string>('');
  const onLiveToolCallRef = useRef(onLiveToolCall);

  useEffect(() => {
    onLiveToolCallRef.current = onLiveToolCall;
  }, [onLiveToolCall]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Push fresh OAuth Workspace token mid-call if user connects while live
  useEffect(() => {
    if (
      callState === 'live' &&
      sessionMode === 'assistant' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'workspace_token',
          workspaceToken: workspaceAccessToken,
        })
      );
    }
  }, [workspaceAccessToken, callState, sessionMode]);

  const appendLine = useCallback((speaker: LiveTranscriptLine['speaker'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    setTranscripts((prev) => [
      ...prev.slice(-30),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, speaker, text: clean, time },
    ]);
  }, []);

  const appendActivity = useCallback((label: string, detail: string) => {
    const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    setLiveActivities((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label, detail, time },
      ...prev.slice(0, 5),
    ]);
  }, []);

  const stopAllPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setAiSpeaking(false);
  }, []);

  const playPcm24kChunk = useCallback((base64Pcm: string) => {
    let ctx = outputAudioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioContext({ sampleRate: 24000 });
      outputAudioCtxRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const float32 = pcm16Base64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    setAiSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setAiSpeaking(false);
      }
    };
    source.start(startAt);
  }, []);

  const stopVisualStream = useCallback(() => {
    if (videoTimerRef.current !== null) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
    if (visualStreamRef.current) {
      visualStreamRef.current.getTracks().forEach((t) => t.stop());
      visualStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
    setVideoSource('off');
  }, []);

  const endCall = useCallback(() => {
    stopVisualStream();
    stopAllPlayback();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      void inputAudioCtxRef.current.close();
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== 'closed') {
      void outputAudioCtxRef.current.close();
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (inputBufferRef.current.trim()) {
      appendLine('user', inputBufferRef.current);
      inputBufferRef.current = '';
      setLiveInputDraft('');
    }
    if (outputBufferRef.current.trim()) {
      appendLine('assistant', outputBufferRef.current);
      outputBufferRef.current = '';
      setLiveOutputDraft('');
    }

    setMicLevel(0);
    setCallState('idle');
    setStatusNote('Tap the ring to start a natural two-way voice call');
  }, [appendLine, stopAllPlayback, stopVisualStream]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  const startCall = async () => {
    if (callState === 'connecting' || callState === 'live') return;
    setErrorMessage(null);
    setCallState('connecting');
    setStatusNote(
      sessionMode === 'interpreter'
        ? 'Connecting live speech interpreter...'
        : `Connecting to ${assistantName}...`
    );

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      micStreamRef.current = micStream;

      let inputCtx: AudioContext;
      try {
        inputCtx = new AudioContext({ sampleRate: 16000 });
      } catch {
        inputCtx = new AudioContext();
      }
      if (inputCtx.state === 'suspended') {
        await inputCtx.resume();
      }
      inputAudioCtxRef.current = inputCtx;

      let outputCtx: AudioContext;
      try {
        outputCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        outputCtx = new AudioContext();
      }
      if (outputCtx.state === 'suspended') {
        await outputCtx.resume();
      }
      outputAudioCtxRef.current = outputCtx;
      nextStartTimeRef.current = 0;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const endpoint = sessionMode === 'interpreter' ? '/api/live-translate' : '/api/live-voice';
      const ws = new WebSocket(`${protocol}//${window.location.host}${endpoint}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (sessionMode === 'interpreter') {
          ws.send(
            JSON.stringify({
              type: 'start',
              targetLanguageCode: interpreterTargetLang,
              mirrorVoice,
              voiceName,
            })
          );
          return;
        }

        const memoriesSummary = memories
          .slice(0, 15)
          .map((m) => `- ${m.key}: ${m.fact}`)
          .join('\n');

        ws.send(
          JSON.stringify({
            type: 'start',
            assistantName,
            gender: assistantGender,
            voiceName,
            locale: speechLocale,
            greetingPrefix,
            persona,
            thinkingLevel: liveThinking,
            proactiveMode,
            memoriesSummary,
            workspaceToken: workspaceAccessToken,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');
        if (type === 'ready') {
          setCallState('live');
          setStatusNote(
            sessionMode === 'interpreter'
              ? 'Interpreter active — speak naturally'
              : 'Boliye, main sun raha hoon...'
          );

          if (inputCtx.state === 'suspended') {
            void inputCtx.resume();
          }

          const srcNode = inputCtx.createMediaStreamSource(micStream);
          const procNode = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = procNode;
          const actualInputRate = inputCtx.sampleRate || 16000;
          let silentChunks = 0;
          let warnedSilentMic = false;

          procNode.onaudioprocess = (audioEvent) => {
            if (isMutedRef.current || ws.readyState !== WebSocket.OPEN) {
              setMicLevel(0);
              return;
            }
            const channelData = audioEvent.inputBuffer.getChannelData(0);
            let sumSq = 0;
            for (let i = 0; i < channelData.length; i++) {
              sumSq += channelData[i] * channelData[i];
            }
            const rms = Math.sqrt(sumSq / channelData.length);
            setMicLevel(Math.min(1, rms * 8.0));

            if (rms < 0.00025) {
              silentChunks++;
              if (silentChunks === 45 && !warnedSilentMic) {
                warnedSilentMic = true;
                setStatusNote('Microphone input is very quiet — check mic permission or input device.');
              }
            } else {
              silentChunks = 0;
              if (warnedSilentMic) {
                warnedSilentMic = false;
                setStatusNote('Boliye, main sun raha hoon...');
              }
            }

            const b64 = float32ToPcm16Base64(channelData, actualInputRate);
            ws.send(JSON.stringify({ type: 'audio', data: b64 }));
          };

          srcNode.connect(procNode);
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;
          procNode.connect(silentGain);
          silentGain.connect(inputCtx.destination);
        } else if (type === 'audio' && typeof msg.data === 'string') {
          playPcm24kChunk(msg.data);
        } else if (type === 'interrupted') {
          stopAllPlayback();
          if (outputBufferRef.current.trim()) {
            appendLine('assistant', outputBufferRef.current.trim());
            outputBufferRef.current = '';
            setLiveOutputDraft('');
          }
          setStatusNote('Listening...');
        } else if (type === 'input_transcript' && typeof msg.text === 'string') {
          inputBufferRef.current += msg.text;
          setLiveInputDraft(inputBufferRef.current);
        } else if (type === 'output_transcript' && typeof msg.text === 'string') {
          if (inputBufferRef.current.trim()) {
            appendLine('user', inputBufferRef.current);
            inputBufferRef.current = '';
            setLiveInputDraft('');
          }
          outputBufferRef.current += msg.text;
          setLiveOutputDraft(outputBufferRef.current);
        } else if (type === 'turn_complete') {
          if (inputBufferRef.current.trim()) {
            appendLine('user', inputBufferRef.current);
            inputBufferRef.current = '';
            setLiveInputDraft('');
          }
          if (outputBufferRef.current.trim()) {
            appendLine('assistant', outputBufferRef.current);
            outputBufferRef.current = '';
            setLiveOutputDraft('');
          }
          setStatusNote(
            sessionMode === 'interpreter'
              ? 'Speak anytime — live translation active'
              : 'Listening — speak naturally or interrupt anytime'
          );
        } else if (type === 'live_search_result') {
          const query = String(msg.query || '');
          const answer = String(msg.answer || '');
          const sources = Array.isArray(msg.sources)
            ? (msg.sources as Array<{ title: string; url: string }>)
            : [];
          setLiveSearchCitations((prev) => [{ query, answer, sources }, ...prev].slice(0, 3));
          appendActivity('Web Search', `Verified "${query}" (${sources.length} sources)`);
        } else if (type === 'workspace_tool_result') {
          const toolName = String(msg.name || '');
          const payload = (msg.data && typeof msg.data === 'object'
            ? msg.data
            : {}) as Record<string, unknown>;
          const count = Number(payload.count ?? 0);
          const label =
            toolName === 'check_gmail_live'
              ? 'Checked Gmail'
              : toolName === 'check_calendar_live'
                ? 'Checked Calendar'
                : 'Searched Drive';
          appendActivity(label, `Loaded ${count} live item(s)`);
        } else if (type === 'tool_call') {
          const toolName = String(msg.name || '');
          const args = (msg.args && typeof msg.args === 'object' ? msg.args : {}) as Record<
            string,
            unknown
          >;
          if (toolName === 'search_web_live') {
            setStatusNote(`Searching Google for "${String(args.query || '')}"...`);
          } else if (
            toolName === 'check_gmail_live' ||
            toolName === 'check_calendar_live' ||
            toolName === 'search_drive_live'
          ) {
            setStatusNote('Reading live Google Workspace...');
          } else {
            appendActivity(
              toolName.replace(/_/g, ' '),
              String(args.goal || args.topic || args.command || args.subject || args.title || 'Triggered')
            );
            onLiveToolCallRef.current({
              id: String(msg.id || Date.now()),
              name: toolName,
              args,
            });
          }
        } else if (type === 'error') {
          const errText = String(msg.message || 'Live voice session error.');
          setErrorMessage(errText);
          setStatusNote(errText);
          setCallState('error');
        } else if (type === 'closed') {
          endCall();
        }
      };

      ws.onerror = () => {
        setErrorMessage('Live voice connection failed. Please retry.');
        setCallState('error');
      };

      ws.onclose = () => {
        setCallState((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone permission denied or audio device unavailable.';
      setErrorMessage(msg);
      setCallState('error');
      endCall();
    }
  };

  const startVisualCapture = async (mode: 'camera' | 'screen') => {
    if (videoSource === mode) {
      stopVisualStream();
      return;
    }
    if (callState !== 'live' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorMessage('Start Live Call first before enabling Camera or Screen share.');
      return;
    }

    stopVisualStream();
    setErrorMessage(null);

    try {
      const stream =
        mode === 'screen'
          ? await navigator.mediaDevices.getDisplayMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: 2 },
              audio: false,
            })
          : await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
              audio: false,
            });

      visualStreamRef.current = stream;
      setVideoSource(mode);

      const primaryTrack = stream.getVideoTracks()[0];
      if (primaryTrack) {
        primaryTrack.onended = () => stopVisualStream();
      }

      window.setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          void videoElRef.current.play();
        }
      }, 60);

      const canvas = document.createElement('canvas');
      videoTimerRef.current = window.setInterval(() => {
        const video = videoElRef.current;
        const ws = wsRef.current;
        if (!video || !ws || ws.readyState !== WebSocket.OPEN || video.videoWidth === 0) return;
        const maxW = mode === 'screen' ? 768 : 512;
        const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', mode === 'screen' ? 0.78 : 0.72);
        const base64 = dataUrl.split(',')[1] || '';
        if (base64) {
          ws.send(JSON.stringify({ type: 'video', data: base64 }));
        }
      }, 1000);
    } catch {
      setErrorMessage(
        mode === 'screen' ? 'Screen share was cancelled.' : 'Camera permission was denied.'
      );
    }
  };

  const handleSwitchPersona = (nextPersona: AiPersonaMode) => {
    onChangePersona(nextPersona);
    if (
      sessionMode === 'assistant' &&
      callState === 'live' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'context_update',
          persona: nextPersona,
          assistantName,
        })
      );
    }
  };

  const handleSendLiveText = () => {
    const clean = typedPing.trim();
    if (
      !clean ||
      sessionMode !== 'assistant' ||
      callState !== 'live' ||
      wsRef.current?.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    appendLine('user', clean);
    setTypedPing('');
  };

  const voiceChoices = REALISTIC_VOICE_PRESETS.reduce<Array<{ voice: string; label: string }>>(
    (acc, p) => {
      if (!acc.some((item) => item.voice === p.geminiVoice)) {
        acc.push({ voice: p.geminiVoice, label: `${p.label.split(' · ')[0]} (${p.geminiVoice})` });
      }
      return acc;
    },
    []
  );

  const isLive = callState === 'live';
  const isConnecting = callState === 'connecting';
  const ringScaleClass =
    isLive && aiSpeaking
      ? 'scale-105 border-emerald-500 bg-emerald-950 text-emerald-100 shadow-lg shadow-emerald-900/15'
      : isLive && micLevel > 0.08
        ? 'scale-105 border-teal-500 bg-slate-900 text-white shadow-lg shadow-teal-900/15'
        : isLive
          ? 'border-emerald-700 bg-slate-950 text-white'
          : 'border-slate-300 bg-white text-slate-900 hover:border-emerald-700';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Main Minimal Voice-First Stage */}
      <section className="rounded-3xl border border-slate-200 bg-white px-5 py-8 sm:px-10 sm:py-12">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              {sessionMode === 'interpreter' ? 'Live Interpreter' : `${assistantName} Live`}
            </span>
            <span>·</span>
            <span>{voiceName}</span>
          </div>
          <div className="flex items-center gap-2">
            {!workspaceAccessToken && (
              <button
                type="button"
                onClick={() => void onConnectWorkspace()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Mail className="h-3.5 w-3.5 text-emerald-700" />
                <span className="hidden sm:inline">Connect Workspace</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Voice call preferences"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50"
            >
              {showSettings ? (
                <X className="h-4 w-4" />
              ) : (
                <SlidersHorizontal className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Voice Settings Drawer (keeps primary view ultra-clean) */}
        {showSettings && (
          <div className="mt-5 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-medium text-slate-500">Mode</label>
              <select
                value={sessionMode}
                disabled={isLive || isConnecting}
                onChange={(e) => setSessionMode(e.target.value as LiveSessionMode)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-60"
              >
                <option value="assistant">AI Agent Live Call</option>
                <option value="interpreter">Speech Interpreter</option>
              </select>
            </div>

            {sessionMode === 'assistant' ? (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">Voice</label>
                  <select
                    value={voiceName}
                    disabled={isLive}
                    onChange={(e) => setVoiceName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-60"
                  >
                    {voiceChoices.map((v) => (
                      <option key={v.voice} value={v.voice}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">Persona</label>
                  <select
                    value={persona}
                    onChange={(e) => handleSwitchPersona(e.target.value as AiPersonaMode)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    {PERSONA_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">Reasoning</label>
                  <select
                    value={liveThinking}
                    disabled={isLive}
                    onChange={(e) =>
                      setLiveThinking(e.target.value as 'minimal' | 'low' | 'medium' | 'high')
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-60"
                  >
                    <option value="minimal">Instant</option>
                    <option value="low">Balanced</option>
                    <option value="medium">Deep</option>
                    <option value="high">Maximum</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500">
                    Target Language
                  </label>
                  <select
                    value={interpreterTargetLang}
                    disabled={isLive}
                    onChange={(e) => setInterpreterTargetLang(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-60"
                  >
                    {INTERPRETER_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={isLive}
                    onClick={() => setMirrorVoice((v) => !v)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-60"
                  >
                    {mirrorVoice ? 'Mirror My Voice: ON' : 'Preset Voice'}
                  </button>
                </div>
              </>
            )}

            {sessionMode === 'assistant' && (
              <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between border-t border-slate-200 pt-3">
                <span className="text-xs text-slate-600">
                  Proactive camera &amp; screen assistance (speaks only when helpful)
                </span>
                <button
                  type="button"
                  disabled={isLive}
                  onClick={() => setProactiveMode((v) => !v)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                    proactiveMode
                      ? 'bg-emerald-800 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {proactiveMode ? 'ON' : 'OFF'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Focal Centerpiece: Reactive Acoustic Ring */}
        <div className="mt-10 flex flex-col items-center text-center">
          <button
            type="button"
            onClick={() => (isLive || isConnecting ? endCall() : void startCall())}
            aria-label={isLive ? 'End Live Call' : 'Start Live Voice Call'}
            className={`relative flex h-44 w-44 flex-col items-center justify-center rounded-full border-2 transition-all duration-200 sm:h-48 sm:w-48 ${ringScaleClass}`}
          >
            {isLive ? (
              aiSpeaking ? (
                <Volume2 className="h-10 w-10 text-emerald-400" />
              ) : isMuted ? (
                <MicOff className="h-10 w-10 text-amber-400" />
              ) : (
                <Mic className="h-10 w-10 text-emerald-400" />
              )
            ) : sessionMode === 'interpreter' ? (
              <Languages className="h-10 w-10 text-emerald-800" />
            ) : (
              <PhoneCall className="h-10 w-10 text-emerald-800" />
            )}
            <span className="mt-3 font-display text-sm font-semibold">
              {isConnecting ? 'Connecting...' : isLive ? (aiSpeaking ? `${assistantName} Speaking` : 'Listening') : 'Start Live Call'}
            </span>

            {/* Acoustic bars */}
            <div className="mt-3 flex h-4 items-end gap-1" aria-hidden="true">
              {[0.35, 0.7, 1, 0.75, 0.45].map((m, idx) => {
                const energy = isLive ? (aiSpeaking ? 0.75 : Math.max(0.15, micLevel)) : 0.12;
                const pct = Math.max(20, Math.min(100, Math.round(energy * m * 100)));
                return (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-100 ${
                      isLive ? 'bg-emerald-400' : 'bg-slate-300'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                );
              })}
            </div>
          </button>

          <p className="mt-6 max-w-md text-sm font-medium text-slate-700">{statusNote}</p>

          {errorMessage && (
            <p className="mt-3 max-w-md rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
              {errorMessage}
            </p>
          )}

          {/* Thumb-Friendly Primary Control Bar */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            {!isLive && !isConnecting ? (
              <button
                type="button"
                onClick={() => void startCall()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-emerald-800 px-7 py-3 text-sm font-semibold text-white transition hover:bg-emerald-900"
              >
                <PhoneCall className="h-4 w-4" />
                Start Always-Ready Call
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                    isMuted
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isMuted ? 'Unmute' : 'Mute'}
                </button>

                {sessionMode === 'assistant' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void startVisualCapture('camera')}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                        videoSource === 'camera'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {videoSource === 'camera' ? (
                        <Camera className="h-4 w-4" />
                      ) : (
                        <CameraOff className="h-4 w-4" />
                      )}
                      Camera
                    </button>

                    <button
                      type="button"
                      onClick={() => void startVisualCapture('screen')}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                        videoSource === 'screen'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {videoSource === 'screen' ? (
                        <Monitor className="h-4 w-4" />
                      ) : (
                        <MonitorOff className="h-4 w-4" />
                      )}
                      Screen
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={endCall}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-5 py-2 text-xs font-semibold text-white transition hover:bg-rose-700"
                >
                  <PhoneOff className="h-4 w-4" />
                  End Call
                </button>
              </>
            )}
          </div>
        </div>

        {/* Live Camera / Screen Preview (shown only when active) */}
        {videoSource !== 'off' && (
          <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
            <video
              ref={videoElRef}
              autoPlay
              playsInline
              muted
              className="mx-auto max-h-56 w-full object-contain"
            />
          </div>
        )}

        {/* Quiet Type-in-Call Bar (shown when live) */}
        {isLive && sessionMode === 'assistant' && (
          <div className="mt-7 flex gap-2 border-t border-slate-100 pt-5">
            <input
              type="text"
              value={typedPing}
              onChange={(e) => setTypedPing(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSendLiveText();
              }}
              placeholder="Or type quietly into the live call..."
              className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              disabled={!typedPing.trim()}
              onClick={handleSendLiveText}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </div>
        )}
      </section>

      {/* Proof-of-Work Activity Strip (appears ONLY when agent tools run mid-call) */}
      {liveActivities.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white px-5 py-4">
          <p className="text-xs font-semibold text-slate-500">Live Agent Activity</p>
          <div className="mt-2.5 divide-y divide-slate-100">
            {liveActivities.map((act) => (
              <div key={act.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span className="font-medium capitalize text-slate-900">{act.label}</span>
                  <span className="truncate text-slate-600">{act.detail}</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                  {act.time}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Web Search Citations (appears ONLY when mid-call search ran) */}
      {liveSearchCitations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Globe className="h-3.5 w-3.5 text-emerald-700" />
            Live Web Citations
          </p>
          <div className="mt-3 space-y-3">
            {liveSearchCitations.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <p className="text-xs font-semibold text-slate-900">{item.query}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{item.answer}</p>
                {item.sources.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.sources.slice(0, 4).map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline"
                      >
                        {s.title}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Clean Minimal Transcript Feed (appears once conversation begins) */}
      {(transcripts.length > 0 || liveInputDraft || liveOutputDraft) && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Live Transcript
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {transcripts.length} turns
            </span>
          </div>
          <div className="mt-3 max-h-72 space-y-2.5 overflow-y-auto pr-1">
            {transcripts.map((line) => (
              <div
                key={line.id}
                className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  line.speaker === 'user'
                    ? 'ml-8 bg-slate-900 text-white'
                    : line.speaker === 'assistant'
                      ? 'mr-8 border border-slate-200 bg-slate-50 text-slate-900'
                      : 'text-center text-slate-500'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] opacity-70">
                  <span className="font-semibold">
                    {line.speaker === 'user' ? 'You' : line.speaker === 'assistant' ? assistantName : 'System'}
                  </span>
                  <span className="font-mono tabular-nums">{line.time}</span>
                </div>
                <p>{line.text}</p>
              </div>
            ))}
            {liveInputDraft && (
              <div className="ml-8 rounded-xl bg-slate-800/80 px-3.5 py-2 text-xs italic text-slate-100">
                {liveInputDraft}...
              </div>
            )}
            {liveOutputDraft && (
              <div className="mr-8 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-slate-900">
                {liveOutputDraft}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
