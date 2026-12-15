import type { AlarmItem } from './types';

export type RingerMode = 'normal' | 'vibrate' | 'silent';

export interface DeviceHardwareState {
  flashlightOn: boolean;
  wifiOn: boolean;
  bluetoothOn: boolean;
  dndEnabled: boolean;
  ringerMode: RingerMode;
  brightnessPct: number;
  mediaVolumePct: number;
  batteryPct: number;
  drivingModeActive: boolean;
  earbudsConnected: boolean;
  autoAnnounceIncoming: boolean;
}

export const DEFAULT_HARDWARE_STATE: DeviceHardwareState = {
  flashlightOn: false,
  wifiOn: true,
  bluetoothOn: true,
  dndEnabled: false,
  ringerMode: 'normal',
  brightnessPct: 80,
  mediaVolumePct: 70,
  batteryPct: 94,
  drivingModeActive: false,
  earbudsConnected: false,
  autoAnnounceIncoming: true,
};

export type NoteCategory = 'note' | 'shopping' | 'todo';

export interface PersonalNote {
  id: string;
  content: string;
  category: NoteCategory;
  completed: boolean;
  createdAt: string;
}

export interface CountdownTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  status: 'running' | 'paused' | 'done';
}

export interface CalendarEventItem {
  id: string;
  title: string;
  dateLabel: string;
  timeLabel: string;
  location?: string;
}

export type RoutineStepAction =
  | { type: 'set_dnd'; enabled: boolean }
  | { type: 'set_brightness'; pct: number }
  | { type: 'set_ringer'; mode: RingerMode }
  | { type: 'set_wifi'; enabled: boolean }
  | { type: 'set_bluetooth'; enabled: boolean }
  | { type: 'set_flashlight'; enabled: boolean }
  | { type: 'set_driving_mode'; enabled: boolean }
  | { type: 'pause_media' }
  | { type: 'play_mood_music'; mood: string }
  | { type: 'ensure_alarm'; time24: string; label: string }
  | { type: 'speak'; message: string };

export interface SmartRoutine {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  enabled: boolean;
  steps: RoutineStepAction[];
}

export const SEED_NOTES: PersonalNote[] = [
  {
    id: 'note-1',
    content: 'Laptop charger aur HDMI cable office bag me rakhna hai',
    category: 'note',
    completed: false,
    createdAt: '08:15',
  },
  {
    id: 'shop-1',
    content: 'Fresh Milk (2 packets)',
    category: 'shopping',
    completed: false,
    createdAt: '08:40',
  },
  {
    id: 'shop-2',
    content: 'Brown Bread & Eggs',
    category: 'shopping',
    completed: false,
    createdAt: '08:42',
  },
  {
    id: 'todo-1',
    content: 'Pay broadband bill before 6 PM',
    category: 'todo',
    completed: false,
    createdAt: '09:00',
  },
];

export const SEED_CALENDAR_EVENTS: CalendarEventItem[] = [
  {
    id: 'cal-1',
    title: 'Product Design Review',
    dateLabel: 'Today',
    timeLabel: '11:30 AM',
    location: 'Google Meet',
  },
  {
    id: 'cal-2',
    title: 'Dentist Appointment',
    dateLabel: 'Tomorrow',
    timeLabel: '03:00 PM',
    location: 'City Dental Clinic',
  },
];

