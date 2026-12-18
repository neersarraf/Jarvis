import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGreetingPrefix,
  computeVoiceprintCentroid,
  cosineSimilarity,
  createCalibratedDemoSamples,
  DEFAULT_VOICE_PROFILE,
  pickBestBrowserVoice,
  verifySpeakerAccess,
} from './voiceProfile';

test('prepends Yes Boss greeting without double-prefixing', () => {
  const first = applyGreetingPrefix('Aapke paas 2 unread emails hain.', {
    greetingPrefix: 'Yes Boss',
    greetingMode: 'always',
  });
  assert.equal(first, 'Yes Boss, Aapke paas 2 unread emails hain.');

  const alreadyGreeted = applyGreetingPrefix('Yes Boss, alarm set ho gaya.', {
    greetingPrefix: 'Yes Boss',
    greetingMode: 'always',
  });
  assert.equal(alreadyGreeted, 'Yes Boss, alarm set ho gaya.');

  const custom = applyGreetingPrefix('Calling Mom now.', {
    greetingPrefix: 'Ji Sir',
    greetingMode: 'always',
  });
  assert.equal(custom, 'Ji Sir, Calling Mom now.');

  const disabled = applyGreetingPrefix('Calling Mom now.', {
    greetingPrefix: 'Yes Boss',
    greetingMode: 'off',
  });
  assert.equal(disabled, 'Calling Mom now.');
});

test('computes voiceprint centroid and cosine similarity accurately', () => {
  const samples = createCalibratedDemoSamples();
  const centroid = computeVoiceprintCentroid(samples);
  assert.ok(centroid);
  assert.equal(centroid.length, 16);

  const sameScore = cosineSimilarity(centroid, samples[0].vector);
  assert.ok(sameScore > 0.98, `Expected same speaker score > 0.98, got ${sameScore}`);

  const differentVoice = [
    0.02, 0.03, 0.04, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.45, 0.55, 0.48, 0.38, 0.28, 0.2, 0.15,
  ];
  const diffScore = cosineSimilarity(centroid, differentVoice);
  assert.ok(diffScore < 0.6, `Expected different speaker score < 0.6, got ${diffScore}`);
});

test('rejects guest/unmatched voice when Owner Voice Lock is active and accepts owner', () => {
  const samples = createCalibratedDemoSamples();
  const ownerVoiceprint = computeVoiceprintCentroid(samples);

  const lockedGuestProfile = {
    ...DEFAULT_VOICE_PROFILE,
    ownerVoiceLockEnabled: true,
    ownerVoiceprint,
    simulatedSpeaker: 'guest' as const,
  };
  const guestRes = verifySpeakerAccess(lockedGuestProfile);
  assert.equal(guestRes.allowed, false);
  assert.equal(guestRes.step.outcome, 'blocked');

  const lockedOwnerProfile = {
    ...lockedGuestProfile,
    simulatedSpeaker: 'owner' as const,
  };
  const ownerRes = verifySpeakerAccess(lockedOwnerProfile, samples[1].vector);
  assert.equal(ownerRes.allowed, true);
  assert.equal(ownerRes.step.outcome, 'pass');

  const liveMismatch = verifySpeakerAccess(lockedOwnerProfile, [
    0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.4, 0.6, 0.5, 0.4, 0.3, 0.2,
  ]);
  assert.equal(liveMismatch.allowed, false);
  assert.equal(liveMismatch.step.outcome, 'blocked');

  const silentVector = new Array<number>(16).fill(0);
  const silentRes = verifySpeakerAccess(lockedOwnerProfile, silentVector);
  assert.equal(silentRes.allowed, false);
  assert.equal(silentRes.similarityScore, 0);
  assert.equal(silentRes.step.outcome, 'blocked');
});

test('selects gender-appropriate browser speech voice for male and female assistant modes', () => {
  const mockVoices = [
    { name: 'Microsoft Heera - English (India)', lang: 'en-IN', voiceURI: 'heera' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN', voiceURI: 'ravi' },
    { name: 'Google US English Female', lang: 'en-US', voiceURI: 'us-female' },
    { name: 'Google UK English Male', lang: 'en-GB', voiceURI: 'uk-male' },
  ];

  const malePick = pickBestBrowserVoice(mockVoices, 'male', 'en-IN');
  assert.equal(malePick?.voiceURI, 'ravi');

  const femalePick = pickBestBrowserVoice(mockVoices, 'female', 'en-IN');
  assert.equal(femalePick?.voiceURI, 'heera');
});
