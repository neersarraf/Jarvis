import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Camera,
  CameraOff,
  ExternalLink,
  Eye,
  Globe,
  Languages,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneCall,
  PhoneOff,
  Send,
  Sparkles,
  Volume2,
  Waves,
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
  onLiveToolCall: (event: LiveToolCallEvent) => void;
}

const PERSONA_OPTIONS: { id: AiPersonaMode; label: string; hint: string }[] = [
  { id: 'companion', label: 'Human Companion', hint: 'Warm, natural friend + smart Jarvis' },
  { id: 'executive', label: 'Executive Pro', hint: 'Sharp, fast chief-of-staff style' },
  { id: 'tutor', label: 'Study & Interview Coach', hint: 'Step-by-step teacher & mock interviewer' },
  { id: 'coder', label: 'Tech & Coding Partner', hint: 'Architecture, debugging & logic help' },
  { id: 'wellness', label: 'Calm Wellness Buddy', hint: 'Empathetic, grounding & supportive' },
];

const INTERPRETER_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'bn', label: 'Bengali (বাংলা)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
  { code: 'te', label: 'Telugu (తెలుగు)' },
  { code: 'gu', label: 'Gujarati (ગુજરાતી)' },
  { code: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'ur', label: 'Urdu (اردو)' },
  { code: 'ar', label: 'Arabic (العربية)' },
  { code: 'es', label: 'Spanish (Español)' },
  { code: 'fr', label: 'French (Français)' },
  { code: 'de', label: 'German (Deutsch)' },
  { code: 'ja', label: 'Japanese (日本語)' },
  { code: 'ko', label: 'Korean (한국어)' },
  { code: 'zh', label: 'Chinese (中文)' },
  { code: 'ru', label: 'Russian (Русский)' },
];

