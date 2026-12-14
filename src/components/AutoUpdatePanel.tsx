import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Download,
  GitBranch,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  buildReleaseUrls,
  isUpdateAvailable,
  validateRepoConfig,
  type AutoUpdateConfig,
  type InstalledAppVersion,
  type ReleaseManifest,
  type UpdateInstallPhase,
} from '../engine/updateManager';

interface AutoUpdatePanelProps {
  config: AutoUpdateConfig;
  onUpdateConfig: (patch: Partial<AutoUpdateConfig>) => void;
  installedVersion: InstalledAppVersion;
  latestRelease: ReleaseManifest | null;
  updatePhase: UpdateInstallPhase;
  ciStageIndex: number;
  downloadProgress: number;
  onSimulateGitPush: (commitMessage: string) => void;
  onCheckForUpdate: () => void;
  onStartInstallUpdate: () => void;
  onOpenKotlinUpdaterCode: () => void;
}

const CI_PIPELINE_STAGES = [
  'git push origin main detected',
  'Gradle build APK & bump versionCode',
  'Compute SHA-256 & write version.json',
  'Publish GitHub Release (APK + manifest)',
] as const;

export function AutoUpdatePanel({
  config,
  onUpdateConfig,
  installedVersion,
  latestRelease,
  updatePhase,
  ciStageIndex,
  downloadProgress,
  onSimulateGitPush,
  onCheckForUpdate,
  onStartInstallUpdate,
  onOpenKotlinUpdaterCode,
}: AutoUpdatePanelProps) {
  const [commitMessage, setCommitMessage] = useState(
    'Added Yes Boss greeting, Male/Female voice & Owner Voice Lock'
  );
  const validation = validateRepoConfig(config);
  const urls = buildReleaseUrls(
    config.githubOwner,
    config.githubRepo,
    latestRelease?.apkFileName ?? 'jarvis-assistant-v1.0.2.apk'
  );
  const hasNewUpdate = isUpdateAvailable(installedVersion, latestRelease);
  const isBusy =
    updatePhase === 'building_ci' ||
    updatePhase === 'downloading' ||
    updatePhase === 'verifying_sha256' ||
    updatePhase === 'installing';

  const handlePushSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!validation.valid || isBusy) return;
    onSimulateGitPush(commitMessage.trim() || 'Automated update release');
  };

  return (
    <div className="space-y-5 text-xs">
      {/* Safety Warning: Keep Previous Project Safe */}
      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/90 p-3.5 text-amber-950">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div className="space-y-1">
          <p className="font-semibold">Keep Your Previous Project Safe</p>
          <p className="leading-relaxed text-amber-900">
            Always push this Jarvis app to a <strong>new, separate GitHub repository</strong> with
            its own unique Android Application ID (e.g.{' '}
            <code className="font-mono">{config.applicationId}</code>). Never push to your old
            project&rsquo;s repository, or its auto-updater will overwrite your previous app.
          </p>
        </div>
      </div>

      {/* 1. Separate GitHub Repository & Package Config */}
      <div className="space-y-3 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              GitHub Auto-Release Repository Setup
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Your exported workflow and Kotlin <span className="font-mono">AppUpdateManager.kt</span>{' '}
              automatically use this repo &amp; package ID.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenKotlinUpdaterCode}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Code2 className="h-3.5 w-3.5 text-emerald-700" />
            <span>View Workflow &amp; Kotlin Code</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="gh-owner-input" className="block font-medium text-slate-700">
              GitHub Username
            </label>
            <input
              id="gh-owner-input"
              type="text"
              value={config.githubOwner}
              onChange={(e) => onUpdateConfig({ githubOwner: e.target.value })}
              placeholder="e.g. neersarraf"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="gh-repo-input" className="block font-medium text-slate-700">
              New Repository Name
            </label>
            <input
              id="gh-repo-input"
              type="text"
              value={config.githubRepo}
              onChange={(e) => onUpdateConfig({ githubRepo: e.target.value })}
              placeholder="jarvis-voice-assistant"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="android-appid-input" className="block font-medium text-slate-700">
              Unique Application ID
            </label>
            <input
              id="android-appid-input"
              type="text"
              value={config.applicationId}
              onChange={(e) => onUpdateConfig({ applicationId: e.target.value })}
              placeholder="com.voiceassist.jarvis"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>
        </div>

        {!validation.valid && validation.error && (
          <p role="alert" className="font-medium text-red-700">
            {validation.error}
          </p>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-500">
            In-App Auto-Update Manifest URL (<span className="font-mono">version.json</span>)
          </p>
          <p className="mt-0.5 break-all font-mono text-[11px] text-slate-800">
            {urls.versionJsonUrl}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={config.allowUnknownSources}
              onChange={() =>
                onUpdateConfig({ allowUnknownSources: !config.allowUnknownSources })
              }
              className="h-3.5 w-3.5 accent-emerald-800"
            />
            <span>Allow Install Unknown Apps (REQUEST_INSTALL_PACKAGES)</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={config.verifySha256}
              onChange={() => onUpdateConfig({ verifySha256: !config.verifySha256 })}
              className="h-3.5 w-3.5 accent-emerald-800"
            />
            <span>Verify APK SHA-256 Before Install</span>
          </label>
        </div>
      </div>

      {/* 2. Live Push -> CI Build -> In-App Auto-Update Simulator */}
      <div className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-medium text-slate-500">Installed on Phone</p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
              v{installedVersion.versionName}{' '}
              <span className="text-xs font-normal text-slate-500">
                (code {installedVersion.versionCode})
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">{installedVersion.installedAt}</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-slate-500">Latest GitHub Release</p>
              <button
                type="button"
                disabled={isBusy}
                onClick={onCheckForUpdate}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Check Now</span>
              </button>
            </div>
            {latestRelease ? (
              <>
                <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                  {latestRelease.tagName}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({latestRelease.sizeMb} MB)
                  </span>
                </p>
                <p className="mt-0.5 truncate text-[11px] text-slate-600">
                  {hasNewUpdate ? 'New update ready on phone' : 'Phone is up to date'} ·{' '}
                  {latestRelease.publishedAt}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">
                No GitHub Release pushed yet. Simulate a push below.
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handlePushSubmit} className="space-y-2.5">
          <label htmlFor="commit-message-input" className="block font-medium text-slate-700">
            Simulate Git Push to <span className="font-mono">main</span> Branch
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="commit-message-input"
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder="Release notes / commit message..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!validation.valid || isBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-900 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>
                {updatePhase === 'building_ci'
                  ? 'Building APK...'
                  : 'Push to GitHub & Build APK'}
              </span>
            </button>
          </div>
        </form>

        {/* Live CI/CD Build Steps */}
        {(updatePhase !== 'idle' || latestRelease) && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                GitHub Actions Pipeline (android-auto-release.yml)
              </span>
              {latestRelease && updatePhase !== 'building_ci' && (
                <span className="font-mono text-[11px] font-medium text-emerald-700">
                  Release {latestRelease.tagName} Live
                </span>
              )}
            </div>
            <ol className="space-y-1.5">
              {CI_PIPELINE_STAGES.map((stage, idx) => {
                const done = updatePhase !== 'building_ci' ? Boolean(latestRelease) : idx < ciStageIndex;
                const active = updatePhase === 'building_ci' && idx === ciStageIndex;
                return (
                  <li key={stage} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          done
                            ? 'text-emerald-700'
                            : active
                              ? 'text-amber-600'
                              : 'text-slate-300'
                        }`}
                      />
                      <span className={done || active ? 'text-slate-900 font-medium' : 'text-slate-400'}>
                        {idx + 1}. {stage}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {done ? 'Done' : active ? 'Running...' : 'Pending'}
                    </span>
                  </li>
                );
              })}
            </ol>

            {hasNewUpdate && updatePhase === 'update_available' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                <span className="flex items-center gap-1.5 font-medium text-emerald-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  Phone detected {latestRelease?.tagName} automatically — ready to install in-app.
                </span>
                <button
                  type="button"
                  onClick={onStartInstallUpdate}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Install Update on Phone</span>
                </button>
              </div>
            )}

            {(updatePhase === 'downloading' ||
              updatePhase === 'verifying_sha256' ||
              updatePhase === 'installing') && (
              <div className="space-y-1.5 border-t border-slate-200 pt-2.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-700">
                  <span>
                    {updatePhase === 'downloading'
                      ? `Downloading ${latestRelease?.apkFileName}...`
                      : updatePhase === 'verifying_sha256'
                        ? 'Verifying APK SHA-256 checksum...'
                        : 'Installing via Android FileProvider PackageInstaller...'}
                  </span>
                  <span className="font-mono tabular-nums">{downloadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-emerald-700 transition-all duration-150"
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
