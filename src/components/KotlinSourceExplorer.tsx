import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Search } from 'lucide-react';
import { ANDROID_PROJECT_FILES, type AndroidSourceFile } from '../data/androidProjectFiles';

interface KotlinSourceExplorerProps {
  files: AndroidSourceFile[];
  onDownloadZip: () => void;
}

const GROUP_ORDER: AndroidSourceFile['group'][] = [
  'Manifest & Config',
  'Voice Services',
  'NLU & Dispatch',
  'Notifications & Utilities',
  'Auto-Update & CI/CD',
  'Accessibility & UI',
];

export function KotlinSourceExplorer({ files, onDownloadZip }: KotlinSourceExplorerProps) {
  const sourceFiles = files.length > 0 ? files : ANDROID_PROJECT_FILES;
  const [selectedId, setSelectedId] = useState<string>(sourceFiles[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sourceFiles;
    return sourceFiles.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        f.summary.toLowerCase().includes(q) ||
        f.group.toLowerCase().includes(q)
    );
  }, [searchQuery, sourceFiles]);

  const activeFile =
    sourceFiles.find((f) => f.id === selectedId) ?? sourceFiles[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedId(activeFile.id);
      setTimeout(() => setCopiedId((prev) => (prev === activeFile.id ? null : prev)), 1800);
    } catch {
      // Fallback copy via temporary textarea if clipboard API is restricted
      const area = document.createElement('textarea');
      area.value = activeFile.content;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopiedId(activeFile.id);
      setTimeout(() => setCopiedId((prev) => (prev === activeFile.id ? null : prev)), 1800);
    }
  };

  const handleDownloadSingle = () => {
    const filename = activeFile.path.split('/').pop() ?? 'source.kt';
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lines = activeFile.content.split('\n');

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[290px_minmax(0,1fr)]">
      {/* File Tree Sidebar */}
      <aside className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative">
          <label htmlFor="source-file-search" className="sr-only">
            Filter Android project files
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="source-file-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter Kotlin & XML files..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-4 space-y-5">
          {GROUP_ORDER.map((group) => {
            const items = filteredFiles.filter((f) => f.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <h3 className="px-2 text-xs font-semibold text-slate-500">{group}</h3>
                <ul className="mt-1.5 space-y-1">
                  {items.map((file) => {
                    const shortName = file.path.split('/').pop() ?? file.path;
                    const selected = file.id === activeFile.id;
                    return (
                      <li key={file.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(file.id)}
                          aria-current={selected ? 'true' : undefined}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                            selected
                              ? 'bg-emerald-50 font-semibold text-emerald-900'
                              : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                          }`}
                        >
                          <FileCode2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              selected ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate font-mono">{shortName}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}

          {filteredFiles.length === 0 && (
            <p className="px-2 py-4 text-center text-xs text-slate-500">
              No files match &ldquo;{searchQuery}&rdquo;.
            </p>
          )}
        </div>
      </aside>

      {/* Source Viewer */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="truncate font-mono text-sm font-semibold text-slate-900">
              {activeFile.path}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {activeFile.summary}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">
              <span>{activeFile.group}</span>
              <span aria-hidden="true"> · </span>
              <span>{activeFile.privilegeNote}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{lines.length} lines</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy File</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadSingle}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Save File</span>
            </button>
            <button
              type="button"
              onClick={onDownloadZip}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>All Files (.zip)</span>
            </button>
          </div>
        </div>

        <div className="max-h-[620px] overflow-auto bg-slate-950 p-4 text-slate-100">
          <pre className="font-mono text-xs leading-6 [font-variant-ligatures:none]">
            <code>
              {lines.map((line, index) => (
                <div key={index} className="flex gap-4">
                  <span className="w-8 shrink-0 select-none text-right text-slate-500 tabular-nums">
                    {index + 1}
                  </span>
                  <span className="whitespace-pre text-slate-100">{line || ' '}</span>
                </div>
              ))}
            </code>
          </pre>
        </div>
      </section>
    </div>
  );
}
