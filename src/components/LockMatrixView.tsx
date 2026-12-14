import { useMemo, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import {
  LOCK_MATRIX_ENTRIES,
  type CapabilityStatus,
} from '../data/policyMatrixData';
import type { DeviceLockMode } from '../engine/types';

interface LockMatrixViewProps {
  onSimulatePreset: (utterance: string, lockMode: DeviceLockMode) => void;
}

type MatrixFilter = 'all' | CapabilityStatus;

export function LockMatrixView({ onSimulatePreset }: LockMatrixViewProps) {
  const [filter, setFilter] = useState<MatrixFilter>('all');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return LOCK_MATRIX_ENTRIES.filter((entry) => {
      if (filter !== 'all' && entry.status !== filter) return false;
      if (!q) return true;
      return (
        entry.operation.toLowerCase().includes(q) ||
        entry.requiredGrants.toLowerCase().includes(q) ||
        entry.mechanism.toLowerCase().includes(q) ||
        entry.reason.toLowerCase().includes(q)
      );
    });
  }, [filter, query]);

  const counts = useMemo(
    () => ({
      all: LOCK_MATRIX_ENTRIES.length,
      allowed: LOCK_MATRIX_ENTRIES.filter((e) => e.status === 'allowed_locked').length,
      blocked: LOCK_MATRIX_ENTRIES.filter((e) => e.status === 'blocked_locked').length,
      system: LOCK_MATRIX_ENTRIES.filter((e) => e.status === 'system_only').length,
    }),
    []
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Allowed While Locked</p>
          <p className="mt-1 font-display text-2xl font-semibold text-emerald-800 tabular-nums">
            {counts.allowed}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Works via VoiceInteractionSession + Telecom / SmsManager
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Blocked Until Unlock</p>
          <p className="mt-1 font-display text-2xl font-semibold text-amber-700 tabular-nums">
            {counts.blocked}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Protected by Keyguard UI boundary or Direct Boot encryption
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">System-Signature Only</p>
          <p className="mt-1 font-display text-2xl font-semibold text-red-700 tabular-nums">
            {counts.system}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Unavailable to normal Play Store apps (OEM / platform signed)
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Filter capabilities by lock-screen status"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
          >
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'allowed_locked', label: `Allowed Locked (${counts.allowed})` },
                { id: 'blocked_locked', label: `Requires Unlock (${counts.blocked})` },
                { id: 'system_only', label: `System-Signature Only (${counts.system})` },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                aria-pressed={filter === btn.id}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === btn.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-64">
            <label htmlFor="matrix-search" className="sr-only">
              Search capabilities
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="matrix-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search API or permission..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="px-5 py-3 font-medium">Operation &amp; Reason</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Lock Status</th>
                <th className="px-4 py-3 font-medium">Permission / API Mechanism</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Simulator</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((entry) => (
                <tr key={entry.id} className="align-top hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-900">{entry.operation}</p>
                    <p className="mt-1 max-w-xl leading-relaxed text-slate-600">{entry.reason}</p>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span
                      className={`font-medium ${
                        entry.status === 'allowed_locked'
                          ? 'text-emerald-700'
                          : entry.status === 'blocked_locked'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {entry.status === 'allowed_locked'
                        ? 'Allowed Locked'
                        : entry.status === 'blocked_locked'
                          ? 'Requires Unlock'
                          : 'System-Signature Only'}
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">{entry.permissionClass}</p>
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-mono text-[11px] font-medium text-slate-800">
                      {entry.mechanism}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      {entry.requiredGrants}
                    </p>
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    {entry.testPreset ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSimulatePreset(entry.testPreset!.utterance, entry.testPreset!.lockMode)
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                      >
                        <span>Test Scenario</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">OS-level only</span>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-slate-500">
                    No capabilities match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
