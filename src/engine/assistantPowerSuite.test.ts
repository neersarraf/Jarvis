import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HARDWARE_STATE,
  executeSmartRoutine,
  formatSecondsClock,
  isLiveWebOrWeatherQuery,
  matchSmartRoutine,
  parseNavigationCommand,
  parseProductivityCommand,
  SEED_CALENDAR_EVENTS,
  SEED_NOTES,
  SEED_SMART_ROUTINES,
  tryExecuteHardwareCommand,
} from './assistantPowerSuite';
import { SEED_ALARMS } from './seedData';

test('executes Hinglish and English device hardware voice commands accurately', () => {
  const torchOn = tryExecuteHardwareCommand('Torch on karo', DEFAULT_HARDWARE_STATE);
  assert.ok(torchOn);
  assert.equal(torchOn.nextState.flashlightOn, true);

  const dndOn = tryExecuteHardwareCommand('Do not disturb on karo', torchOn.nextState);
  assert.ok(dndOn);
  assert.equal(dndOn.nextState.dndEnabled, true);

  const bright = tryExecuteHardwareCommand('Brightness 35 percent karo', dndOn.nextState);
  assert.ok(bright);
  assert.equal(bright.nextState.brightnessPct, 35);

  const driving = tryExecuteHardwareCommand('Driving mode on karo', bright.nextState);
  assert.ok(driving);
  assert.equal(driving.nextState.drivingModeActive, true);
  assert.equal(driving.nextState.bluetoothOn, true);

  const silent = tryExecuteHardwareCommand('Phone silent karo', driving.nextState);
  assert.ok(silent);
  assert.equal(silent.nextState.ringerMode, 'silent');
});

test('parses Notes, Shopping list, Countdown Timers, and Calendar Events in Hinglish & English', () => {
  const timer = parseProductivityCommand('10 minute ka timer lagao', SEED_NOTES, SEED_CALENDAR_EVENTS);
  assert.ok(timer);
  assert.equal(timer.kind, 'start_timer');
  if (timer.kind === 'start_timer') {
    assert.equal(timer.durationSeconds, 600);
  }

  const shopAdd = parseProductivityCommand('Shopping list me Paneer add karo', SEED_NOTES, SEED_CALENDAR_EVENTS);
  assert.ok(shopAdd);
  assert.equal(shopAdd.kind, 'add_note');
  if (shopAdd.kind === 'add_note') {
    assert.equal(shopAdd.category, 'shopping');
    assert.equal(shopAdd.content, 'Paneer');
  }

  const noteAdd = parseProductivityCommand('Note likho: call bank tomorrow morning', SEED_NOTES, SEED_CALENDAR_EVENTS);
  assert.ok(noteAdd);
  assert.equal(noteAdd.kind, 'add_note');

  const calAdd = parseProductivityCommand('Kal 3 baje dentist meeting add karo', SEED_NOTES, SEED_CALENDAR_EVENTS);
  assert.ok(calAdd);
  assert.equal(calAdd.kind, 'add_calendar_event');
  if (calAdd.kind === 'add_calendar_event') {
    assert.equal(calAdd.dateLabel, 'Tomorrow');
  }
});

test('detects Maps Navigation and Live Weather/Web Search queries', () => {
  const navHi = parseNavigationCommand('Airport ka rasta dikhao');
  assert.ok(navHi);
  assert.equal(navHi.destination, 'Airport');
  assert.ok(navHi.mapsUrl.includes('google.com/maps/dir'));

  const navEn = parseNavigationCommand('Navigate to Cyber Hub Gurgaon');
  assert.ok(navEn);
  assert.equal(navEn.destination, 'Cyber Hub Gurgaon');

  assert.equal(isLiveWebOrWeatherQuery('Aaj Delhi ka mausam kaisa hai?'), true);
  assert.equal(isLiveWebOrWeatherQuery('Latest India cricket score'), true);
  assert.equal(isLiveWebOrWeatherQuery('Torch on karo'), false);
});

test('matches and executes Multi-Step Smart Routines cleanly', () => {
  const nightRoutine = matchSmartRoutine('Hey Jarvis, good night', SEED_SMART_ROUTINES);
  assert.ok(nightRoutine);
  assert.equal(nightRoutine.id, 'routine-night');

  const res = executeSmartRoutine(nightRoutine, DEFAULT_HARDWARE_STATE, SEED_ALARMS);
  assert.equal(res.nextHardware.dndEnabled, true);
  assert.equal(res.nextHardware.brightnessPct, 15);
  assert.equal(res.nextHardware.flashlightOn, false);
  assert.equal(res.pauseMedia, true);
  assert.equal(res.ensureAlarm?.time24, '06:30');
  assert.ok(res.executedSteps.length >= 4);

  assert.equal(formatSecondsClock(65), '01:05');
  assert.equal(formatSecondsClock(3661), '01:01:01');
});