export const SEED_SMART_ROUTINES: SmartRoutine[] = [
  {
    id: 'routine-morning',
    name: 'Good Morning Routine',
    description: 'Turns off DND, brightens screen to 85%, sets normal ringer & greets you',
    triggers: ['good morning', 'good morning jarvis', 'subah routine', 'morning mode'],
    enabled: true,
    steps: [
      { type: 'set_dnd', enabled: false },
      { type: 'set_ringer', mode: 'normal' },
      { type: 'set_brightness', pct: 85 },
      { type: 'set_wifi', enabled: true },
      { type: 'speak', message: 'Good morning Boss! DND off kar diya, screen bright hai aur din ke liye sab ready hai.' },
    ],
  },
  {
    id: 'routine-office',
    name: 'Office Focus Mode',
    description: 'Sets vibrate ringer, Wi-Fi ON, 65% brightness & pauses media playback',
    triggers: ['office mode', 'office mode on', 'office pahunch gaya', 'work mode'],
    enabled: true,
    steps: [
      { type: 'set_ringer', mode: 'vibrate' },
      { type: 'set_wifi', enabled: true },
      { type: 'set_brightness', pct: 65 },
      { type: 'pause_media' },
      { type: 'speak', message: 'Office Focus Mode active hai — phone vibrate par set aur music pause kar diya.' },
    ],
  },
  {
    id: 'routine-driving',
    name: 'Driving & Earbuds Mode',
    description: 'Enables Bluetooth, Driving Auto-Announce & starts relaxing Hindi driving mix',
    triggers: ['driving mode', 'driving shuru karo', 'car mode', 'earbuds mode'],
    enabled: true,
    steps: [
      { type: 'set_bluetooth', enabled: true },
      { type: 'set_driving_mode', enabled: true },
      { type: 'set_brightness', pct: 90 },
      { type: 'play_mood_music', mood: 'lofi' },
      { type: 'speak', message: 'Driving Mode on hai — incoming WhatsApp aur calls hands-free announce karunga. Safe drive Boss!' },
    ],
  },
  {
    id: 'routine-night',
    name: 'Good Night Sleep Mode',
    description: 'Turns on DND, dims screen to 15%, pauses music & ensures 06:30 AM alarm is active',
    triggers: ['good night', 'good night jarvis', 'sone ja raha hoon', 'sleep mode'],
    enabled: true,
    steps: [
      { type: 'set_dnd', enabled: true },
      { type: 'set_brightness', pct: 15 },
      { type: 'set_flashlight', enabled: false },
      { type: 'pause_media' },
      { type: 'ensure_alarm', time24: '06:30', label: 'Morning Wake-Up' },
      { type: 'speak', message: 'Good night Boss! DND on hai, screen dim kar di aur subah 6:30 ka alarm active hai.' },
    ],
  },
];

export interface HardwareCommandOutcome {
  matched: boolean;
  nextState: DeviceHardwareState;
  statusLabel: string;
  spokenReply: string;
  detail: string;
}