function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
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
  onLiveToolCall,
}: LiveVoiceCallStudioProps) {
  const [sessionMode, setSessionMode] = useState<LiveSessionMode>('assistant');
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'live' | 'error'>('idle');
  const [statusNote, setStatusNote] = useState('Ready for full-duplex real-time human voice talk');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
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

  const appendLine = useCallback((speaker: LiveTranscriptLine['speaker'], text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    setTranscripts((prev) => [
      ...prev.slice(-36),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, speaker, text: clean, time },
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
    setStatusNote('Call ended — tap Start anytime');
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
        ? 'Connecting Real-Time Speech Interpreter (70+ Languages)...'
        : 'Connecting to Gemini 4 Live Neural Voice...'
    );

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      micStreamRef.current = micStream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;
      const outputCtx = new AudioContext({ sampleRate: 24000 });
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
          if (sessionMode === 'interpreter') {
            const langName =
              INTERPRETER_LANGUAGES.find((l) => l.code === interpreterTargetLang)?.label ||
              interpreterTargetLang.toUpperCase();
            setStatusNote(`Live Interpreter Active → ${langName} (${String(msg.voiceName || 'Voice Mirror')})`);
            appendLine('system', `Live Speech Interpreter connected → Translating your voice live into ${langName}.`);
          } else {
            setStatusNote(
              `Live Full-Duplex Connected (${String(msg.voiceName || voiceName)}) — Boliye, main sun raha hoon!`
            );
            appendLine(
              'system',
              `Live Call connected with ${assistantName} (${String(msg.voiceName || voiceName)}). Live Google Search + Phone Tools + Camera/Screen ready!`
            );
          }

          const srcNode = inputCtx.createMediaStreamSource(micStream);
          const procNode = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = procNode;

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
            setMicLevel(Math.min(1, rms * 6.5));

            const b64 = float32ToPcm16Base64(channelData);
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
            appendLine('assistant', `${outputBufferRef.current.trim()} (interrupted)`);
            outputBufferRef.current = '';
            setLiveOutputDraft('');
          }
          setStatusNote('Barge-in detected — listening to you!');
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
              ? 'Speak any language — instant voice translation active'
              : 'Listening — speak naturally or interrupt anytime'
          );
        } else if (type === 'live_search_result') {
          const query = String(msg.query || '');
          const answer = String(msg.answer || '');
          const sources = Array.isArray(msg.sources)
            ? (msg.sources as Array<{ title: string; url: string }>)
            : [];
          setLiveSearchCitations((prev) => [{ query, answer, sources }, ...prev].slice(0, 4));
          appendLine('system', `Google Search Live: "${query}" (${sources.length} sources)`);
        } else if (type === 'tool_call') {
          const toolName = String(msg.name || '');
          const args = (msg.args && typeof msg.args === 'object' ? msg.args : {}) as Record<
            string,
            unknown
          >;
          if (toolName === 'search_web_live') {
            setStatusNote(`Searching Google live: "${String(args.query || '')}"...`);
          } else {
            appendLine('system', `Live Action triggered: ${toolName}`);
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
        setErrorMessage('Live WebSocket connection failed. Check network or server status.');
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
    if (sessionMode === 'interpreter') {
      setErrorMessage('Camera & Screen Share work in Live AI Call mode.');
      return;
    }
    if (callState !== 'live' || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setErrorMessage('Pehle Start Live Call dabayein, phir Camera ya Screen Share ON karein.');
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

      // Auto-stop if user clicks Chrome's native "Stop sharing" button
      const primaryTrack = stream.getVideoTracks()[0];
      if (primaryTrack) {
        primaryTrack.onended = () => {
          stopVisualStream();
        };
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
        mode === 'screen'
          ? 'Screen share cancel ya deny ho gaya.'
          : 'Camera permission deny hui — browser settings me camera allow karein.'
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
      appendLine('system', `Switched live persona to ${nextPersona}`);
    }
  };

  const handleSendLiveText = () => {
    const clean = typedPing.trim();
    if (
      !clean ||
      sessionMode !== 'assistant' ||
      callState !== 'live' ||
      wsRef.current?.readyState !== WebSocket.OPEN
    )
      return;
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

  return (
    <div className="space-y-5">
      {/* Mode Switcher: Live AI Call vs Live Speech Interpreter */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={callState === 'live' || callState === 'connecting'}
          onClick={() => setSessionMode('assistant')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition disabled:opacity-60 ${
            sessionMode === 'assistant'
              ? 'bg-emerald-800 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Waves className="h-4 w-4" />
          Live AI Voice &amp; Screen Call
        </button>
        <button
          type="button"
          disabled={callState === 'live' || callState === 'connecting'}
          onClick={() => setSessionMode('interpreter')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition disabled:opacity-60 ${
            sessionMode === 'interpreter'
              ? 'bg-indigo-700 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Languages className="h-4 w-4" />
          Real-Time Speech Interpreter (70+ Langs)
        </button>
      </div>

      {/* Hero Full-Duplex Call Control Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <div
              className={`inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                sessionMode === 'interpreter'
                  ? 'bg-indigo-50 text-indigo-800'
                  : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              {sessionMode === 'interpreter' ? (
                <>
                  <Languages className="h-3.5 w-3.5" />
                  Live Speech-to-Speech Interpreter · Gemini 4 Live Translate
                </>
              ) : (
                <>
                  <Waves className="h-3.5 w-3.5" />
                  Real-Time Full-Duplex AI Call · Live Google Search + Camera + Screen
                </>
              )}
            </div>
            <h2 className="font-display text-xl font-bold text-slate-950">
              {sessionMode === 'interpreter'
                ? 'Live Voice Interpreter — Boliye Hindi, Suniye Kisi Bhi Bhasha Me'
                : `${assistantName} Live Talk — Bilkul Insaan Ki Tarah Baat Karein`}
            </h2>
            <p className="text-sm text-slate-600">
              {sessionMode === 'interpreter'
                ? 'Aap apni bhasha me normally boliye — AI turant aapki hi awaaz (Voice Mirroring) ya HD voice me English, Spanish, Arabic, French, Japanese ya Indian languages me translate karke bol dega!'
                : 'Lagatar baat karein, beech me tok dein, live Google Search se taaza news/weather/score puchhein, aur Camera ya Screen dikha kar turant samjhein.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {callState !== 'live' && callState !== 'connecting' ? (
              <button
                type="button"
                onClick={() => void startCall()}
                className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white shadow-sm transition ${
                  sessionMode === 'interpreter'
                    ? 'bg-indigo-700 hover:bg-indigo-800'
                    : 'bg-emerald-800 hover:bg-emerald-900'
                }`}
              >
                <PhoneCall className="h-4 w-4" />
                {sessionMode === 'interpreter' ? 'Start Live Interpreter' : 'Start Live Voice Call'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
                    isMuted
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isMuted ? 'Muted' : 'Mic Live'}
                </button>

                {sessionMode === 'assistant' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void startVisualCapture('camera')}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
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
                      {videoSource === 'camera' ? 'Camera ON' : 'Camera'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void startVisualCapture('screen')}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
                        videoSource === 'screen'
                          ? 'border-sky-300 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {videoSource === 'screen' ? (
                        <Monitor className="h-4 w-4" />
                      ) : (
                        <MonitorOff className="h-4 w-4" />
                      )}
                      {videoSource === 'screen' ? 'Screen Live' : 'Share Screen'}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={endCall}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700"
                >
                  <PhoneOff className="h-4 w-4" />
                  End
                </button>
              </>
            )}
          </div>
        </div>

        {/* Live Audio Waveform + Status Bar */}
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-950 p-4 text-white">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                  callState === 'live'
                    ? aiSpeaking
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-sky-500/20 text-sky-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {aiSpeaking ? <Volume2 className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {callState === 'live'
                    ? aiSpeaking
                      ? sessionMode === 'interpreter'
                        ? 'Speaking Translated Audio'
                        : `${assistantName} Speaking (Interrupt Anytime)`
                      : isMuted
                        ? 'Microphone Muted'
                        : 'Listening in 16kHz Noise-Cancelled HD Audio'
                    : callState === 'connecting'
                      ? 'Connecting Neural Stream...'
                      : 'Standby'}
                </p>
                <p className="text-sm font-medium text-slate-100">{statusNote}</p>
              </div>
            </div>

            <div className="flex h-8 items-end gap-1" aria-hidden="true">
              {[0.25, 0.45, 0.75, 1, 0.8, 0.55, 0.9, 0.65, 0.4, 0.7, 0.5, 0.3].map((mult, idx) => {
                const energy = callState === 'live' ? (aiSpeaking ? 0.65 : micLevel) : 0.08;
                const h = Math.max(15, Math.min(100, Math.round(energy * mult * 100)));
                return (
                  <span
                    key={idx}
                    style={{ height: `${h}%` }}
                    className={`w-1.5 rounded-full transition-all duration-100 ${
                      aiSpeaking
                        ? 'bg-emerald-400'
                        : callState === 'live'
                          ? 'bg-sky-400'
                          : 'bg-slate-700'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {errorMessage && (
            <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {errorMessage}
            </p>
          )}
        </div>

        {/* Mode-Specific Controls */}
        {sessionMode === 'interpreter' ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Translate Spoken Voice Into
              </label>
              <select
                value={interpreterTargetLang}
                disabled={callState === 'live'}
                onChange={(e) => setInterpreterTargetLang(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 disabled:opacity-60"
              >
                {INTERPRETER_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Mirror My Own Voice
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {mirrorVoice
                    ? 'ON — Aapki awaaz jaisi tone me translate karega'
                    : `OFF — Preset voice (${voiceName}) use karega`}
                </p>
              </div>
              <button
                type="button"
                disabled={callState === 'live'}
                onClick={() => setMirrorVoice((prev) => !prev)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                  mirrorVoice
                    ? 'bg-indigo-700 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                {mirrorVoice ? 'Voice Mirror ON' : 'Preset Voice'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Live Neural Voice
              </label>
              <select
                value={voiceName}
                disabled={callState === 'live'}
                onChange={(e) => setVoiceName(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 disabled:opacity-60"
              >
                {voiceChoices.map((v) => (
                  <option key={v.voice} value={v.voice}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Live Brain Thinking
              </label>
              <select
                value={liveThinking}
                disabled={callState === 'live'}
                onChange={(e) =>
                  setLiveThinking(e.target.value as 'minimal' | 'low' | 'medium' | 'high')
                }
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 disabled:opacity-60"
              >
                <option value="minimal">Ultra-Fast Human Talk (Instant)</option>
                <option value="low">Smart Balanced (Low Thinking)</option>
                <option value="medium">Deep Reasoning (Medium)</option>
                <option value="high">Maximum Genius (High Thinking)</option>
              </select>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                AI Persona (Live Switchable)
              </label>
              <select
                value={persona}
                onChange={(e) => handleSwitchPersona(e.target.value as AiPersonaMode)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
              >
                {PERSONA_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5 text-emerald-700" />
                  Proactive Eye
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Khud dekh kar help kare
                </p>
              </div>
              <button
                type="button"
                disabled={callState === 'live'}
                onClick={() => setProactiveMode((prev) => !prev)}
                className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-60 ${
                  proactiveMode
                    ? 'bg-emerald-800 text-white'
                    : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                {proactiveMode ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Live Transcript + Live Visual Eye & Live Web Citations */}
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-950 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-700" />
              {sessionMode === 'interpreter' ? 'Live Interpretation Log' : 'Live Call Transcript'}
            </h3>
            <span className="text-[11px] text-slate-500">{transcripts.length} messages</span>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {transcripts.length === 0 && !liveInputDraft && !liveOutputDraft ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                {sessionMode === 'interpreter'
                  ? '"Start Live Interpreter" dabayein aur Hindi/Hinglish/English boliye — turant target language me bol kar sunayega.'
                  : '"Start Live Voice Call" dabayein aur seedha Hinglish ya English me baat shuru karein — live weather, IPL score, screen help, ya phone commands sab chalenge!'}
              </div>
            ) : (
              <>
                {transcripts.map((line) => (
                  <div
                    key={line.id}
                    className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                      line.speaker === 'user'
                        ? 'ml-8 bg-slate-900 text-white'
                        : line.speaker === 'assistant'
                          ? 'mr-8 border border-emerald-200 bg-emerald-50/70 text-slate-900'
                          : 'bg-slate-100 text-slate-600 text-center'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] opacity-70 mb-0.5">
                      <span className="font-semibold uppercase">
                        {line.speaker === 'user'
                          ? 'You'
                          : line.speaker === 'assistant'
                            ? sessionMode === 'interpreter'
                              ? 'Translated'
                              : assistantName
                            : 'System'}
                      </span>
                      <span>{line.time}</span>
                    </div>
                    <p>{line.text}</p>
                  </div>
                ))}

                {liveInputDraft && (
                  <div className="ml-8 rounded-lg bg-slate-800/80 px-3.5 py-2 text-xs text-slate-100 italic">
                    You: {liveInputDraft}...
                  </div>
                )}

                {liveOutputDraft && (
                  <div className="mr-8 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950">
                    {sessionMode === 'interpreter' ? 'Translated' : assistantName}: {liveOutputDraft}
                  </div>
                )}
              </>
            )}
          </div>

          {sessionMode === 'assistant' && (
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                value={typedPing}
                disabled={callState !== 'live'}
                onChange={(e) => setTypedPing(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendLiveText();
                }}
                placeholder={
                  callState === 'live'
                    ? 'Type a quick note or question into the live call...'
                    : 'Start Live Call to send voice or text...'
                }
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-50"
              />
              <button
                type="button"
                disabled={callState !== 'live' || !typedPing.trim()}
                onClick={handleSendLiveText}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Live Camera/Screen Preview + Mid-Call Google Search Sources */}
        <div className="lg:col-span-2 space-y-4">
          {sessionMode === 'assistant' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-sm font-semibold text-slate-900">
                  Live Camera &amp; Screen Eye
                </h4>
                <span className="text-[11px] font-medium text-slate-500">
                  {videoSource === 'camera'
                    ? 'Camera 1 FPS'
                    : videoSource === 'screen'
                      ? 'Screen 1 FPS'
                      : 'Off'}
                </span>
              </div>
              {videoSource !== 'off' ? (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                  <video
                    ref={videoElRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-44 w-full object-contain"
                  />
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                  Call ke dauran &ldquo;Camera&rdquo; ya &ldquo;Share Screen&rdquo; dabayein — {assistantName} aapka screen, code, bill, ya notes live dekh kar samjha sakta hai!
                </div>
              )}
            </div>
          )}

          {liveSearchCitations.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
              <h4 className="font-display text-sm font-semibold text-emerald-950 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-emerald-700" />
                Live Google Search Results
              </h4>
              {liveSearchCitations.map((item, idx) => (
                <div key={idx} className="rounded-lg border border-emerald-200/80 bg-white p-2.5 text-xs space-y-1.5">
                  <p className="font-semibold text-slate-900">{item.query}</p>
                  <p className="text-slate-600">{item.answer}</p>
                  {item.sources.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {item.sources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-emerald-100 hover:text-emerald-900"
                        >
                          {src.title}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h4 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Brain className="h-4 w-4 text-emerald-700" />
              Live Superpowers Active
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-600">
              <li>• Live Google Search: Call ke beech taaza news, weather, cricket score ya rates puchhein.</li>
              <li>• Instant Barge-In: Beech me boliye, {assistantName} turant ruk kar sunega.</li>
              <li>• Live Screen + Camera: Code errors, PDFs, bills ya dawai live dikha kar samjhein.</li>
              <li>• 70+ Language Voice Mirror: Real-time speech-to-speech translator built-in.</li>
              <li>• Memory Aware: Aapki {memories.length} personal memories pehle se yaad hain.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
