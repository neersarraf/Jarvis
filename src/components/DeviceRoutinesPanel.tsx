import { useState, type FormEvent } from 'react';
import {
  Bluetooth,
  Car,
  Flashlight,
  Headphones,
  Moon,
  Play,
  Plus,
  Trash2,
  Volume2,
  Wifi,
} from 'lucide-react';
import type {
  DeviceHardwareState,
  RingerMode,
  RoutineStepAction,
  SmartRoutine,
} from '../engine/assistantPowerSuite';

interface DeviceRoutinesPanelProps {
  assistantName: string;
  hardware: DeviceHardwareState;
  onUpdateHardware: (patch: Partial<DeviceHardwareState>) => void;
  onSimulateDrivingIncoming: () => void;
  routines: SmartRoutine[];
  onRunRoutine: (routine: SmartRoutine) => void;
  onToggleRoutine: (id: string) => void;
  onAddRoutine: (routine: SmartRoutine) => void;
  onDeleteRoutine: (id: string) => void;
}

export function DeviceRoutinesPanel({
  assistantName,
  hardware,
  onUpdateHardware,
  onSimulateDrivingIncoming,
  routines,
  onRunRoutine,
  onToggleRoutine,
  onAddRoutine,
  onDeleteRoutine,
}: DeviceRoutinesPanelProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [routineName, setRoutineName] = useState('');
  const [routineTrigger, setRoutineTrigger] = useState('');
  const [stepDnd, setStepDnd] = useState(true);
  const [stepBrightness, setStepBrightness] = useState(30);
  const [stepPauseMedia, setStepPauseMedia] = useState(true);
  const [stepSpeech, setStepSpeech] = useState('');
  const [formError, setFormError] = useState('');

  const handleCreateRoutine = (e: FormEvent) => {
    e.preventDefault();
    const name = routineName.trim();
    const triggers = routineTrigger
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (!name || triggers.length === 0) {
      setFormError('Enter both a routine name and at least one voice trigger phrase.');
      return;
    }

    const steps: RoutineStepAction[] = [
      { type: 'set_dnd', enabled: stepDnd },
      { type: 'set_brightness', pct: stepBrightness },
      ...(stepPauseMedia ? [{ type: 'pause_media' as const }] : []),
      {
        type: 'speak',
        message: stepSpeech.trim() || `${name} routine execute ho gaya hai.`,
      },
    ];

    onAddRoutine({
      id: `routine-${Date.now()}`,
      name,
      description: `DND ${stepDnd ? 'ON' : 'OFF'} · Brightness ${stepBrightness}%${stepPauseMedia ? ' · Pause Media' : ''}`,
      triggers,
      enabled: true,
      steps,
    });

    setRoutineName('');
    setRoutineTrigger('');
    setStepSpeech('');
    setFormError('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6 text-xs">
      {/* 1. Hardware & System Controls */}
      <div className="space-y-3.5 border-b border-slate-100 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Device Hardware &amp; System Controls
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Synced live with voice commands (&ldquo;Torch on karo&rdquo;, &ldquo;Brightness 40% karo&rdquo;, &ldquo;DND on karo&rdquo;) — works 100% offline.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            Battery {hardware.batteryPct}%
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <button
            type="button"
            aria-pressed={hardware.flashlightOn}
            onClick={() => onUpdateHardware({ flashlightOn: !hardware.flashlightOn })}
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.flashlightOn
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Flashlight className="h-3.5 w-3.5 shrink-0" />
              <span>Torch</span>
            </span>
            <span className="font-mono text-[11px]">{hardware.flashlightOn ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={hardware.wifiOn}
            onClick={() => onUpdateHardware({ wifiOn: !hardware.wifiOn })}
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.wifiOn
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Wifi className="h-3.5 w-3.5 shrink-0" />
              <span>Wi-Fi</span>
            </span>
            <span className="font-mono text-[11px]">{hardware.wifiOn ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={hardware.bluetoothOn}
            onClick={() =>
              onUpdateHardware({
                bluetoothOn: !hardware.bluetoothOn,
                earbudsConnected: !hardware.bluetoothOn ? hardware.earbudsConnected : false,
              })
            }
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.bluetoothOn
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Bluetooth className="h-3.5 w-3.5 shrink-0" />
              <span>Bluetooth</span>
            </span>
            <span className="font-mono text-[11px]">{hardware.bluetoothOn ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={hardware.dndEnabled}
            onClick={() => onUpdateHardware({ dndEnabled: !hardware.dndEnabled })}
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.dndEnabled
                ? 'border-amber-600 bg-amber-50 text-amber-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Moon className="h-3.5 w-3.5 shrink-0" />
              <span>Do Not Disturb</span>
            </span>
            <span className="font-mono text-[11px]">{hardware.dndEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={hardware.drivingModeActive}
            onClick={() =>
              onUpdateHardware({
                drivingModeActive: !hardware.drivingModeActive,
                bluetoothOn: !hardware.drivingModeActive ? true : hardware.bluetoothOn,
              })
            }
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.drivingModeActive
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Car className="h-3.5 w-3.5 shrink-0" />
              <span>Driving Mode</span>
            </span>
            <span className="font-mono text-[11px]">
              {hardware.drivingModeActive ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            aria-pressed={hardware.earbudsConnected}
            onClick={() =>
              onUpdateHardware({
                earbudsConnected: !hardware.earbudsConnected,
                bluetoothOn: !hardware.earbudsConnected ? true : hardware.bluetoothOn,
              })
            }
            className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left font-medium transition-colors ${
              hardware.earbudsConnected
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Headphones className="h-3.5 w-3.5 shrink-0" />
              <span>BT Earbuds</span>
            </span>
            <span className="font-mono text-[11px]">
              {hardware.earbudsConnected ? 'LINKED' : 'OFF'}
            </span>
          </button>
        </div>

        {/* Ringer + Brightness + Volume */}
        <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3">
          <div>
            <span className="block font-medium text-slate-700">Ringer Mode</span>
            <div
              role="group"
              aria-label="Phone ringer mode"
              className="mt-1.5 inline-flex w-full rounded-lg bg-slate-100 p-0.5"
            >
              {(['normal', 'vibrate', 'silent'] as RingerMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={hardware.ringerMode === mode}
                  onClick={() => onUpdateHardware({ ringerMode: mode })}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium capitalize transition-colors ${
                    hardware.ringerMode === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="flex items-center justify-between font-medium text-slate-700">
              <span>Screen Brightness</span>
              <span className="font-mono text-slate-500 tabular-nums">
                {hardware.brightnessPct}%
              </span>
            </span>
            <input
              type="range"
              min="15"
              max="100"
              step="5"
              value={hardware.brightnessPct}
              onChange={(e) => onUpdateHardware({ brightnessPct: Number(e.target.value) })}
              className="mt-2 w-full accent-emerald-800"
            />
          </label>

          <label className="block">
            <span className="flex items-center justify-between font-medium text-slate-700">
              <span>Media Volume</span>
              <span className="font-mono text-slate-500 tabular-nums">
                {hardware.mediaVolumePct}%
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={hardware.mediaVolumePct}
              onChange={(e) => onUpdateHardware({ mediaVolumePct: Number(e.target.value) })}
              className="mt-2 w-full accent-emerald-800"
            />
          </label>
        </div>

        {/* Driving / Earbuds Auto-Announce Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={hardware.autoAnnounceIncoming}
              onChange={() =>
                onUpdateHardware({ autoAnnounceIncoming: !hardware.autoAnnounceIncoming })
              }
              className="h-3.5 w-3.5 accent-emerald-800"
            />
            <span>
              <span className="font-medium text-slate-900">
                Hands-Free Sender Announce (Driving / Earbuds)
              </span>{' '}
              — asks &ldquo;Padh kar sunau?&rdquo; before reading private messages aloud
            </span>
          </label>
          <button
            type="button"
            onClick={onSimulateDrivingIncoming}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-900 whitespace-nowrap"
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>Test Earbuds Announce</span>
          </button>
        </div>
      </div>

      {/* 2. Multi-Step Smart Routines */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Multi-Step Smart Routines
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Say one trigger phrase and {assistantName} chains hardware, alarm, and media steps automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showAddForm ? 'Close Builder' : 'New Routine'}</span>
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateRoutine}
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-slate-700">Routine Name</span>
                <input
                  type="text"
                  value={routineName}
                  onChange={(e) => setRoutineName(e.target.value)}
                  placeholder="e.g. Study Focus Mode"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">
                  Voice Triggers (comma-separated)
                </span>
                <input
                  type="text"
                  value={routineTrigger}
                  onChange={(e) => setRoutineTrigger(e.target.value)}
                  placeholder="study mode, padhai shuru karo"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={stepDnd}
                  onChange={() => setStepDnd((v) => !v)}
                  className="h-3.5 w-3.5 accent-emerald-800"
                />
                <span>Enable DND</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={stepPauseMedia}
                  onChange={() => setStepPauseMedia((v) => !v)}
                  className="h-3.5 w-3.5 accent-emerald-800"
                />
                <span>Pause Media</span>
              </label>
              <label className="block">
                <span className="flex justify-between font-medium text-slate-700">
                  <span>Brightness</span>
                  <span className="font-mono tabular-nums">{stepBrightness}%</span>
                </span>
                <input
                  type="range"
                  min="15"
                  max="100"
                  step="5"
                  value={stepBrightness}
                  onChange={(e) => setStepBrightness(Number(e.target.value))}
                  className="mt-1 w-full accent-emerald-800"
                />
              </label>
            </div>

            <label className="block">
              <span className="font-medium text-slate-700">Spoken Confirmation</span>
              <input
                type="text"
                value={stepSpeech}
                onChange={(e) => setStepSpeech(e.target.value)}
                placeholder="Study mode on hai — DND activate kar diya."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </label>

            {formError && <p className="text-xs font-medium text-red-700">{formError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-lg bg-emerald-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-900"
              >
                Save Smart Routine
              </button>
            </div>
          </form>
        )}

        <ul className="divide-y divide-slate-100 border-t border-b border-slate-100">
          {routines.map((routine) => (
            <li
              key={routine.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-slate-900">{routine.name}</p>
                  <span className="text-[11px] text-slate-500">
                    {routine.steps.length} steps · &ldquo;{routine.triggers[0]}&rdquo;
                  </span>
                </div>
                <p className="mt-0.5 text-slate-600">{routine.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunRoutine(routine)}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-800 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-900 whitespace-nowrap"
                >
                  <Play className="h-3 w-3" />
                  <span>Run</span>
                </button>
                <button
                  type="button"
                  aria-pressed={routine.enabled}
                  onClick={() => onToggleRoutine(routine.id)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {routine.enabled ? 'On' : 'Paused'}
                </button>
                {!routine.id.startsWith('routine-') || routines.length > 4 ? (
                  <button
                    type="button"
                    aria-label={`Delete ${routine.name}`}
                    onClick={() => onDeleteRoutine(routine.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
