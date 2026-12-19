import React, { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Brain,
  Camera,
  CheckCircle2,
  Cloud,
  CloudOff,
  FileText,
  Flame,
  Languages,
  LogOut,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  computeReminderDueAtMs,
  formatExpenseSummary,
  inferExpenseCategory,
  inferMemoryCategory,
  todayIsoDate,
  type ExpenseCategory,
  type ExpenseEntry,
  type HabitEntry,
  type MemoryCategory,
  type MemoryFact,
  type PendingMessageDraft,
  type ScheduledReminder,
} from '../engine/personalVault';
import {
  analyzeFileWithJarvis,
  analyzeImageWithJarvisVision,
  translateWithJarvis,
} from '../services/jarvisApi';

type SuiteTab = 'vision' | 'translator' | 'memory' | 'tracker' | 'reminders';

const TARGET_LANGUAGES = [
  'English',
  'Hindi',
  'Hinglish',
  'Bengali',
  'Marathi',
  'Tamil',
  'Gujarati',
  'Punjabi',
  'Arabic',
  'French',
  'Spanish',
  'Japanese',
];

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'food',
  'transport',
  'bills',
  'shopping',
  'health',
  'other',
];

export interface SuperAssistantSuiteProps {
  initialTab?: SuiteTab;
  initialVisionPrompt?: string;
  initialTranslateText?: string;
  initialTranslateLang?: string;
  assistantName: string;
  speechLocale: string;
  cloudUser: User | null;
  cloudSyncBusy: boolean;
  cloudError: string | null;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  onPushLocalToCloud: () => void;
  memories: MemoryFact[];
  onAddMemory: (key: string, fact: string, category: MemoryCategory) => void;
  onDeleteMemory: (id: string) => void;
  expenses: ExpenseEntry[];
  onAddExpense: (amount: number, category: ExpenseCategory, note: string) => void;
  onDeleteExpense: (id: string) => void;
  habits: HabitEntry[];
  onAddHabit: (name: string) => void;
  onCheckHabitToday: (id: string) => void;
  onDeleteHabit: (id: string) => void;
  scheduledReminders: ScheduledReminder[];
  onScheduleReminder: (title: string, dueAtMs: number) => void;
  onCompleteReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  pendingDraft: PendingMessageDraft | null;
  onConfirmDraft: () => void;
  onCancelDraft: () => void;
  onSpeakText: (text: string) => void;
}