function clampPct(value: number, min = 10, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Parses and applies Hinglish/English device hardware commands (Torch, Wi-Fi, Bluetooth, Brightness, Volume, DND, Driving, Battery).
 */
export function tryExecuteHardwareCommand(
  utterance: string,
  current: DeviceHardwareState
): HardwareCommandOutcome | null {
  const lower = utterance.toLowerCase().trim();
  if (!lower) return null;

  const wantsOff = /\b(off|band|close|disable|stop|hatao|hatado|mute)\b/.test(lower);
  const wantsOn = /\b(on|chalu|chalo|start|enable|open|jalao|jalo)\b/.test(lower);

  // Flashlight / Torch
  if (/\b(torch|flashlight|flash\s*light|light\s+jalao|light\s+band)\b/.test(lower)) {
    const nextVal = wantsOff ? false : wantsOn ? true : !current.flashlightOn;
    return {
      matched: true,
      nextState: { ...current, flashlightOn: nextVal },
      statusLabel: nextVal ? 'Flashlight ON' : 'Flashlight OFF',
      spokenReply: nextVal ? 'Torch on kar diya hai.' : 'Torch band kar diya hai.',
      detail: `CameraManager.setTorchMode(${nextVal})`,
    };
  }

  // Wi-Fi
  if (/\b(wi-?fi|wifi)\b/.test(lower)) {
    const nextVal = wantsOff ? false : wantsOn ? true : !current.wifiOn;
    return {
      matched: true,
      nextState: { ...current, wifiOn: nextVal },
      statusLabel: nextVal ? 'Wi-Fi ON' : 'Wi-Fi OFF',
      spokenReply: nextVal ? 'Wi-Fi on kar diya hai.' : 'Wi-Fi band kar diya hai.',
      detail: `Settings.Panel.ACTION_WIFI -> ${nextVal ? 'Enabled' : 'Disabled'}`,
    };
  }

  // Bluetooth
  if (/\b(bluetooth|bt)\b/.test(lower)) {
    const nextVal = wantsOff ? false : wantsOn ? true : !current.bluetoothOn;
    return {
      matched: true,
      nextState: {
        ...current,
        bluetoothOn: nextVal,
        earbudsConnected: nextVal ? current.earbudsConnected : false,
      },
      statusLabel: nextVal ? 'Bluetooth ON' : 'Bluetooth OFF',
      spokenReply: nextVal ? 'Bluetooth on kar diya hai.' : 'Bluetooth off kar diya hai.',
      detail: `BluetoothAdapter -> ${nextVal ? 'Enabled' : 'Disabled'}`,
    };
  }

  // Do Not Disturb
  if (/\b(dnd|do\s+not\s+disturb|disturb\s+mat)\b/.test(lower)) {
    const nextVal = wantsOff ? false : wantsOn ? true : !current.dndEnabled;
    return {
      matched: true,
      nextState: { ...current, dndEnabled: nextVal },
      statusLabel: nextVal ? 'Do Not Disturb ON' : 'Do Not Disturb OFF',
      spokenReply: nextVal
        ? 'Do Not Disturb on kar diya hai — notifications silent rahengi.'
        : 'Do Not Disturb band kar diya hai.',
      detail: `NotificationManager.setInterruptionFilter(${nextVal ? 'PRIORITY' : 'ALL'})`,
    };
  }

  // Driving / Earbuds hands-free mode
  if (/\b(driving\s+mode|car\s+mode|earbuds?\s+mode|hands\s*free\s+mode)\b/.test(lower)) {
    const nextVal = wantsOff ? false : wantsOn ? true : !current.drivingModeActive;
    return {
      matched: true,
      nextState: {
        ...current,
        drivingModeActive: nextVal,
        bluetoothOn: nextVal ? true : current.bluetoothOn,
      },
      statusLabel: nextVal ? 'Driving / Earbuds Mode ON' : 'Driving Mode OFF',
      spokenReply: nextVal
        ? 'Driving hands-free mode on hai — naye messages aur calls main khud announce karunga.'
        : 'Driving mode band kar diya hai.',
      detail: `DrivingHandsFreeController -> ${nextVal ? 'Active' : 'Off'}`,
    };
  }

  // Ringer mode (Silent / Vibrate / Ring)
  if (/\b(silent|vibrate|ring\s*mode|normal\s*mode|phone\s+silent|sound\s+normal)\b/.test(lower)) {
    const mode: RingerMode = lower.includes('vibrate')
      ? 'vibrate'
      : lower.includes('ring') || lower.includes('normal')
        ? 'normal'
        : 'silent';
    const labelMap: Record<RingerMode, string> = {
      normal: 'Ringer Normal',
      vibrate: 'Ringer Vibrate',
      silent: 'Phone Silent',
    };
    const replyMap: Record<RingerMode, string> = {
      normal: 'Phone ko normal ring mode par set kar diya hai.',
      vibrate: 'Phone vibrate mode par set ho gaya hai.',
      silent: 'Phone silent mode par kar diya hai.',
    };
    return {
      matched: true,
      nextState: { ...current, ringerMode: mode },
      statusLabel: labelMap[mode],
      spokenReply: replyMap[mode],
      detail: `AudioManager.ringerMode = ${mode.toUpperCase()}`,
    };
  }

  // Brightness
  if (/\b(brightness|bright|dim\s+screen|screen\s+dim|screen\s+light)\b/.test(lower)) {
    const numMatch = lower.match(/\b(\d{1,3})\s*%?/);
    let nextPct = current.brightnessPct;
    if (numMatch) {
      nextPct = clampPct(Number(numMatch[1]), 10, 100);
    } else if (/\b(full|max|100|zyada|high)\b/.test(lower)) {
      nextPct = 100;
    } else if (/\b(low|dim|minimum|kam\s+karo|decrease|down)\b/.test(lower)) {
      nextPct = clampPct(current.brightnessPct - 25, 15, 100);
    } else if (/\b(badhao|increase|up|more)\b/.test(lower)) {
      nextPct = clampPct(current.brightnessPct + 25, 15, 100);
    }
    return {
      matched: true,
      nextState: { ...current, brightnessPct: nextPct },
      statusLabel: `Brightness ${nextPct}%`,
      spokenReply: `Screen brightness ${nextPct} percent set kar di hai.`,
      detail: `Settings.System.SCREEN_BRIGHTNESS = ${nextPct}%`,
    };
  }

  // Volume
  if (/\b(volume|awaaz\s+badhao|awaaz\s+kam|sound\s+badhao|sound\s+kam)\b/.test(lower)) {
    const numMatch = lower.match(/\b(\d{1,3})\s*%?/);
    let nextPct = current.mediaVolumePct;
    if (numMatch) {
      nextPct = clampPct(Number(numMatch[1]), 0, 100);
    } else if (/\b(mute|zero|band)\b/.test(lower)) {
      nextPct = 0;
    } else if (/\b(full|max)\b/.test(lower)) {
      nextPct = 100;
    } else if (/\b(kam|low|down|decrease)\b/.test(lower)) {
      nextPct = clampPct(current.mediaVolumePct - 20, 0, 100);
    } else {
      nextPct = clampPct(current.mediaVolumePct + 20, 0, 100);
    }
    return {
      matched: true,
      nextState: { ...current, mediaVolumePct: nextPct },
      statusLabel: `Media Volume ${nextPct}%`,
      spokenReply: `Media volume ${nextPct} percent kar diya hai.`,
      detail: `AudioManager.STREAM_MUSIC = ${nextPct}%`,
    };
  }

  // Battery / Status readout
  if (/\b(battery|charge\s+kitna|charging|device\s+status)\b/.test(lower)) {
    return {
      matched: true,
      nextState: current,
      statusLabel: `Battery ${current.batteryPct}%`,
      spokenReply: `Phone ki battery ${current.batteryPct} percent hai. Wi-Fi ${current.wifiOn ? 'on' : 'off'} aur DND ${current.dndEnabled ? 'on' : 'off'} hai.`,
      detail: `BatteryManager capacity=${current.batteryPct}%`,
    };
  }

  return null;
}

export type ProductivityVoiceAction =
  | { kind: 'add_note'; category: NoteCategory; content: string; spokenReply: string }
  | { kind: 'read_notes'; category: NoteCategory | 'all'; spokenReply: string }
  | { kind: 'start_timer'; durationSeconds: number; label: string; spokenReply: string }
  | { kind: 'stop_timers'; spokenReply: string }
  | { kind: 'add_calendar_event'; title: string; dateLabel: string; timeLabel: string; spokenReply: string }
  | { kind: 'read_calendar'; spokenReply: string };

/**
 * Parses voice commands for Notes, Shopping/To-Do lists, Countdown Timers, and Calendar Events.
 */
export function parseProductivityCommand(
  utterance: string,
  notes: PersonalNote[],
  events: CalendarEventItem[]
): ProductivityVoiceAction | null {
  const cleaned = utterance.trim();
  const lower = cleaned.toLowerCase();

  // 1. Stop / Cancel Timer
  if (/\b(stop|cancel|band|pause)\b.*\btimer\b|\btimer\b.*\b(stop|cancel|band|pause)\b/.test(lower)) {
    return {
      kind: 'stop_timers',
      spokenReply: 'Running timer pause kar diya hai.',
    };
  }

  // 2. Start Countdown Timer ("10 minute ka timer lagao", "Set a 45 second timer for tea")
  if (/\btimer\b/.test(lower)) {
    const durMatch = lower.match(
      /(\d+)\s*(hour|hours|hr|hrs|ghanta|ghante|minute|minutes|min|mins|second|seconds|sec|secs)/i
    );
    if (durMatch) {
      const amount = Math.max(1, Number(durMatch[1]));
      const unit = durMatch[2].toLowerCase();
      const multiplier = unit.startsWith('h') || unit.startsWith('g') ? 3600 : unit.startsWith('m') ? 60 : 1;
      const durationSeconds = Math.min(amount * multiplier, 6 * 3600);
      const labelMatch = cleaned.match(/(?:for|ke\s+liye)\s+(.+)$/i);
      const label = labelMatch?.[1]?.trim() || `${amount} ${unit.startsWith('s') ? 'sec' : unit.startsWith('h') || unit.startsWith('g') ? 'hr' : 'min'} Timer`;
      return {
        kind: 'start_timer',
        durationSeconds,
        label,
        spokenReply: `${amount} ${unit.startsWith('s') ? 'second' : unit.startsWith('h') || unit.startsWith('g') ? 'ghante' : 'minute'} ka timer start kar diya hai.`,
      };
    }
  }

  // 3. Read Shopping List / Notes / To-Do
  if (
    /\b(read|sunao|batao|show|dikhao|kya\s+hai)\b/.test(lower) &&
    /\b(shopping\s*list|grocery|notes?|to-?do)\b/.test(lower)
  ) {
    const category: NoteCategory | 'all' = lower.includes('shopping') || lower.includes('grocery')
      ? 'shopping'
      : lower.includes('to-do') || lower.includes('todo')
        ? 'todo'
        : 'all';
    const matching = notes.filter((n) => !n.completed && (category === 'all' || n.category === category));
    if (matching.length === 0) {
      return {
        kind: 'read_notes',
        category,
        spokenReply:
          category === 'shopping'
            ? 'Aapki shopping list abhi khaali hai.'
            : 'Abhi koi pending note ya task nahi hai.',
      };
    }
    const itemsText = matching
      .slice(0, 5)
      .map((n) => n.content)
      .join(', ');
    return {
      kind: 'read_notes',
      category,
      spokenReply: `${category === 'shopping' ? 'Shopping list' : 'Notes'} me ${matching.length} items hain: ${itemsText}.`,
    };
  }

  // 4. Add to Shopping List ("Shopping list me doodh add karo", "Add eggs to shopping list")
  const shoppingHi = cleaned.match(/shopping\s*list\s+me\s+(.+?)\s+(?:add|jod|likh|daal)\b/i);
  const shoppingEn = cleaned.match(/\badd\s+(.+?)\s+to\s+(?:my\s+)?shopping\s*list\b/i);
  const shoppingItem = (shoppingHi?.[1] || shoppingEn?.[1] || '').trim();
  if (shoppingItem) {
    return {
      kind: 'add_note',
      category: 'shopping',
      content: shoppingItem,
      spokenReply: `"${shoppingItem}" ko aapki shopping list me add kar diya hai.`,
    };
  }

  // 5. Take a Quick Note / To-Do ("Note likho ...", "Take a note ...", "Add todo ...")
  const noteMatch = cleaned.match(
    /^(?:take\s+a\s+note|note\s+likho|note\s+karo|note\s+save\s+karo|add\s+(?:a\s+)?note|add\s+to-?do|to-?do\s+add\s+karo)\s*[:,-]?\s*(.+)$/i
  );
  if (noteMatch?.[1]?.trim()) {
    const isTodo = /\bto-?do\b/i.test(cleaned);
    const content = noteMatch[1].trim();
    return {
      kind: 'add_note',
      category: isTodo ? 'todo' : 'note',
      content,
      spokenReply: isTodo
        ? `To-do task "${content}" add kar diya hai.`
        : `Note save kar liya hai: "${content}".`,
    };
  }

  // 6. Read Calendar Events
  if (
    /\b(calendar|schedule|meetings?|events?)\b/.test(lower) &&
    /\b(read|batao|sunao|kya\s+hai|show|check|dikhao|today|aaj)\b/.test(lower) &&
    !/\b(add|create|schedule\s+a|set|book)\b/.test(lower)
  ) {
    if (events.length === 0) {
      return {
        kind: 'read_calendar',
        spokenReply: 'Calendar me abhi koi upcoming event nahi hai.',
      };
    }
    const summary = events
      .slice(0, 3)
      .map((e) => `${e.title} (${e.dateLabel} ${e.timeLabel})`)
      .join(', ');
    return {
      kind: 'read_calendar',
      spokenReply: `Aapke calendar me ${events.length} events hain: ${summary}.`,
    };
  }

  // 7. Add Calendar Event ("Kal 3 baje dentist meeting add karo", "Add calendar event Team Sync at 4 PM")
  if (/\b(calendar|meeting|appointment|event)\b/.test(lower) && /\b(add|create|set|book|schedule|likho)\b/.test(lower)) {
    const dateLabel = /\b(kal|tomorrow)\b/i.test(lower) ? 'Tomorrow' : 'Today';
    const timeMatch = cleaned.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|baje))\b/i);
    const timeLabel = timeMatch
      ? timeMatch[1].replace(/\bbaje\b/i, ':00').replace(/\s+/g, ' ').trim().toUpperCase()
      : '04:00 PM';
    const titleClean = cleaned
      .replace(/\b(add|create|set|book|schedule|calendar|event|kal|tomorrow|today|aaj|ko|ka|ki|ke|at|on|for|karo|likho|me)\b/gi, ' ')
      .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const title = titleClean.length >= 2 ? titleClean : 'New Meeting';
    return {
      kind: 'add_calendar_event',
      title,
      dateLabel,
      timeLabel,
      spokenReply: `Calendar me "${title}" (${dateLabel} ${timeLabel}) add kar diya hai.`,
    };
  }

  return null;
}

