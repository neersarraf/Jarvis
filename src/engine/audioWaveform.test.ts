import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAmbientListeningBars,
  computeWaveformBarsFromFrequency,
  computeWaveformIntensity,
  DEFAULT_WAVEFORM_BAR_COUNT,
} from './audioWaveform';

test('computeWaveformBarsFromFrequency returns symmetric bars bounded within [0.14, 1.0]', () => {
  const quietBins = new Uint8Array(128).fill(0);
  const quietBars = computeWaveformBarsFromFrequency(quietBins, DEFAULT_WAVEFORM_BAR_COUNT);

  assert.equal(quietBars.length, DEFAULT_WAVEFORM_BAR_COUNT);
  for (const val of quietBars) {
    assert.ok(val >= 0.14 && val <= 1.0, `bar ${val} out of bounds`);
  }
  assert.ok(computeWaveformIntensity(quietBars) < 0.05);

  const loudBins = new Uint8Array(128).fill(220);
  const loudBars = computeWaveformBarsFromFrequency(loudBins, DEFAULT_WAVEFORM_BAR_COUNT);

  assert.equal(loudBars.length, DEFAULT_WAVEFORM_BAR_COUNT);
  // Symmetric around center index
  for (let i = 0; i < Math.floor(DEFAULT_WAVEFORM_BAR_COUNT / 2); i++) {
    assert.ok(
      Math.abs(loudBars[i] - loudBars[DEFAULT_WAVEFORM_BAR_COUNT - 1 - i]) < 1e-6,
      'waveform should be symmetric around center'
    );
  }
  const centerIdx = Math.floor(DEFAULT_WAVEFORM_BAR_COUNT / 2);
  assert.ok(loudBars[centerIdx] > loudBars[0], 'center speech band should peak above edge taper');
  assert.ok(computeWaveformIntensity(loudBars) > 0.7);
});

test('computeWaveformBarsFromFrequency applies faster attack than decay smoothing', () => {
  const quietBins = new Uint8Array(128).fill(0);
  const loudBins = new Uint8Array(128).fill(240);

  const baseline = computeWaveformBarsFromFrequency(quietBins, 11);
  const afterAttack = computeWaveformBarsFromFrequency(loudBins, 11, baseline);
  const afterDecay = computeWaveformBarsFromFrequency(quietBins, 11, afterAttack);

  const center = 5;
  const attackDelta = afterAttack[center] - baseline[center];
  const decayDelta = afterAttack[center] - afterDecay[center];

  assert.ok(attackDelta > 0.4, 'attack should respond rapidly to incoming speech');
  assert.ok(decayDelta > 0 && decayDelta < attackDelta, 'decay should settle smoothly');
});

test('computeAmbientListeningBars produces smooth animated levels for listening and thinking modes', () => {
  const t1 = computeAmbientListeningBars(250, 21, 'listening');
  const t2 = computeAmbientListeningBars(650, 21, 'listening');
  const thinking = computeAmbientListeningBars(400, 21, 'thinking');

  assert.equal(t1.length, 21);
  assert.equal(thinking.length, 21);
  assert.notDeepEqual(t1, t2, 'ambient waveform should evolve over time');

  for (const val of [...t1, ...thinking]) {
    assert.ok(val >= 0.14 && val <= 1.0);
  }
});