export function SuperAssistantSuite({
  initialTab = 'vision',
  initialVisionPrompt,
  initialTranslateText,
  initialTranslateLang,
  assistantName,
  speechLocale,
  cloudUser,
  cloudSyncBusy,
  cloudError,
  onSignInGoogle,
  onSignOutGoogle,
  onPushLocalToCloud,
  memories,
  onAddMemory,
  onDeleteMemory,
  expenses,
  onAddExpense,
  onDeleteExpense,
  habits,
  onAddHabit,
  onCheckHabitToday,
  onDeleteHabit,
  scheduledReminders,
  onScheduleReminder,
  onCompleteReminder,
  onDeleteReminder,
  pendingDraft,
  onConfirmDraft,
  onCancelDraft,
  onSpeakText,
}: SuperAssistantSuiteProps) {
  const [activeTab, setActiveTab] = useState<SuiteTab>(initialTab);

  // Camera Vision & PDF/Document Reader State
  const [visionPrompt, setVisionPrompt] = useState(
    initialVisionPrompt || 'Is file ya photo me kya hai? Key points aur action items simple Hinglish me samjhao.'
  );
  const [visionPreviewUrl, setVisionPreviewUrl] = useState<string | null>(null);
  const [visionImageBase64, setVisionImageBase64] = useState<string | null>(null);
  const [visionMimeType, setVisionMimeType] = useState<string>('image/jpeg');
  const [visionFileName, setVisionFileName] = useState<string>('');
  const [visionDocType, setVisionDocType] = useState<string>('');
  const [visionKeyPoints, setVisionKeyPoints] = useState<string[]>([]);
  const [visionActionItems, setVisionActionItems] = useState<string[]>([]);
  const [visionAnswer, setVisionAnswer] = useState<string>('');
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Translator State
  const [translateInput, setTranslateInput] = useState(
    initialTranslateText || 'Mujhe station jaane ka rasta bataiye'
  );
  const [targetLang, setTargetLang] = useState(initialTranslateLang || 'English');
  const [translatedText, setTranslatedText] = useState('');
  const [pronunciationHint, setPronunciationHint] = useState('');
  const [translateLoading, setTranslateLoading] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);

  // Memory Form State
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryFact, setMemoryFact] = useState('');
  const [memorySearch, setMemorySearch] = useState('');

  // Expense & Habit Form State
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseNote, setExpenseNote] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('food');
  const [newHabitName, setNewHabitName] = useState('');

  // Speaking Reminder Form State
  const [reminderTitle, setReminderTitle] = useState('');
  const [reminderDelayMin, setReminderDelayMin] = useState('5');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialVisionPrompt) setVisionPrompt(initialVisionPrompt);
  }, [initialVisionPrompt]);

  useEffect(() => {
    if (initialTranslateText) setTranslateInput(initialTranslateText);
    if (initialTranslateLang) setTargetLang(initialTranslateLang);
  }, [initialTranslateText, initialTranslateLang]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startWebcam = async () => {
    setVisionError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVisionError('Browser camera access available nahi hai. Photo upload button use karein.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setVisionError('Camera permission nahi mili. Photo upload karke try karein.');
    }
  };

  const captureFromWebcam = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const maxW = 960;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    canvas.width = Math.max(320, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(240, Math.round((video.videoHeight || 480) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const base64 = dataUrl.split(',')[1] || '';
    setVisionPreviewUrl(dataUrl);
    setVisionImageBase64(base64);
    setVisionMimeType('image/jpeg');
    setVisionFileName('camera-capture.jpg');
    setVisionDocType('');
    setVisionKeyPoints([]);
    setVisionActionItems([]);
    stopWebcam();
  };

  const handleUploadVisionFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 11 * 1024 * 1024) {
      setVisionError('File 11MB se chhoti honi chahiye.');
      return;
    }
    setVisionError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) return;
      const base64 = result.slice(commaIdx + 1);
      const mime = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      setVisionPreviewUrl(mime.startsWith('image/') ? result : null);
      setVisionImageBase64(base64);
      setVisionMimeType(mime);
      setVisionFileName(file.name);
      setVisionDocType('');
      setVisionKeyPoints([]);
      setVisionActionItems([]);
    };
    reader.readAsDataURL(file);
  };

  const handleAnalyzeVision = async () => {
    if (!visionImageBase64) {
      setVisionError('Pehle camera se photo click karein ya PDF / Photo / Document upload karein.');
      return;
    }
    setVisionLoading(true);
    setVisionError(null);
    try {
      const isDocumentOrNonImage =
        !visionMimeType.startsWith('image/') ||
        /pdf|bill|resume|report|summary|key point|action|contract|invoice/i.test(visionPrompt);

      if (isDocumentOrNonImage) {
        const res = await analyzeFileWithJarvis({
          fileBase64: visionImageBase64,
          mimeType: visionMimeType,
          fileName: visionFileName || 'uploaded-file',
          prompt: visionPrompt,
          assistantName,
          locale: speechLocale,
        });
        setVisionDocType(res.documentType);
        setVisionAnswer(res.spokenSummary);
        setVisionKeyPoints(res.keyPoints);
        setVisionActionItems(res.actionItems);
        onSpeakText(res.spokenSummary);
      } else {
        const res = await analyzeImageWithJarvisVision({
          imageBase64: visionImageBase64,
          mimeType: visionMimeType,
          prompt: visionPrompt,
          assistantName,
          locale: speechLocale,
        });
        setVisionDocType('Camera Vision');
        setVisionAnswer(res.answer);
        setVisionKeyPoints([]);
        setVisionActionItems([]);
        onSpeakText(res.answer);
      }
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : 'File/Vision analysis failed.');
    } finally {
      setVisionLoading(false);
    }
  };

  const handleRunTranslate = async () => {
    if (!translateInput.trim()) return;
    setTranslateLoading(true);
    setTranslateError(null);
    try {
      const res = await translateWithJarvis({
        text: translateInput.trim(),
        targetLanguage: targetLang,
      });
      setTranslatedText(res.translatedText);
      setPronunciationHint(res.pronunciationHint || '');
      onSpeakText(res.translatedText);
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslateLoading(false);
    }
  };

  const todaySummary = formatExpenseSummary(expenses, 'today');
  const monthSummary = formatExpenseSummary(expenses, 'month');
  const todayStr = todayIsoDate();

  const filteredMemories = memories.filter((m) => {
    const q = memorySearch.trim().toLowerCase();
    if (!q) return true;
    return m.key.toLowerCase().includes(q) || m.fact.toLowerCase().includes(q);
  });

  const tabs: { id: SuiteTab; label: string; icon: typeof Camera; count?: number }[] = [
    { id: 'vision', label: 'Vision & PDF Reader', icon: Camera },
    { id: 'translator', label: 'Live Translator', icon: Languages },
    { id: 'memory', label: 'Memory Vault', icon: Brain, count: memories.length },
    { id: 'tracker', label: 'Expenses & Habits', icon: Wallet, count: expenses.length + habits.length },
    {
      id: 'reminders',
      label: 'Speaking Reminders',
      icon: BellRing,
      count: scheduledReminders.filter((r) => r.status === 'pending').length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Cloud Sync Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                cloudUser ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {cloudUser ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-950">
                {cloudUser ? 'Firebase Cloud Sync Active' : 'Cloud Backup & Multi-Device Sync'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {cloudUser
                  ? `Signed in as ${cloudUser.email ?? cloudUser.displayName ?? 'Verified User'} · ${memories.length} memories, ${expenses.length} expenses, ${habits.length} habits synced privately.`
                  : 'Sign in with Google to back up your Personal Memories, Expenses, Habits, and Speaking Reminders safely in Firestore.'}
              </p>
              {cloudError && (
                <p className="mt-1.5 text-xs font-medium text-rose-600">{cloudError}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {cloudUser ? (
              <>
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={onPushLocalToCloud}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${cloudSyncBusy ? 'animate-spin' : ''}`} />
                  Sync Local Now
                </button>
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={cloudSyncBusy}
                onClick={onSignInGoogle}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Cloud className="h-3.5 w-3.5" />
                {cloudSyncBusy ? 'Connecting...' : 'Sign in with Google'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Pending Smart Draft Confirmation Card */}
      {pendingDraft && (
        <section className="rounded-xl border border-amber-300 bg-amber-50/80 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                Smart Draft Ready · {pendingDraft.channel.toUpperCase()}
              </p>
              <p className="text-sm font-medium text-slate-900">
                To: {pendingDraft.target || 'Recipient'}
                {pendingDraft.subject ? ` · Subject: ${pendingDraft.subject}` : ''}
              </p>
              <p className="text-sm text-slate-700 italic">&ldquo;{pendingDraft.message}&rdquo;</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onConfirmDraft}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-900"
              >
                <Send className="h-3.5 w-3.5" />
                Haan, Bhej Do
              </button>
              <button
                type="button"
                onClick={onCancelDraft}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Feature Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-emerald-800 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                    active ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CAMERA VISION & PDF / DOCUMENT AI READER */}
      {activeTab === 'vision' && (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-950">
                Vision &amp; PDF / Document Reader (&ldquo;Dekh &amp; Padh Kar Batao&rdquo;)
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Koi bhi PDF report, bill, resume, book page, audio note, screenshot, ya photo upload/capture karein — Jarvis deep-read karke key points aur action items bol kar sunayega!
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startWebcam()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Open Live Camera
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={captureFromWebcam}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-900"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Capture Frame
                  </button>
                  <button
                    type="button"
                    onClick={stopWebcam}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
                  >
                    Stop Camera
                  </button>
                </>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Upload PDF / Photo / Doc
                <input
                  type="file"
                  accept="image/*,application/pdf,audio/*,.txt,.csv,.md,.json"
                  onChange={handleUploadVisionFile}
                  className="hidden"
                />
              </label>
            </div>

            {cameraActive && (
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-60 w-full object-cover"
                />
              </div>
            )}

            {visionPreviewUrl && !cameraActive && (
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                <img
                  src={visionPreviewUrl}
                  alt="Captured for Jarvis AI Vision"
                  className="max-h-64 w-full object-contain"
                />
              </div>
            )}

            {!visionPreviewUrl && visionImageBase64 && !cameraActive && (
              <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
                <FileText className="h-6 w-6 text-emerald-700 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {visionFileName || 'Attached File Ready'}
                  </p>
                  <p className="text-[11px] text-slate-600">{visionMimeType}</p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Jarvis se kya puchhna hai?
              </label>
              <input
                type="text"
                value={visionPrompt}
                onChange={(e) => setVisionPrompt(e.target.value)}
                placeholder="e.g., Is PDF ka summary aur due amount batao / Is resume ko improve karo"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            {visionError && <p className="text-xs font-medium text-rose-600">{visionError}</p>}

            <button
              type="button"
              disabled={visionLoading || !visionImageBase64}
              onClick={() => void handleAnalyzeVision()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {visionLoading ? 'AI Deep-Read Kar Raha Hai...' : 'Analyze with Jarvis AI'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h4 className="font-display text-sm font-semibold text-slate-900">
                    Jarvis AI Analysis
                  </h4>
                  {visionDocType && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      {visionDocType}
                    </span>
                  )}
                </div>
                {visionAnswer && (
                  <button
                    type="button"
                    onClick={() => onSpeakText(visionAnswer)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Speak Again
                  </button>
                )}
              </div>

              {visionAnswer ? (
                <div className="space-y-3">
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-sm leading-relaxed text-slate-800">
                    {visionAnswer}
                  </p>

                  {visionKeyPoints.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Key Takeaways
                      </p>
                      <ul className="space-y-1 text-xs text-slate-700">
                        {visionKeyPoints.map((pt, i) => (
                          <li key={i}>• {pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {visionActionItems.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                        Action Items / Next Steps
                      </p>
                      <ul className="space-y-1 text-xs text-amber-950">
                        {visionActionItems.map((act, i) => (
                          <li key={i}>→ {act}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                  Koi bhi PDF, Bill, Resume, Book Page, ya Photo upload/capture karke &ldquo;Analyze with Jarvis AI&rdquo; dabayein — Jarvis poora padh kar summary, key points aur action items bol kar sunayega.
                </div>
              )}
            </div>

            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Supports: <span className="font-medium text-slate-900">PDF, Photos, Screenshots, Audio Notes, TXT &amp; CSV</span> (up to 11 MB).
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: LIVE VOICE TRANSLATOR */}
      {activeTab === 'translator' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-950">
              Live Voice Translator (Interpreter Mode)
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Kisi bhi sentence ko turant dusri bhasha me translate karke bol kar sunayein.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-700">
                Original Sentence (Hindi / Hinglish / English)
              </label>
              <textarea
                rows={4}
                value={translateInput}
                onChange={(e) => setTranslateInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                placeholder="Type or speak something to translate..."
              />
              <div className="flex items-center gap-2">
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-emerald-700 focus:outline-none"
                >
                  {TARGET_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      Translate to: {lang}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={translateLoading || !translateInput.trim()}
                  onClick={() => void handleRunTranslate()}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900 disabled:opacity-50"
                >
                  <Languages className="h-3.5 w-3.5" />
                  {translateLoading ? 'Translating...' : 'Translate & Speak'}
                </button>
              </div>
              {translateError && <p className="text-xs font-medium text-rose-600">{translateError}</p>}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {targetLang} Output
                  </span>
                  {translatedText && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(translatedText)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Speak
                    </button>
                  )}
                </div>
                {translatedText ? (
                  <>
                    <p className="text-base font-medium text-slate-950">{translatedText}</p>
                    {pronunciationHint && (
                      <p className="text-xs text-slate-600">Pronunciation: {pronunciationHint}</p>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Translation yahan dikhega aur Jarvis ise bol kar bhi sunayega.
                  </p>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Voice Command: &ldquo;Isko English me translate karo: Mujhe meeting reschedule karni hai&rdquo;
              </p>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: LONG-TERM PERSONAL MEMORY VAULT */}
      {activeTab === 'memory' && (
        <section className="grid gap-6 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 lg:col-span-2">
            <h3 className="font-display text-base font-semibold text-slate-950">
              Save Long-Term Memory
            </h3>
            <p className="text-xs text-slate-600">
              Jo bhi yahan save hoga wo Jarvis ke AI Brain ko hamesha yaad rahega (bike number, birthdays, preferences).
            </p>
            <input
              type="text"
              value={memoryKey}
              onChange={(e) => setMemoryKey(e.target.value)}
              placeholder="Title (e.g., Bike Number, Mom Birthday)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <textarea
              rows={3}
              value={memoryFact}
              onChange={(e) => setMemoryFact(e.target.value)}
              placeholder="Fact to remember (e.g., Meri bike ka number UP-32-AB-1234 hai)"
              className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const fact = memoryFact.trim();
                if (!fact) return;
                const key = memoryKey.trim() || fact.split(/\s+/).slice(0, 4).join(' ');
                onAddMemory(key, fact, inferMemoryCategory(fact));
                setMemoryKey('');
                setMemoryFact('');
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900"
            >
              <Plus className="h-3.5 w-3.5" />
              Save to Jarvis Memory
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 lg:col-span-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="font-display text-base font-semibold text-slate-950">
                Saved Personal Memories ({memories.length})
              </h3>
              <input
                type="text"
                value={memorySearch}
                onChange={(e) => setMemorySearch(e.target.value)}
                placeholder="Search memories..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            {filteredMemories.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Koi memory nahi mili. Voice se bolein: &ldquo;Yaad rakhna meri bike ka number DL-01-AB-1234 hai&rdquo;
              </p>
            ) : (
              <div className="space-y-2">
                {filteredMemories.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">{m.key}</span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600">
                          {m.category}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-700">{m.fact}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label={`Delete memory ${m.key}`}
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: VOICE EXPENSE & HABIT TRACKER */}
      {activeTab === 'tracker' && (
        <section className="grid gap-6 lg:grid-cols-2">
          {/* Expense Tracker */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-950">
                Voice Expense Tracker
              </h3>
              <button
                type="button"
                onClick={() => onSpeakText(monthSummary.spokenReply)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Speak Summary
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Today Spent</p>
                <p className="mt-1 font-display text-xl font-bold text-slate-950">
                  ₹{todaySummary.total}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <p className="text-[11px] font-medium text-emerald-800">This Month Total</p>
                <p className="mt-1 font-display text-xl font-bold text-emerald-950">
                  ₹{monthSummary.total}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min="1"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                placeholder="₹ Amount"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
              <input
                type="text"
                value={expenseNote}
                onChange={(e) => {
                  setExpenseNote(e.target.value);
                  setExpenseCategory(inferExpenseCategory(e.target.value));
                }}
                placeholder="Note (e.g. Petrol)"
                className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.toUpperCase()}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const amt = Number(expenseAmount);
                  if (!Number.isFinite(amt) || amt <= 0) return;
                  onAddExpense(amt, expenseCategory, expenseNote.trim() || expenseCategory);
                  setExpenseAmount('');
                  setExpenseNote('');
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-900"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto">
              {expenses.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Bolein: &ldquo;Aaj 350 rupaye petrol par kharch kiye&rdquo;
                </p>
              ) : (
                expenses.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">₹{e.amount}</span>{' '}
                      <span className="text-slate-700">· {e.note}</span>
                      <span className="ml-2 text-[10px] uppercase text-slate-500">
                        {e.category} · {e.dateIso}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteExpense(e.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Daily Habit Tracker */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-950">
              Daily Habit Streak Tracker
            </h3>

            <div className="flex gap-2">
              <input
                type="text"
                value={newHabitName}
                onChange={(e) => setNewHabitName(e.target.value)}
                placeholder="New habit (e.g., Morning Walk, Reading)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const name = newHabitName.trim();
                  if (!name) return;
                  onAddHabit(name);
                  setNewHabitName('');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-900"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>

            <div className="space-y-2">
              {habits.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Bolein: &ldquo;Workout habit done mark kar do&rdquo; ya upar se add karein.
                </p>
              ) : (
                habits.map((h) => {
                  const doneToday = h.lastCheckedDate === todayStr;
                  return (
                    <div
                      key={h.id}
                      className={`flex items-center justify-between rounded-lg border p-3 ${
                        doneToday
                          ? 'border-emerald-200 bg-emerald-50/60'
                          : 'border-slate-200 bg-slate-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onCheckHabitToday(h.id)}
                          disabled={doneToday}
                          className={`rounded-md p-1 transition ${
                            doneToday
                              ? 'text-emerald-700'
                              : 'text-slate-400 hover:bg-emerald-100 hover:text-emerald-800'
                          }`}
                        >
                          <CheckCircle2 className="h-5 w-5" />
                        </button>
                        <div>
                          <p className="text-sm font-medium text-slate-900">{h.name}</p>
                          <p className="flex items-center gap-1 text-xs text-slate-600">
                            <Flame className="h-3.5 w-3.5 text-amber-500" />
                            {h.streak} day streak {doneToday ? '· Done today' : '· Pending today'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteHabit(h.id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 5: EXACT-TIME SPEAKING REMINDERS */}
      {activeTab === 'reminders' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-950">
              Exact-Time Speaking Reminders
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Exact time aane par Jarvis khud chime bajakar bol kar yaad dilayega (Android par AlarmManager + TTS, Web par live scheduler).
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={reminderTitle}
              onChange={(e) => setReminderTitle(e.target.value)}
              placeholder="Kya yaad dilana hai? (e.g., Dawai leni hai / Client call)"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <select
              value={reminderDelayMin}
              onChange={(e) => setReminderDelayMin(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
            >
              <option value="1">In 1 minute</option>
              <option value="5">In 5 minutes</option>
              <option value="10">In 10 minutes</option>
              <option value="30">In 30 minutes</option>
              <option value="60">In 1 hour</option>
            </select>
            <button
              type="button"
              onClick={() => {
                const title = reminderTitle.trim();
                if (!title) return;
                const mins = Math.max(1, Number(reminderDelayMin) || 5);
                onScheduleReminder(title, computeReminderDueAtMs({ delayMinutes: mins }));
                setReminderTitle('');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900"
            >
              <BellRing className="h-3.5 w-3.5" />
              Schedule Speaking Alert
            </button>
          </div>

          <div className="space-y-2">
            {scheduledReminders.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                Koi speaking reminder scheduled nahi hai. Bolein: &ldquo;10 minute baad yaad dilana paani peena hai&rdquo;
              </p>
            ) : (
              scheduledReminders.map((r) => {
                const dueLabel = new Date(r.dueAtMs).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between rounded-lg border p-3 ${
                      r.status === 'triggered'
                        ? 'border-amber-300 bg-amber-50'
                        : r.status === 'completed'
                          ? 'border-slate-200 bg-slate-50 opacity-70'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{r.title}</p>
                      <p className="text-xs text-slate-600">
                        Scheduled for {dueLabel} ·{' '}
                        <span className="font-semibold uppercase">{r.status}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => onCompleteReminder(r.id)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
                        >
                          Done
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteReminder(r.id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
