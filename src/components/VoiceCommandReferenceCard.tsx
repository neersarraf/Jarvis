import { useMemo, useState } from 'react';
import { BookOpen, CornerDownLeft, Search, Wand2, X } from 'lucide-react';
import {
  COMMAND_REFERENCE_CATEGORIES,
  filterVoiceCommandReference,
  VOICE_COMMAND_REFERENCE,
  type CommandReferenceCategory,
  type VoiceCommandReferenceItem,
} from '../data/voiceCommandReference';
import { describeCustomRuleAction, type CustomVoiceRule } from '../engine/customRules';

type ExtendedReferenceCategory = CommandReferenceCategory | 'custom';

interface VoiceCommandReferenceCardProps {
  assistantName: string;
  isThinking: boolean;
  customRules?: CustomVoiceRule[];
  customRuleCount?: number;
  onOpenCustomRules?: () => void;
  onRunTrigger: (utterance: string) => void;
  onFillTrigger: (utterance: string) => void;
}

export function VoiceCommandReferenceCard({
  assistantName,
  isThinking,
  customRules = [],
  customRuleCount,
  onOpenCustomRules,
  onRunTrigger,
  onFillTrigger,
}: VoiceCommandReferenceCardProps) {
  const [selectedCategory, setSelectedCategory] = useState<ExtendedReferenceCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const activeCustomRules = useMemo(
    () => customRules.filter((r) => r.enabled && r.triggers.length > 0),
    [customRules]
  );

  const effectiveCustomCount = customRuleCount ?? activeCustomRules.length;

  const customReferenceItems = useMemo<VoiceCommandReferenceItem[]>(
    () =>
      activeCustomRules.map((rule) => ({
        id: `custom-${rule.id}`,
        category: 'apps',
        categoryLabel: 'Custom Rule',
        actionTitle: rule.name,
        expectedCommandType: 'ConversationalReply',
        lockBehavior: describeCustomRuleAction(rule.action),
        hinglishExample: rule.triggers[0],
        englishExample: rule.triggers[1] ?? rule.triggers[0],
      })),
    [activeCustomRules]
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchCustom = (item: VoiceCommandReferenceItem) => {
      if (!q) return true;
      return (
        item.actionTitle.toLowerCase().includes(q) ||
        item.lockBehavior.toLowerCase().includes(q) ||
        item.hinglishExample.toLowerCase().includes(q) ||
        item.englishExample.toLowerCase().includes(q)
      );
    };

    if (selectedCategory === 'custom') {
      return customReferenceItems.filter(matchCustom);
    }

    const builtIn = filterVoiceCommandReference(
      VOICE_COMMAND_REFERENCE,
      selectedCategory,
      searchQuery
    );
    if (selectedCategory === 'all') {
      return [...customReferenceItems.filter(matchCustom), ...builtIn];
    }
    return builtIn;
  }, [customReferenceItems, selectedCategory, searchQuery]);

  const totalCount = VOICE_COMMAND_REFERENCE.length + customReferenceItems.length;
  const hasActiveFilter = selectedCategory !== 'all' || searchQuery.trim().length > 0;

  return (
    <section
      id="voice-command-reference"
      aria-labelledby="voice-command-reference-heading"
      className="rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2
              id="voice-command-reference-heading"
              className="flex items-center gap-2 text-sm font-semibold text-slate-900"
            >
              <BookOpen className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>Voice Command Reference</span>
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {visibleItems.length} of {totalCount} triggers · Hinglish &amp; English
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Click any Hinglish or English phrase to run it immediately with {assistantName}, or load it into the console to customize names and times.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center shrink-0">
          {onOpenCustomRules && (
            <button
              type="button"
              onClick={onOpenCustomRules}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Wand2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>Custom Rules{effectiveCustomCount > 0 ? ` (${effectiveCustomCount})` : ''}</span>
            </button>
          )}
          <div className="relative w-full sm:w-52 shrink-0">
            <label htmlFor="voice-reference-search" className="sr-only">
              Filter voice commands
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="voice-reference-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search triggers..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pr-7 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear trigger search"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Category Filter Bar */}
      <div
        role="group"
        aria-label="Voice command categories"
        className="mt-4 flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit max-w-full"
      >
        {COMMAND_REFERENCE_CATEGORIES.map((category) => {
          const isActive = selectedCategory === category.id;
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setSelectedCategory(category.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {category.label}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={selectedCategory === 'custom'}
          onClick={() => setSelectedCategory('custom')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            selectedCategory === 'custom'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Custom ({customReferenceItems.length})
        </button>
      </div>

      {/* Desktop & Tablet High-Density Table */}
      {visibleItems.length === 0 ? (
        <div className="mt-4 border-t border-slate-100 py-8 text-center">
          <p className="text-xs font-medium text-slate-800">
            No voice triggers match &ldquo;{searchQuery}&rdquo;
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try searching for mail, WhatsApp, alarm, call, gaana, or briefing.
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
              }}
              className="mt-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Stacked List (< 640px) */}
          <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 sm:hidden">
            {visibleItems.map((item) => (
              <li key={item.id} className="py-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{item.actionTitle}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {item.categoryLabel}
                      <span aria-hidden="true"> · </span>
                      {item.lockBehavior}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFillTrigger(item.hinglishExample)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap"
                  >
                    <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
                    <span>Load</span>
                  </button>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-14 shrink-0 text-[11px] font-medium text-slate-400">
                      Hinglish
                    </span>
                    <button
                      type="button"
                      disabled={isThinking}
                      onClick={() => onRunTrigger(item.hinglishExample)}
                      className="text-left font-medium text-emerald-800 hover:underline disabled:opacity-50"
                    >
                      &ldquo;{item.hinglishExample}&rdquo;
                    </button>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="w-14 shrink-0 text-[11px] font-medium text-slate-400">
                      English
                    </span>
                    <button
                      type="button"
                      disabled={isThinking}
                      onClick={() => onRunTrigger(item.englishExample)}
                      className="text-left font-medium text-slate-700 hover:text-emerald-800 hover:underline disabled:opacity-50"
                    >
                      &ldquo;{item.englishExample}&rdquo;
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop & Tablet High-Density Table (sm+) */}
          <div className="mt-4 hidden overflow-x-auto border-t border-slate-100 sm:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-4 font-medium">Action</th>
                  <th className="py-2.5 pr-4 font-medium">Hinglish Trigger</th>
                  <th className="py-2.5 pr-3 font-medium">English Trigger</th>
                  <th className="py-2.5 text-right font-medium">Console</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((item) => (
                  <tr key={item.id} className="align-top transition-colors hover:bg-slate-50/70">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900">{item.actionTitle}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {item.categoryLabel}
                        <span aria-hidden="true"> · </span>
                        {item.lockBehavior}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <button
                        type="button"
                        disabled={isThinking}
                        onClick={() => onRunTrigger(item.hinglishExample)}
                        className="text-left font-medium text-emerald-800 transition-colors hover:text-emerald-950 hover:underline disabled:opacity-50"
                      >
                        &ldquo;{item.hinglishExample}&rdquo;
                      </button>
                    </td>
                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        disabled={isThinking}
                        onClick={() => onRunTrigger(item.englishExample)}
                        className="text-left font-medium text-slate-700 transition-colors hover:text-emerald-800 hover:underline disabled:opacity-50"
                      >
                        &ldquo;{item.englishExample}&rdquo;
                      </button>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onFillTrigger(item.hinglishExample)}
                        title="Load phrase into Voice Console input"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 whitespace-nowrap"
                      >
                        <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
                        <span>Load</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
