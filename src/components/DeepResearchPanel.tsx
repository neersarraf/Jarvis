import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  askResearchFollowUp,
  planDeepResearch,
  pollDeepResearchStatus,
  startDeepResearchRun,
  type DeepResearchCitation,
  type DeepResearchJob,
} from '../services/workspaceClient';
import type { SyncedResearchReport } from '../services/cloudSyncService';

export interface DeepResearchPanelProps {
  speechLocale: string;
  savedReports: SyncedResearchReport[];
  initialTopic?: string;
  onConsumeInitialTopic?: () => void;
  onReportCompleted: (job: DeepResearchJob) => void;
  onSpeakText: (text: string) => void;
}

function renderCleanReportBlocks(markdown: string): React.ReactNode[] {
  const lines = markdown.split('\n');
  const blocks: React.ReactNode[] = [];
  let tableRows: string[][] = [];
  let keyCounter = 0;

  const flushTable = () => {
    if (tableRows.length === 0) return;
    const header = tableRows[0];
    const body = tableRows.slice(1).filter((r) => !r.every((c) => /^[-:\s]+$/.test(c)));
    blocks.push(
      <div
        key={`tbl-${keyCounter++}`}
        className="my-4 overflow-x-auto rounded-xl border border-slate-200"
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              {header.map((cell, idx) => (
                <th key={idx} className="border-b border-slate-200 px-3 py-2 font-semibold">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {body.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-slate-50/70">
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 text-slate-700">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim().replace(/\*\*/g, ''));
      tableRows.push(cells);
      continue;
    }

    flushTable();

    if (!line) continue;

    if (line.startsWith('### ')) {
      blocks.push(
        <h4
          key={`h4-${keyCounter++}`}
          className="mt-5 font-display text-sm font-semibold text-slate-900"
        >
          {line.slice(4).replace(/\*\*/g, '')}
        </h4>
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h3
          key={`h3-${keyCounter++}`}
          className="mt-6 border-b border-slate-100 pb-1.5 font-display text-base font-semibold text-slate-950"
        >
          {line.slice(3).replace(/\*\*/g, '')}
        </h3>
      );
    } else if (line.startsWith('# ')) {
      blocks.push(
        <h2
          key={`h2-${keyCounter++}`}
          className="mt-4 font-display text-lg font-bold text-slate-950"
        >
          {line.slice(2).replace(/\*\*/g, '')}
        </h2>
      );
    } else if (/^[-*•]\s+/.test(line)) {
      blocks.push(
        <li
          key={`li-${keyCounter++}`}
          className="ml-5 list-disc text-sm leading-relaxed text-slate-700"
        >
          {line.replace(/^[-*•]\s+/, '').replace(/\*\*/g, '')}
        </li>
      );
    } else {
      blocks.push(
        <p key={`p-${keyCounter++}`} className="mt-2.5 text-sm leading-relaxed text-slate-700">
          {line.replace(/\*\*/g, '')}
        </p>
      );
    }
  }

  flushTable();
  return blocks;
}

export function DeepResearchPanel({
  speechLocale,
  savedReports,
  initialTopic,
  onConsumeInitialTopic,
  onReportCompleted,
  onSpeakText,
}: DeepResearchPanelProps) {
  const [topic, setTopic] = useState('');
  const [reviewPlanFirst, setReviewPlanFirst] = useState(true);
  const [planLoading, setPlanLoading] = useState(false);
  const [planInteractionId, setPlanInteractionId] = useState<string | null>(null);
  const [planSteps, setPlanSteps] = useState<string[]>([]);
  const [planFeedback, setPlanFeedback] = useState('');
  const [activeJob, setActiveJob] = useState<DeepResearchJob | null>(null);
  const [selectedSaved, setSelectedSaved] = useState<SyncedResearchReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [followUpInput, setFollowUpInput] = useState('');
  const [followUpBusy, setFollowUpBusy] = useState(false);
  const [followUpTurns, setFollowUpTurns] = useState<
    Array<{ q: string; a: string; citations: DeepResearchCitation[] }>
  >([]);
  const [followUpInteractionId, setFollowUpInteractionId] = useState<string | null>(null);

  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const launchBackgroundResearch = async (targetTopic: string, steps?: string[]) => {
    setError(null);
    setSelectedSaved(null);
    setFollowUpTurns([]);
    stopPolling();
    try {
      const started = await startDeepResearchRun({
        topic: targetTopic,
        planSteps: steps,
        locale: speechLocale,
      });
      setActiveJob(started);
      setPlanSteps([]);
      setPlanInteractionId(null);

      pollRef.current = window.setInterval(async () => {
        try {
          const latest = await pollDeepResearchStatus(started.id);
          setActiveJob(latest);
          if (latest.status === 'completed' || latest.status === 'failed') {
            stopPolling();
            if (latest.status === 'completed') {
              setFollowUpInteractionId(latest.interactionId);
              onReportCompleted(latest);
            }
          }
        } catch (pollErr) {
          stopPolling();
          setError(pollErr instanceof Error ? pollErr.message : 'Lost connection while polling.');
        }
      }, 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Deep Research.');
    }
  };

  useEffect(() => {
    if (initialTopic && initialTopic.trim()) {
      setTopic(initialTopic.trim());
      void launchBackgroundResearch(initialTopic.trim());
      onConsumeInitialTopic?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTopic]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = topic.trim();
    if (!clean) return;
    setError(null);

    if (reviewPlanFirst) {
      setPlanLoading(true);
      try {
        const res = await planDeepResearch({ topic: clean, locale: speechLocale });
        setPlanInteractionId(res.interactionId);
        setPlanSteps(res.planSteps);
        setTopic(res.refinedTopic || clean);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create research plan.');
      } finally {
        setPlanLoading(false);
      }
    } else {
      await launchBackgroundResearch(clean);
    }
  };

  const handleRefinePlan = async () => {
    if (!planFeedback.trim() || !topic.trim()) return;
    setPlanLoading(true);
    setError(null);
    try {
      const res = await planDeepResearch({
        topic,
        feedback: planFeedback.trim(),
        previousInteractionId: planInteractionId ?? undefined,
        locale: speechLocale,
      });
      setPlanInteractionId(res.interactionId);
      setPlanSteps(res.planSteps);
      setPlanFeedback('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refine plan.');
    } finally {
      setPlanLoading(false);
    }
  };

  const handleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpInput.trim();
    if (!q || followUpBusy) return;
    setFollowUpBusy(true);
    setError(null);
    try {
      const reportMd = activeJob?.reportMarkdown || selectedSaved?.reportMarkdown || '';
      const res = await askResearchFollowUp({
        question: q,
        previousInteractionId: followUpInteractionId,
        reportContext: reportMd.slice(0, 5000),
      });
      setFollowUpInteractionId(res.interactionId);
      setFollowUpTurns((prev) => [...prev, { q, a: res.answer, citations: res.citations }]);
      setFollowUpInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer follow-up.');
    } finally {
      setFollowUpBusy(false);
    }
  };

  const displayedMarkdown = selectedSaved?.reportMarkdown || activeJob?.reportMarkdown || '';
  const displayedTopic = selectedSaved?.topic || activeJob?.topic || '';
  const displayedSummary = selectedSaved?.executiveSummary || activeJob?.executiveSummary || '';
  const displayedSpoken = activeJob?.spokenSummary || selectedSaved?.executiveSummary || '';

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Research Prompt Composer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-950">
              Deep Web Research Agent
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Multi-angle live Google Search synthesis with cited tables, executive voice summaries, and follow-up Q&amp;A.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={reviewPlanFirst}
              onChange={(e) => setReviewPlanFirst(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-emerald-800"
            />
            Review research plan first
          </label>
        </div>

        <form onSubmit={(e) => void handleStart(e)} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Compare best electric scooters in India 2026 by range, charging, and total cost"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50/50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={planLoading || activeJob?.status === 'running' || !topic.trim()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-900 disabled:opacity-50"
          >
            {planLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            {reviewPlanFirst ? 'Draft Plan' : 'Start Research'}
          </button>
        </form>

        {error && (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
            {error}
          </p>
        )}

        {/* Collaborative Plan Review */}
        {planSteps.length > 0 && (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-sm font-semibold text-slate-950">
                Proposed Research Plan
              </p>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {planSteps.length} angles
              </span>
            </div>
            <ol className="mt-3 space-y-2 text-xs text-slate-700">
              {planSteps.map((step, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-emerald-800">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={planFeedback}
                onChange={(e) => setPlanFeedback(e.target.value)}
                placeholder="Optional: refine angle (e.g. focus more on battery warranty & service network)"
                className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
              <button
                type="button"
                disabled={planLoading || !planFeedback.trim()}
                onClick={() => void handleRefinePlan()}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Refine Plan
              </button>
              <button
                type="button"
                disabled={planLoading}
                onClick={() => void launchBackgroundResearch(topic, planSteps)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Approve &amp; Run
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Live Background Progress */}
      {activeJob && activeJob.status === 'running' && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-800" />
            <div>
              <p className="font-display text-sm font-semibold text-slate-950">
                {activeJob.stage}
              </p>
              <p className="text-xs text-slate-600">{activeJob.topic}</p>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            {activeJob.thoughts.map((t, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>{t}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Editorial Report Reader + Saved Reports Sidebar */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          {displayedMarkdown ? (
            <article className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="max-w-xl">
                  <p className="text-xs font-medium text-emerald-800">Verified Web Report</p>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-950">
                    {displayedTopic}
                  </h3>
                </div>
                {displayedSpoken && (
                  <button
                    type="button"
                    onClick={() => onSpeakText(displayedSpoken)}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-emerald-700" />
                    Listen to Summary
                  </button>
                )}
              </div>

              {displayedSummary && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm leading-relaxed text-slate-800">
                  {displayedSummary}
                </div>
              )}

              {activeJob && !selectedSaved && activeJob.highlights.length > 0 && (
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {activeJob.highlights.map((h, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-200 bg-white p-3.5"
                    >
                      <p className="text-xs font-medium text-slate-500">{h.label}</p>
                      <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-950">
                        {h.value}
                      </p>
                      {h.context && <p className="mt-0.5 text-xs text-slate-600">{h.context}</p>}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-5">{renderCleanReportBlocks(displayedMarkdown)}</div>

              {/* Citations */}
              {activeJob && !selectedSaved && activeJob.citations.length > 0 && (
                <div className="mt-6 border-t border-slate-100 pt-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Globe className="h-3.5 w-3.5 text-emerald-700" />
                    Verified Sources ({activeJob.citations.length})
                  </p>
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    {activeJob.citations.map((c) => (
                      <a
                        key={c.url}
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 transition hover:border-emerald-300 hover:text-emerald-900"
                      >
                        <span className="truncate font-medium">{c.title}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Follow-up Q&A */}
              <div className="mt-6 border-t border-slate-100 pt-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                  Ask a Follow-Up Question
                </p>
                {followUpTurns.length > 0 && (
                  <div className="mt-3 space-y-3">
                    {followUpTurns.map((turn, idx) => (
                      <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                        <p className="font-semibold text-slate-900">Q: {turn.q}</p>
                        <p className="mt-1.5 whitespace-pre-line leading-relaxed text-slate-700">
                          {turn.a}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={(e) => void handleFollowUp(e)} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={followUpInput}
                    disabled={followUpBusy}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    placeholder="Ask Jarvis to drill deeper into any section..."
                    className="min-h-[42px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={followUpBusy || !followUpInput.trim()}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {followUpBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Ask
                  </button>
                </form>
              </div>
            </article>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
              <BookOpen className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 font-display text-sm font-semibold text-slate-900">
                No Research Report Open Yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Enter any topic above—or ask Jarvis during a Live Call to research something in depth.
              </p>
            </div>
          )}
        </div>

        {/* Saved Research Library */}
        <aside className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-950">
              Saved Reports
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {savedReports.length}
            </span>
          </div>

          {savedReports.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              Completed reports automatically save to your synced account so you can read them on both Web and Android.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {savedReports.map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => {
                    setSelectedSaved(rep);
                    setFollowUpInteractionId(null);
                    setFollowUpTurns([]);
                  }}
                  className={`block w-full py-3 text-left transition ${
                    selectedSaved?.id === rep.id ? 'text-emerald-900' : 'text-slate-800 hover:text-emerald-800'
                  }`}
                >
                  <p className="line-clamp-2 text-xs font-semibold">{rep.topic}</p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                    {rep.citationCount} sources · {new Date(rep.createdAt).toLocaleDateString()}
                  </p>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