export interface NavigationRequest {
  destination: string;
  mapsUrl: string;
  spokenReply: string;
}

/**
 * Parses Hinglish/English navigation commands ("Office ka rasta dikhao", "Navigate to Airport").
 */
export function parseNavigationCommand(utterance: string): NavigationRequest | null {
  const cleaned = utterance.trim();
  const patterns = [
    /(?:navigate\s+to|directions\s+to|route\s+to|take\s+me\s+to|maps?\s+to)\s+(.+)$/i,
    /^(.+?)\s+(?:ka\s+rasta|ki\s+direction|jaane\s+ka\s+rasta|navigate\s+karo|le\s+chalo)\b/i,
    /(?:rasta\s+dikhao|route\s+dikhao)\s+(.+)$/i,
  ];

  for (const regex of patterns) {
    const m = cleaned.match(regex);
    if (m?.[1]) {
      const destination = m[1]
        .replace(/\b(dikhao|batao|karo|please|on\s+google\s+maps|google\s+maps\s+par)\b/gi, '')
        .trim();
      if (destination.length >= 2) {
        return {
          destination,
          mapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`,
          spokenReply: `Google Maps par "${destination}" ka turn-by-turn rasta khol raha hoon.`,
        };
      }
    }
  }
  return null;
}

/**
 * Detects queries that need real-time Google Search grounding (live weather, news, cricket/sports, currency, factual knowledge).
 */
export function isLiveWebOrWeatherQuery(utterance: string): boolean {
  const lower = utterance.toLowerCase().trim();
  if (!lower) return false;
  return (
    /\b(weather|mausam|baarish|rain|temperature|temp|forecast)\b/.test(lower) ||
    /\b(news|khabar|headlines|latest|aaj\s+ki\s+news)\b/.test(lower) ||
    /\b(cricket|match|score|ipl|stock\s*price|share\s*price|gold\s*rate|bitcoin|usd\s+to\s+inr|dollar\s+rate)\b/.test(lower) ||
    /\b(search\s+google|google\s+karo|web\s+search|who\s+is|who\s+won|what\s+is\s+the\s+capital|kya\s+rate\s+hai|kitna\s+baje\s+match)\b/.test(lower)
  );
}

export function matchSmartRoutine(
  utterance: string,
  routines: SmartRoutine[]
): SmartRoutine | null {
  const normalized = utterance
    .toLowerCase()
    .replace(/^(?:hey|ok|okay|hi|hello)\s+(?:jarvis|friday)\s*[,!]?\s*/i, '')
    .trim();
  if (!normalized) return null;

  for (const routine of routines) {
    if (!routine.enabled) continue;
    for (const trig of routine.triggers) {
      const t = trig.toLowerCase().trim();
      if (t && (normalized === t || normalized.includes(t))) {
        return routine;
      }
    }
  }
  return null;
}

export interface RoutineExecutionSummary {
  routine: SmartRoutine;
  nextHardware: DeviceHardwareState;
  executedSteps: string[];
  pauseMedia: boolean;
  playMood: string | null;
  ensureAlarm: { time24: string; label: string } | null;
  spokenSummary: string;
}

/**
 * Executes a Multi-Step Smart Routine deterministically and returns updated device state & step trace.
 */
export function executeSmartRoutine(
  routine: SmartRoutine,
  currentHardware: DeviceHardwareState,
  existingAlarms: AlarmItem[]
): RoutineExecutionSummary {
  let hw = { ...currentHardware };
  const executedSteps: string[] = [];
  let pauseMedia = false;
  let playMood: string | null = null;
  let ensureAlarm: { time24: string; label: string } | null = null;
  let spokenSummary = `${routine.name} complete ho gaya hai.`;

  for (const step of routine.steps) {
    switch (step.type) {
      case 'set_dnd':
        hw = { ...hw, dndEnabled: step.enabled };
        executedSteps.push(`Do Not Disturb -> ${step.enabled ? 'ON' : 'OFF'}`);
        break;
      case 'set_brightness':
        hw = { ...hw, brightnessPct: clampPct(step.pct, 10, 100) };
        executedSteps.push(`Screen Brightness -> ${hw.brightnessPct}%`);
        break;
      case 'set_ringer':
        hw = { ...hw, ringerMode: step.mode };
        executedSteps.push(`Ringer Mode -> ${step.mode.toUpperCase()}`);
        break;
      case 'set_wifi':
        hw = { ...hw, wifiOn: step.enabled };
        executedSteps.push(`Wi-Fi -> ${step.enabled ? 'ON' : 'OFF'}`);
        break;
      case 'set_bluetooth':
        hw = { ...hw, bluetoothOn: step.enabled };
        executedSteps.push(`Bluetooth -> ${step.enabled ? 'ON' : 'OFF'}`);
        break;
      case 'set_flashlight':
        hw = { ...hw, flashlightOn: step.enabled };
        executedSteps.push(`Flashlight -> ${step.enabled ? 'ON' : 'OFF'}`);
        break;
      case 'set_driving_mode':
        hw = { ...hw, drivingModeActive: step.enabled };
        executedSteps.push(`Driving Hands-Free -> ${step.enabled ? 'ON' : 'OFF'}`);
        break;
      case 'pause_media':
        pauseMedia = true;
        executedSteps.push('Media Playback -> Paused');
        break;
      case 'play_mood_music':
        playMood = step.mood;
        executedSteps.push(`Music -> ${step.mood} Hindi Mix`);
        break;
      case 'ensure_alarm': {
        const alreadyExists = existingAlarms.some((a) => a.time24 === step.time24 && a.enabled);
        ensureAlarm = { time24: step.time24, label: step.label };
        executedSteps.push(
          alreadyExists
            ? `Alarm ${step.time24} (${step.label}) -> Verified Active`
            : `Alarm ${step.time24} (${step.label}) -> Scheduled`
        );
        break;
      }
      case 'speak':
        spokenSummary = step.message;
        break;
    }
  }

  return {
    routine,
    nextHardware: hw,
    executedSteps,
    pauseMedia,
    playMood,
    ensureAlarm,
    spokenSummary,
  };
}

export function formatSecondsClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
