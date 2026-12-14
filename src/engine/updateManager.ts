export interface AutoUpdateConfig {
  githubOwner: string;
  githubRepo: string;
  applicationId: string;
  autoCheckOnLaunch: boolean;
  verifySha256: boolean;
  allowUnknownSources: boolean;
}

export interface ReleaseManifest {
  versionCode: number;
  versionName: string;
  tagName: string;
  apkFileName: string;
  apkUrl: string;
  versionJsonUrl: string;
  sha256: string;
  changelog: string;
  publishedAt: string;
  sizeMb: string;
}

export interface InstalledAppVersion {
  versionCode: number;
  versionName: string;
  installedAt: string;
}

export type UpdateInstallPhase =
  | 'idle'
  | 'building_ci'
  | 'update_available'
  | 'downloading'
  | 'verifying_sha256'
  | 'installing'
  | 'installed';

export const DEFAULT_UPDATE_CONFIG: AutoUpdateConfig = {
  githubOwner: 'your-github-username',
  githubRepo: 'jarvis-voice-assistant-android',
  applicationId: 'com.voiceassist.jarvis',
  autoCheckOnLaunch: true,
  verifySha256: true,
  allowUnknownSources: true,
};

export const INITIAL_INSTALLED_VERSION: InstalledAppVersion = {
  versionCode: 1,
  versionName: '1.0.1',
  installedAt: 'Initial Install',
};

const SAFE_SLUG_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const SAFE_APP_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export function validateRepoConfig(config: Pick<AutoUpdateConfig, 'githubOwner' | 'githubRepo' | 'applicationId'>): {
  valid: boolean;
  error: string | null;
} {
  const owner = config.githubOwner.trim();
  const repo = config.githubRepo.trim();
  const appId = config.applicationId.trim();

  if (!SAFE_SLUG_RE.test(owner)) {
    return { valid: false, error: 'GitHub username must contain only letters, numbers, dots, hyphens, or underscores.' };
  }
  if (!SAFE_SLUG_RE.test(repo)) {
    return { valid: false, error: 'Repository name must contain only letters, numbers, dots, hyphens, or underscores.' };
  }
  if (!SAFE_APP_ID_RE.test(appId)) {
    return { valid: false, error: 'Android Application ID must look like com.voiceassist.jarvis.' };
  }
  return { valid: true, error: null };
}

export function buildReleaseUrls(owner: string, repo: string, apkFileName = 'jarvis-assistant-release.apk'): {
  versionJsonUrl: string;
  apkUrl: string;
  releasesPageUrl: string;
} {
  const safeOwner = owner.trim() || 'your-github-username';
  const safeRepo = repo.trim() || 'jarvis-voice-assistant-android';
  const base = `https://github.com/${encodeURIComponent(safeOwner)}/${encodeURIComponent(safeRepo)}/releases`;
  return {
    versionJsonUrl: `${base}/latest/download/version.json`,
    apkUrl: `${base}/latest/download/${encodeURIComponent(apkFileName)}`,
    releasesPageUrl: base,
  };
}

export function isUpdateAvailable(
  installed: InstalledAppVersion,
  latestRelease: ReleaseManifest | null
): boolean {
  if (!latestRelease) return false;
  return latestRelease.versionCode > installed.versionCode;
}

/**
 * Deterministic 64-hex-char SHA-256 style digest for simulated CI release verification.
 */
export function computeDeterministicDigest(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  const chunks: string[] = [];
  for (let block = 0; block < 8; block++) {
    const v = ((h1 ^ Math.imul(h2, block + 1)) >>> 0).toString(16).padStart(8, '0');
    chunks.push(v);
  }
  return chunks.join('');
}

export function buildNextSimulatedRelease(
  currentVersionCode: number,
  commitMessage: string,
  config: AutoUpdateConfig
): ReleaseManifest {
  const nextCode = currentVersionCode + 1;
  const nextName = `1.0.${nextCode}`;
  const tagName = `v${nextName}`;
  const apkFileName = `jarvis-assistant-${tagName}.apk`;
  const urls = buildReleaseUrls(config.githubOwner, config.githubRepo, apkFileName);
  const cleanNote = commitMessage.trim() || `Automated release ${tagName} from main branch`;

  return {
    versionCode: nextCode,
    versionName: nextName,
    tagName,
    apkFileName,
    apkUrl: urls.apkUrl,
    versionJsonUrl: urls.versionJsonUrl,
    sha256: computeDeterministicDigest(`${config.githubOwner}/${config.githubRepo}:${tagName}:${cleanNote}`),
    changelog: cleanNote,
    publishedAt: new Date().toTimeString().slice(0, 8),
    sizeMb: (14.2 + (nextCode % 5) * 0.3).toFixed(1),
  };
}
