import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNextSimulatedRelease,
  buildReleaseUrls,
  DEFAULT_UPDATE_CONFIG,
  INITIAL_INSTALLED_VERSION,
  isUpdateAvailable,
  validateRepoConfig,
} from './updateManager';

test('validates GitHub owner, repository slug, and Android applicationId', () => {
  assert.equal(
    validateRepoConfig({
      githubOwner: 'neersarraf',
      githubRepo: 'jarvis-voice-assistant',
      applicationId: 'com.voiceassist.jarvis',
    }).valid,
    true
  );

  assert.equal(
    validateRepoConfig({
      githubOwner: 'bad owner/slash',
      githubRepo: 'jarvis-app',
      applicationId: 'com.voiceassist.jarvis',
    }).valid,
    false
  );

  assert.equal(
    validateRepoConfig({
      githubOwner: 'neersarraf',
      githubRepo: 'jarvis-app',
      applicationId: 'invalidappid',
    }).valid,
    false
  );
});

test('builds HTTPS GitHub Releases version.json and APK download URLs', () => {
  const urls = buildReleaseUrls('neersarraf', 'jarvis-voice-assistant', 'jarvis-v1.0.2.apk');
  assert.equal(
    urls.versionJsonUrl,
    'https://github.com/neersarraf/jarvis-voice-assistant/releases/latest/download/version.json'
  );
  assert.equal(
    urls.apkUrl,
    'https://github.com/neersarraf/jarvis-voice-assistant/releases/latest/download/jarvis-v1.0.2.apk'
  );
});

test('simulates git push release increment and detects newer versionCode', () => {
  const release = buildNextSimulatedRelease(
    INITIAL_INSTALLED_VERSION.versionCode,
    'Added Yes Boss greeting and Owner Voice Lock',
    { ...DEFAULT_UPDATE_CONFIG, githubOwner: 'neersarraf', githubRepo: 'jarvis-new-repo' }
  );

  assert.equal(release.versionCode, 2);
  assert.equal(release.versionName, '1.0.2');
  assert.equal(release.sha256.length, 64);
  assert.equal(isUpdateAvailable(INITIAL_INSTALLED_VERSION, release), true);

  const afterInstall = { versionCode: 2, versionName: '1.0.2', installedAt: '10:05' };
  assert.equal(isUpdateAvailable(afterInstall, release), false);
});
