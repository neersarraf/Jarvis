/**
 * Natural Hinglish / Devanagari Hindi understanding & 24+ voice command tools
 * for the Web Simulator (mirrors Android APK HinglishNaturalUnderstanding + JarvisCommandEngine).
 */

import type { DeviceHardwareState, PersonalNote } from './assistantPowerSuite';
import type { ContactRecord } from './types';

export interface CommandGuideCategory {
  title: string;
  examples: string[];
}

export interface NaturalVoiceToolResult {
  statusLabel: string;
  spokenReply: string;
  stage: string;
  detail: string;
  quickReplies?: string[];
  nextHardware?: DeviceHardwareState;
  clearNotesCategory?: 'note' | 'shopping' | 'all';
  deleteLatestNoteCategory?: 'note' | 'shopping' | 'all';
  clipboardText?: string;
  externalUrl?: string;
  navigationDestination?: string;
  callContactName?: string;
}

const DEVANAGARI_REPLACEMENTS: Array<[string, string]> = [
  ['हे जार्विस', 'hey jarvis'],
  ['हे जर्विस', 'hey jarvis'],
  ['जार्विस', 'jarvis'],
  ['जर्विस', 'jarvis'],
  ['नोटिफिकेशन', 'notification'],
  ['नोटिफिकेशंस', 'notifications'],
  ['व्हाट्सएप', 'whatsapp'],
  ['यूट्यूब', 'youtube'],
  ['इंस्टाग्राम', 'instagram'],
  ['फेसबुक', 'facebook'],
  ['टेलीग्राम', 'telegram'],
  ['गूगल मैप्स', 'google maps'],
  ['गूगल', 'google'],
  ['जीमेल', 'gmail'],
  ['कैमरा', 'camera'],
  ['फोटो', 'photo'],
  ['सेल्फी', 'selfie'],
  ['वीडियो', 'video'],
  ['रिकॉर्ड', 'record'],
  ['स्टॉप', 'stop'],
  ['बंद करो', 'band karo'],
  ['चालू करो', 'on karo'],
  ['खोलो', 'kholo'],
  ['लगाओ', 'lagao'],
  ['बजाओ', 'bajao'],
  ['चलाओ', 'chalao'],
  ['दिखाओ', 'dikhao'],
  ['बताओ', 'batao'],
  ['भेजो', 'bhejo'],
  ['कॉल करो', 'call karo'],
  ['कॉल', 'call'],
  ['मैसेज', 'message'],
  ['म्यूजिक', 'music'],
  ['गाना', 'gaana'],
  ['टॉर्च', 'torch'],
  ['फ्लैशलाइट', 'flashlight'],
  ['बैटरी', 'battery'],
  ['ब्राइटनेस', 'brightness'],
  ['वॉल्यूम', 'volume'],
  ['आवाज', 'awaz'],
  ['वाईफाई', 'wifi'],
  ['ब्लूटूथ', 'bluetooth'],
  ['साइलेंट', 'silent'],
  ['वाइब्रेट', 'vibrate'],
  ['अलार्म', 'alarm'],
  ['टाइमर', 'timer'],
  ['मौसम', 'mausam'],
  ['समय', 'time'],
  ['तारीख', 'date'],
  ['रास्ता', 'rasta'],
  ['नेविगेट', 'navigate'],
  ['शॉपिंग लिस्ट', 'shopping list'],
  ['नोट्स', 'notes'],
  ['नोट', 'note'],
  ['रिमाइंडर', 'reminder'],
  ['ईमेल', 'email'],
  ['सर्च करो', 'search karo'],
  ['ढूंढो', 'dhundo'],
  ['मदद', 'help'],
  ['जोक', 'joke'],
  ['मोटिवेशन', 'motivation'],
  ['दोबारा बोलो', 'dobara bolo'],
  ['फिर से बोलो', 'repeat'],
  ['कितना होता है', 'kitna hota hai'],
  ['प्रतिशत', 'percent'],
  ['गुणा', 'multiply'],
  ['भाग', 'divide'],
  ['जोड़', 'plus'],
  ['घटा', 'minus'],
  ['पास में', 'paas me'],
  ['नजदीक', 'nearby'],
  ['हॉटस्पॉट', 'hotspot'],
  ['लोकेशन', 'location'],
  ['रोटेशन', 'auto rotate'],
  ['म्यूट', 'mute'],
  ['अनम्यूट', 'unmute'],
  ['शेयर करो', 'share karo'],
  ['कॉपी करो', 'copy karo'],
  ['इमरजेंसी', 'emergency'],
  ['पुलिस', 'police'],
  ['एम्बुलेंस', 'ambulance'],
  ['सिक्का उछालो', 'coin toss'],
  ['पासा फेंको', 'dice roll'],
  ['और', 'aur'],
  ['फिर', 'phir'],
  ['एक', '1'],
  ['दो', '2'],
  ['तीन', '3'],
  ['चार', '4'],
  ['पांच', '5'],
  ['पाँच', '5'],
  ['छह', '6'],
  ['सात', '7'],
  ['आठ', '8'],
  ['नौ', '9'],
  ['दस', '10'],
  ['पंद्रह', '15'],
  ['बीस', '20'],
  ['पच्चीस', '25'],
  ['तीस', '30'],
  ['पचास', '50'],
  ['सौ', '100'],
];

const POLITE_PREFIX_REGEX =
  /^(?:please|plz|pls|zara|jara|thoda|ek\s+kaam\s+karo|ek\s+minute|suno|sun\s+na|bhai|yaar|boss|can\s+you|could\s+you|would\s+you|will\s+you|kya\s+tum|kya\s+aap|mujhe|mere\s+liye|jaldi\s+se|turant)\s+/i;

/**
 * Normalizes Devanagari Hindi text, trims polite Hinglish fillers, and collapses whitespace.
 */
export function normalizeHinglishCommand(raw: string): string {
  let text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return '';

  if (/[\u0900-\u097F]/.test(text)) {
    for (const [hindi, hinglish] of DEVANAGARI_REPLACEMENTS) {
      if (text.includes(hindi)) {
        text = text.split(hindi).join(hinglish);
      }
    }
  }

  let cleaned = text.trim();
  for (let i = 0; i < 3; i++) {
    const next = cleaned.replace(POLITE_PREFIX_REGEX, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Splits chained multi-commands joined by "aur", "and", "phir", "then", or "uske baad".
 * Never splits inside message/note/reminder/email/copy/share/math payloads.
 */
export function splitCompoundCommands(cleaned: string): string[] {
  const lower = cleaned.toLowerCase();
  if (
    /^(whatsapp|sms|message|msg|reply|email|mail|note|shopping|remember|remind|yaad|copy|share)\b/.test(
      lower
    ) ||
    /\d+\s*(?:\+|-|\*|\/|plus|minus|into|times|divide|percent|%)\s*\d+/.test(lower)
  ) {
    return [cleaned];
  }

  const parts = cleaned
    .split(/\s+(?:and\s+then|aur\s+phir|uske\s+baad|phir|then|aur|and)\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 3);

  if (parts.length < 2 || parts.length > 3) {
    return [cleaned];
  }

  const actionKeyword =
    /(torch|flash|wifi|wi-fi|bluetooth|bright|volume|vol|mute|unmute|silent|ring|vibrate|dnd|do\s+not\s+disturb|rotate|battery|health|storage|ram|open|kholo|camera|selfie|photo|video|music|gaana|song|play|pause|stop|next|alarm|timer|call|time|date|hotspot|location|gps|airplane|settings)/i;

  const looksLikeChainedActions = parts.every((p) => actionKeyword.test(p));
  return looksLikeChainedActions ? parts : [cleaned];
}

function formatNumber(n: number): string {
  if (Math.abs(n - Math.round(n)) < 1e-6) {
    return String(Math.round(n));
  }
  return Number(n.toFixed(2)).toString();
}

export function tryEvaluateVoiceMath(raw: string): { spokenReply: string; statusLabel: string } | null {
  const lower = raw
    .trim()
    .toLowerCase()
    .replace(/kitna\s+hota\s+hai|kitna\s+hoga|calculate|what\s+is|kya\s+hota\s+hai|=/g, '')
    .trim();

  const sqrtMatch = /(?:square\s+root|sqrt|root)\s+(?:of\s+)?(\d+(?:\.\d+)?)/.exec(lower);
  if (sqrtMatch) {
    const v = Number(sqrtMatch[1]);
    if (!Number.isNaN(v) && v >= 0) {
      const res = formatNumber(Math.sqrt(v));
      return {
        spokenReply: `Root ${formatNumber(v)} ka answer ${res} hota hai.`,
        statusLabel: `Calc: ${res}`,
      };
    }
  }

  const pctEn = /(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)\s+(?:of|ka)\s+(\d+(?:\.\d+)?)/.exec(lower);
  if (pctEn) {
    const pct = Number(pctEn[1]);
    const base = Number(pctEn[2]);
    const ans = formatNumber((pct / 100) * base);
    return {
      spokenReply: `${formatNumber(base)} ka ${formatNumber(pct)} percent ${ans} hota hai.`,
      statusLabel: `Calc: ${ans}`,
    };
  }

  const pctHi = /(\d+(?:\.\d+)?)\s+ka\s+(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat)/.exec(lower);
  if (pctHi) {
    const base = Number(pctHi[1]);
    const pct = Number(pctHi[2]);
    const ans = formatNumber((pct / 100) * base);
    return {
      spokenReply: `${formatNumber(base)} ka ${formatNumber(pct)} percent ${ans} hota hai.`,
      statusLabel: `Calc: ${ans}`,
    };
  }

  const bin =
    /(-?\d+(?:\.\d+)?)\s*(\+|-|\*|×|x|\/|÷|plus|jod|minus|ghata|times|into|multiply|multiplied\s+by|guna|divide|divided\s+by|bhaag|by)\s*(-?\d+(?:\.\d+)?)/.exec(
      lower
    );
  if (!bin) return null;

  const a = Number(bin[1]);
  const op = bin[2].trim();
  const b = Number(bin[3]);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;

  let res: number;
  if (['+', 'plus', 'jod'].includes(op)) res = a + b;
  else if (['-', 'minus', 'ghata'].includes(op)) res = a - b;
  else if (['*', '×', 'x', 'times', 'into', 'multiply', 'multiplied by', 'guna'].includes(op)) res = a * b;
  else if (['/', '÷', 'divide', 'divided by', 'bhaag', 'by'].includes(op)) {
    if (Math.abs(b) < 1e-9) {
      return { spokenReply: 'Zero se divide nahi kiya ja sakta.', statusLabel: 'Math Error' };
    }
    res = a / b;
  } else {
    return null;
  }

  const f = formatNumber(res);
  return {
    spokenReply: `${formatNumber(a)} aur ${formatNumber(b)} ka answer ${f} hota hai.`,
    statusLabel: `Calc: ${f}`,
  };
}

function canonicalUnit(u: string): string {
  switch (u) {
    case 'km':
    case 'kilometer':
    case 'kilometers':
      return 'km';
    case 'mile':
    case 'miles':
      return 'miles';
    case 'kg':
    case 'kilogram':
    case 'kilo':
      return 'kg';
    case 'lb':
    case 'lbs':
    case 'pound':
    case 'pounds':
      return 'pounds';
    case 'c':
    case 'celsius':
      return 'celsius';
    case 'f':
    case 'fahrenheit':
      return 'fahrenheit';
    case 'ft':
    case 'foot':
    case 'feet':
      return 'feet';
    case 'cm':
    case 'centimeter':
      return 'cm';
    case 'inch':
    case 'inches':
      return 'inch';
    case 'm':
    case 'meter':
    case 'meters':
      return 'meter';
    default:
      return u;
  }
}

export function tryConvertVoiceUnits(raw: string): { spokenReply: string; statusLabel: string } | null {
  const lower = raw.trim().toLowerCase();
  const m =
    /(-?\d+(?:\.\d+)?)\s*(km|kilometer|kilometers|mile|miles|kg|kilogram|kilo|lb|lbs|pound|pounds|celsius|c|fahrenheit|f|feet|foot|ft|cm|centimeter|inch|inches|meter|meters|m|gb|mb)\s+(?:to|in|into|me|mein)\s+(km|kilometer|kilometers|mile|miles|kg|kilogram|kilo|lb|lbs|pound|pounds|celsius|c|fahrenheit|f|feet|foot|ft|cm|centimeter|inch|inches|meter|meters|m|gb|mb)\b/.exec(
      lower
    );
  if (!m) return null;

  const v = Number(m[1]);
  const from = canonicalUnit(m[2]);
  const to = canonicalUnit(m[3]);
  if (from === to) {
    return { spokenReply: `${formatNumber(v)} ${from} hi rahega.`, statusLabel: 'Convert' };
  }

  const key = `${from}->${to}`;
  const table: Record<string, (x: number) => number> = {
    'km->miles': (x) => x * 0.621371,
    'miles->km': (x) => x * 1.60934,
    'kg->pounds': (x) => x * 2.20462,
    'pounds->kg': (x) => x * 0.453592,
    'celsius->fahrenheit': (x) => (x * 9) / 5 + 32,
    'fahrenheit->celsius': (x) => ((x - 32) * 5) / 9,
    'feet->cm': (x) => x * 30.48,
    'cm->feet': (x) => x / 30.48,
    'inch->cm': (x) => x * 2.54,
    'cm->inch': (x) => x / 2.54,
    'meter->feet': (x) => x * 3.28084,
    'feet->meter': (x) => x / 3.28084,
    'gb->mb': (x) => x * 1024,
    'mb->gb': (x) => x / 1024,
  };

  const fn = table[key];
  if (!fn) return null;

  const fIn = formatNumber(v);
  const fOut = formatNumber(fn(v));
  return {
    spokenReply: `${fIn} ${from} lagbhag ${fOut} ${to} ke barabar hota hai.`,
    statusLabel: `${fIn} ${from} = ${fOut} ${to}`,
  };
}

export function tryHandleNaturalVoiceTool(
  rawInput: string,
  ctx: {
    assistantName: string;
    lastSpokenReply: string;
    hardware: DeviceHardwareState;
    contacts: ContactRecord[];
    notes: PersonalNote[];
    lastCalledName?: string;
  }
): NaturalVoiceToolResult | null {
  const cleaned = normalizeHinglishCommand(rawInput);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // 1. Repeat last spoken response
  if (
    /^(?:repeat|repeat\s+that|say\s+again|dobara\s+bolo|phir\s+se\s+bolo|kya\s+bola|ek\s+baar\s+aur\s+bolo)$/.test(
      lower
    )
  ) {
    return {
      statusLabel: 'Repeated Reply',
      spokenReply:
        ctx.lastSpokenReply || 'Abhi tak koi pichla message nahi hai. Aap koi naya command boliye.',
      stage: 'NaturalVoiceTools',
      detail: 'Repeated the last spoken response on demand.',
    };
  }

  // 2. Help / What can you do?
  if (
    /^(?:help|madad|commands|command\s+list|all\s+commands|what\s+can\s+you\s+do|kya\s+kar\s+sakte\s+ho|tum\s+kya\s+kar\s+sakte\s+ho|commands\s+batao|features\s+batao)$/.test(
      lower
    )
  ) {
    return {
      statusLabel: `${ctx.assistantName} Capabilities (25+)`,
      spokenReply:
        'Main Calls, Redial, Selfie/Video/Audio Record, Music, Notifications, WhatsApp/SMS/Email, Torch, Settings, Phone Health, Math Calculator, Unit Converter, Amazon/Flipkart/YouTube Search, Nearby Maps, Notes, Timers, Alarms, Clipboard, SOS, Coin Toss aur Jokes sab kar sakta hoon.',
      stage: 'NaturalVoiceTools',
      detail: 'Listed 25+ supported Hinglish and English voice capabilities.',
      quickReplies: ['Phone health batao', 'Selfie lo', '250 plus 480', 'Ek joke sunao'],
    };
  }

  // 3. Phone Health / Storage / RAM diagnostics
  if (
    /\b(phone\s+health|device\s+status|system\s+status|phone\s+status|storage\s+kitna|storage\s+batao|memory\s+batao|ram\s+kitna|ram\s+batao|check\s+storage|check\s+ram)\b/.test(
      lower
    )
  ) {
    const bat = ctx.hardware.batteryPct;
    return {
      statusLabel: `Health · ${bat}% · 48.2GB Free`,
      spokenReply: `Phone health report: Battery ${bat} percent, Free storage 48.2 GB out of 128 GB, aur Free RAM 3.6 GB out of 8 GB available hai.`,
      stage: 'DeviceHardwareController',
      detail: 'Checked Battery, Storage (StatFs), and RAM (ActivityManager) diagnostics.',
    };
  }

  // 4. Mute / Unmute media audio
  if (/\b(unmute|awaz\s+chalu|sound\s+wapas|mute\s+hatao|mute\s+off)\b/.test(lower)) {
    const nextHardware = { ...ctx.hardware, mediaVolumePct: Math.max(ctx.hardware.mediaVolumePct, 60) };
    return {
      statusLabel: 'Sound Unmuted',
      spokenReply: 'Media sound unmute kar diya hai.',
      stage: 'DeviceHardwareController',
      detail: `Restored media volume to ${nextHardware.mediaVolumePct}%.`,
      nextHardware,
    };
  }
  if (/\b(mute\s+karo|mute\s+audio|mute\s+sound|mute\s+volume|volume\s+mute|sound\s+band)\b/.test(lower) || lower === 'mute') {
    const nextHardware = { ...ctx.hardware, mediaVolumePct: 0 };
    return {
      statusLabel: 'Sound Muted',
      spokenReply: 'Media sound mute kar diya hai.',
      stage: 'DeviceHardwareController',
      detail: 'Muted media volume to 0%.',
      nextHardware,
    };
  }

  // 5. Auto-Rotation ON/OFF
  if (/\b(auto\s*rotat|screen\s+rotat|rotation)\b/.test(lower)) {
    const turnOn = !/\b(off|band|disable|lock)\b/.test(lower);
    return {
      statusLabel: turnOn ? 'Auto-Rotate ON' : 'Auto-Rotate OFF',
      spokenReply: turnOn ? 'Screen auto-rotation chalu kar diya hai.' : 'Screen auto-rotation band kar diya hai.',
      stage: 'DeviceHardwareController',
      detail: `Set Settings.System.ACCELEROMETER_ROTATION=${turnOn ? 1 : 0}.`,
    };
  }

  // 6. System Settings deep-links (Hotspot, Airplane, Location, Mobile Data, Battery Saver, Display/Dark Mode, Sound)
  if (/\b(hotspot|tethering)\b/.test(lower)) {
    return {
      statusLabel: 'Hotspot Settings',
      spokenReply: 'Hotspot aur wireless settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_WIRELESS_SETTINGS for Hotspot toggle.',
    };
  }
  if (/\b(airplane\s+mode|flight\s+mode)\b/.test(lower)) {
    return {
      statusLabel: 'Airplane Mode Settings',
      spokenReply: 'Airplane mode settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_AIRPLANE_MODE_SETTINGS.',
    };
  }
  if (/\b(location|gps)\b/.test(lower) && /\b(on|off|open|kholo|settings|band|chalu|enable|disable)\b/.test(lower)) {
    return {
      statusLabel: 'Location / GPS Settings',
      spokenReply: 'Location aur GPS settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_LOCATION_SOURCE_SETTINGS.',
    };
  }
  if (/\b(mobile\s+data|internet\s+settings|data\s+settings|5g\s+settings|sim\s+settings)\b/.test(lower)) {
    return {
      statusLabel: 'Mobile Data Settings',
      spokenReply: 'Mobile data settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_DATA_ROAMING_SETTINGS.',
    };
  }
  if (/\b(battery\s+saver|power\s+saving)\b/.test(lower)) {
    return {
      statusLabel: 'Battery Saver Settings',
      spokenReply: 'Battery saver settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_BATTERY_SAVER_SETTINGS.',
    };
  }
  if (/\b(dark\s+mode|display\s+settings|screen\s+settings)\b/.test(lower)) {
    return {
      statusLabel: 'Display Settings',
      spokenReply: 'Display aur dark mode settings khol raha hoon.',
      stage: 'DeviceHardwareController',
      detail: 'Opened Android ACTION_DISPLAY_SETTINGS.',
    };
  }

  // 7. Voice Memo / Audio Recorder
  if (/\b(voice\s+memo|audio\s+record|record\s+audio|voice\s+record|sound\s+record|awaz\s+record)\b/.test(lower)) {
    return {
      statusLabel: 'Voice Recorder Opened',
      spokenReply: 'Voice recorder khol raha hoon taaki aap audio memo record kar sakein.',
      stage: 'MediaStore.RECORD_SOUND',
      detail: 'Launched MediaStore.Audio.Media.RECORD_SOUND_ACTION.',
    };
  }

  // 8. Selfie & Photo Capture
  if (/\b(selfie|front\s+photo|take\s+(?:a\s+)?photo|click\s+(?:a\s+)?photo|photo\s+(?:lo|khicho|lelo|click|banao)|capture\s+photo)\b/.test(lower)) {
    const isSelfie = lower.includes('selfie') || lower.includes('front');
    return {
      statusLabel: isSelfie ? 'Selfie Camera Ready' : 'Photo Camera Ready',
      spokenReply: isSelfie
        ? 'Front camera selfie mode me khol raha hoon — smile kijiye!'
        : 'Camera photo click karne ke liye khol raha hoon.',
      stage: 'MediaStore.ACTION_IMAGE_CAPTURE',
      detail: isSelfie
        ? 'Launched front-facing still camera capture intent.'
        : 'Launched still photo capture intent.',
    };
  }

  // 9. Nearby Places on Google Maps
  const nearbyMatch =
    /(?:paas\s+me|aas\s+paas|nazdeek|nearby|near\s+me)\s+(.+?)(?:\s+(?:dikhao|batao|dhundo|search|kahan\s+hai|find))?$/.exec(
      lower
    ) ||
    /(?:find|search|dikhao|batao)\s+(.+?)\s+(?:near\s+me|nearby|paas\s+me|aas\s+paas)$/.exec(lower);
  if (nearbyMatch) {
    const place = nearbyMatch[1].trim();
    if (place) {
      return {
        statusLabel: `Nearby: ${place}`,
        spokenReply: `Aapke aas paas ${place} Google Maps par dikha raha hoon.`,
        stage: 'GoogleMapsNearbyIntent',
        detail: `Launched geo:0,0?q=${encodeURIComponent(`${place} near me`)}`,
        navigationDestination: `${place} near me`,
      };
    }
  }

  // 10. Emergency SOS Helper
  if (
    /\b(emergency|sos|help\s+me|bachao|police\s+(?:ko\s+)?call|ambulance\s+(?:ko\s+)?call|fire\s+brigade)\b/.test(
      lower
    )
  ) {
    const number = lower.includes('police')
      ? '100'
      : lower.includes('ambulance')
        ? '108'
        : lower.includes('fire')
          ? '101'
          : '112';
    return {
      statusLabel: `Emergency Dialer (${number})`,
      spokenReply: `Emergency dialer ${number} ke saath khol diya hai. India me 112 unified emergency, 100 Police, aur 108 Ambulance number hai.`,
      stage: 'EmergencySOSHelper',
      detail: `Opened safe ACTION_DIAL for tel:${number}.`,
      quickReplies: ['Call 112', 'Call 100 Police', 'Call 108 Ambulance'],
    };
  }

  // 11. Clipboard Copy
  const copyMatch = /^(?:copy\s+(?:karo|this|text)?|clipboard\s+me\s+(?:copy|save)\s+karo)\s+(.+)$/i.exec(cleaned);
  if (copyMatch && copyMatch[1].trim()) {
    const text = copyMatch[1].trim();
    return {
      statusLabel: 'Copied to Clipboard',
      spokenReply: `Clipboard par copy kar diya hai: "${text}".`,
      stage: 'ClipboardManager',
      detail: `Copied "${text}" to clipboard.`,
      clipboardText: text,
    };
  }

  // 12. Quick Share Sheet
  const shareMatch = /^(?:share\s+(?:karo|this|text)?)\s+(.+)$/i.exec(cleaned);
  if (shareMatch && shareMatch[1].trim()) {
    const text = shareMatch[1].trim();
    return {
      statusLabel: 'Share Sheet Opened',
      spokenReply: `Share sheet khol diya hai: "${text}".`,
      stage: 'AndroidShareIntent',
      detail: `Opened ACTION_SEND share chooser for "${text}".`,
    };
  }

  // 13. Amazon / Flipkart / Play Store / YouTube / Google Voice Search
  const amazonMatch =
    /(?:amazon\s+(?:par|pe|me|on)\s+(.+?)\s*(?:search|dhundo|dikhao|find|buy|kharido)?|(?:search|find|dhundo)\s+(.+?)\s+(?:on|par|pe)\s+amazon)$/i.exec(
      cleaned
    );
  if (amazonMatch) {
    const q = (amazonMatch[1] || amazonMatch[2] || '').trim();
    if (q) {
      return {
        statusLabel: `Amazon: ${q}`,
        spokenReply: `Amazon par "${q}" search kar raha hoon.`,
        stage: 'VoiceShoppingSearch',
        detail: `Opened Amazon search for "${q}".`,
        externalUrl: `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
      };
    }
  }

  const flipkartMatch =
    /(?:flipkart\s+(?:par|pe|me|on)\s+(.+?)\s*(?:search|dhundo|dikhao|find|buy|kharido)?|(?:search|find|dhundo)\s+(.+?)\s+(?:on|par|pe)\s+flipkart)$/i.exec(
      cleaned
    );
  if (flipkartMatch) {
    const q = (flipkartMatch[1] || flipkartMatch[2] || '').trim();
    if (q) {
      return {
        statusLabel: `Flipkart: ${q}`,
        spokenReply: `Flipkart par "${q}" search kar raha hoon.`,
        stage: 'VoiceShoppingSearch',
        detail: `Opened Flipkart search for "${q}".`,
        externalUrl: `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
      };
    }
  }

  const playStoreMatch =
    /(?:play\s*store\s+(?:par|pe|me|on)\s+(.+?)\s*(?:search|dhundo|dikhao|install|download)?|(?:download|install)\s+(.+?)\s+(?:app|from\s+play\s*store))$/i.exec(
      cleaned
    );
  if (playStoreMatch) {
    const q = (playStoreMatch[1] || playStoreMatch[2] || '').trim();
    if (q) {
      return {
        statusLabel: `Play Store: ${q}`,
        spokenReply: `Play Store par "${q}" search kar raha hoon.`,
        stage: 'PlayStoreSearchIntent',
        detail: `Opened Play Store query for "${q}".`,
        externalUrl: `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps`,
      };
    }
  }

  const ytSearchMatch =
    /(?:youtube\s+(?:par|pe|me|on)\s+(.+?)\s+(?:search|dhundo|dikhao)|(?:search|find|dhundo)\s+(.+?)\s+(?:on|par|pe)\s+youtube)$/i.exec(
      cleaned
    );
  if (ytSearchMatch) {
    const q = (ytSearchMatch[1] || ytSearchMatch[2] || '').trim();
    if (q) {
      return {
        statusLabel: `YouTube Search: ${q}`,
        spokenReply: `YouTube par "${q}" search kar raha hoon.`,
        stage: 'YouTubeSearchIntent',
        detail: `Opened YouTube search results for "${q}".`,
        externalUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      };
    }
  }

  const googleSearchMatch =
    /(?:google\s+(?:par|pe|me|karo|search)\s+(.+)|(?:search|dhundo)\s+(.+?)\s+(?:on|par|pe)\s+google)$/i.exec(
      cleaned
    );
  if (googleSearchMatch) {
    const q = (googleSearchMatch[1] || googleSearchMatch[2] || '').trim();
    if (q) {
      return {
        statusLabel: `Google: ${q}`,
        spokenReply: `Google par "${q}" search kar raha hoon.`,
        stage: 'GoogleSearchIntent',
        detail: `Opened Google web search for "${q}".`,
        externalUrl: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
      };
    }
  }

  // 14. Offline Math Calculator & Unit Converter
  const mathRes = tryEvaluateVoiceMath(cleaned);
  if (mathRes) {
    return {
      statusLabel: mathRes.statusLabel,
      spokenReply: mathRes.spokenReply,
      stage: 'OfflineVoiceCalculator',
      detail: `Computed offline math expression: "${cleaned}".`,
    };
  }
  const unitRes = tryConvertVoiceUnits(cleaned);
  if (unitRes) {
    return {
      statusLabel: unitRes.statusLabel,
      spokenReply: unitRes.spokenReply,
      stage: 'OfflineUnitConverter',
      detail: `Converted units offline: "${cleaned}".`,
    };
  }

  // 15. Contact Phone Number Lookup ("Mom ka number batao")
  const numLookup =
    /^(.+?)\s+(?:ka|ki)\s+(?:phone\s+)?number\s+(?:batao|kya\s+hai|dikhao)$|^what\s+is\s+(.+?)(?:'s)?\s+(?:phone\s+)?number$/i.exec(
      cleaned
    );
  if (numLookup) {
    const q = (numLookup[1] || numLookup[2] || '').trim().toLowerCase();
    const matched = ctx.contacts.find(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.relation.toLowerCase().includes(q)
    );
    if (matched) {
      return {
        statusLabel: `Number: ${matched.displayName}`,
        spokenReply: `${matched.displayName} ka phone number ${matched.phoneNumber} hai.`,
        stage: 'ContactsNumberLookup',
        detail: `Matched ${matched.displayName} (${matched.phoneNumber}).`,
        quickReplies: [`Call ${matched.displayName}`],
      };
    }
    return {
      statusLabel: 'Contact Not Found',
      spokenReply: `Contacts me "${q}" ka number nahi mila.`,
      stage: 'ContactsNumberLookup',
      detail: `No contact matched "${q}".`,
    };
  }

  // 16. Redial Last Call & Call Back Last Missed Call
  if (/\b(redial|last\s+call|pichla\s+call|aakhiri\s+call|call\s+again|wapas\s+call\s+karo)\b/.test(lower)) {
    const target = ctx.lastCalledName || ctx.contacts[0]?.displayName || 'Mom';
    return {
      statusLabel: `Redialing ${target}`,
      spokenReply: `${target} ko redial kar raha hoon.`,
      stage: 'CallLogRedial',
      detail: `Redialing last contacted person: ${target}.`,
      callContactName: target,
    };
  }
  if (/\b(missed\s+call|chhoota\s+hua\s+call)\b/.test(lower) && /\b(call|back|wapas|lagao|karo)\b/.test(lower)) {
    const target = ctx.contacts[1]?.displayName || 'Rahul Sharma';
    return {
      statusLabel: `Calling Back ${target}`,
      spokenReply: `Last missed call ${target} ka tha — wapas call laga raha hoon.`,
      stage: 'CallLogMissedCallback',
      detail: `Calling back last missed call: ${target}.`,
      callContactName: target,
    };
  }

  // 17. Quick Email Compose
  if (/^(?:send\s+(?:an\s+)?email|email\s+(?:bhejo|karo|send)|mail\s+(?:bhejo|karo|send))\b/i.test(cleaned)) {
    const subjectMatch = /\bsubject\s+(.+?)(?:\s+body\s+|$)/i.exec(cleaned);
    const bodyMatch = /\b(?:body|message)\s+(.+)$/i.exec(cleaned);
    const subj = subjectMatch?.[1]?.trim() || 'Quick Update';
    const body = bodyMatch?.[1]?.trim() || '';
    return {
      statusLabel: 'Email Draft Ready',
      spokenReply: `Email composer "${subj}" subject ke saath khol raha hoon.`,
      stage: 'EmailComposeIntent',
      detail: `Prepared mailto draft — Subject: "${subj}"${body ? ` | Body: "${body}"` : ''}.`,
    };
  }

  // 18. Show Alarms / Show Timers / Stopwatch
  if (/\b(show\s+alarms?|alarms?\s+dikhao|mere\s+alarms?|check\s+alarms?)\b/.test(lower)) {
    return {
      statusLabel: 'Alarms List Opened',
      spokenReply: 'Aapke saare alarms dikha raha hoon.',
      stage: 'AlarmClock.ACTION_SHOW_ALARMS',
      detail: 'Opened Clock app alarms view.',
    };
  }
  if (/\b(show\s+timers?|timers?\s+dikhao|stopwatch|open\s+clock|clock\s+kholo)\b/.test(lower)) {
    return {
      statusLabel: 'Clock & Timers Opened',
      spokenReply: 'Timers aur stopwatch khol raha hoon.',
      stage: 'AlarmClock.ACTION_SHOW_TIMERS',
      detail: 'Opened Clock app timers/stopwatch view.',
    };
  }

  // 19. Clear / Delete Last / Search Notes & Shopping List
  if (/\b(clear|delete\s+all|saaf\s+karo|khali\s+karo)\b/.test(lower) && /\b(shopping\s+list|notes?|list)\b/.test(lower)) {
    const category: 'note' | 'shopping' | 'all' = lower.includes('shopping')
      ? 'shopping'
      : lower.includes('note')
        ? 'note'
        : 'all';
    const label = category === 'shopping' ? 'shopping list' : category === 'note' ? 'notes' : 'notes aur shopping list';
    return {
      statusLabel: 'List Cleared',
      spokenReply: `Aapki ${label} clear kar di hai.`,
      stage: 'PersonalProductivityStore',
      detail: `Cleared items in category: ${category}.`,
      clearNotesCategory: category,
    };
  }
  if (/\b(delete\s+last|remove\s+last|hatao\s+last|aakhiri\s+(?:note|item)\s+(?:delete|hatao))\b/.test(lower)) {
    const category: 'note' | 'shopping' | 'all' = lower.includes('shopping') ? 'shopping' : 'all';
    return {
      statusLabel: 'Latest Item Removed',
      spokenReply: 'Last saved item delete kar diya hai.',
      stage: 'PersonalProductivityStore',
      detail: `Deleted most recent entry (${category}).`,
      deleteLatestNoteCategory: category,
    };
  }
  const searchNoteMatch = /(?:search\s+notes?\s+(?:for\s+)?|notes?\s+me\s+(.+?)\s+dhundo)(.*)/i.exec(cleaned);
  if (searchNoteMatch) {
    const q = (searchNoteMatch[1] || searchNoteMatch[2] || '').trim().toLowerCase();
    if (q) {
      const hits = ctx.notes.filter((n) => n.content.toLowerCase().includes(q));
      return {
        statusLabel: `Notes Search (${hits.length})`,
        spokenReply:
          hits.length === 0
            ? `Notes me "${q}" se juda koi item nahi mila.`
            : `${hits.length} note mila: ${hits.slice(0, 3).map((n) => n.content).join(', ')}.`,
        stage: 'PersonalProductivityStore',
        detail: `Searched notes for "${q}" -> ${hits.length} match(es).`,
      };
    }
  }

  // 20. Coin Toss, Dice Roll, Random Number, Jokes, Motivation & Natural Small-Talk
  if (/\b(toss|flip\s+a?\s*coin|coin\s+toss|sikka\s+uchhalo|heads\s+or\s+tails)\b/.test(lower)) {
    const side = Math.random() < 0.5 ? 'Heads' : 'Tails';
    return {
      statusLabel: `Coin: ${side}`,
      spokenReply: `Sikka uchhala aur aaya hai: ${side}!`,
      stage: 'FunVoiceTools',
      detail: `Random coin toss -> ${side}.`,
    };
  }
  if (/\b(roll\s+a?\s*dice|dice\s+roll|ludo\s+dice|pasa\s+fenko)\b/.test(lower)) {
    const roll = Math.floor(Math.random() * 6) + 1;
    return {
      statusLabel: `Dice: ${roll}`,
      spokenReply: `Dice roll karne par ${roll} aaya hai!`,
      stage: 'FunVoiceTools',
      detail: `Random 1-6 dice roll -> ${roll}.`,
    };
  }
  const randRange = /random\s+number(?:\s+(?:between|from))?\s+(\d+)\s+(?:to|and|se)\s+(\d+)/.exec(lower);
  if (randRange) {
    const lo = Math.min(Number(randRange[1]), Number(randRange[2]));
    const hi = Math.max(Number(randRange[1]), Number(randRange[2]));
    const picked = Math.floor(Math.random() * (hi - lo + 1)) + lo;
    return {
      statusLabel: `Random: ${picked}`,
      spokenReply: `${lo} aur ${hi} ke beech random number hai ${picked}.`,
      stage: 'FunVoiceTools',
      detail: `Picked random number in [${lo}, ${hi}] -> ${picked}.`,
    };
  }
  if (/\b(joke|chutkula|hasao|funny)\b/.test(lower)) {
    const jokes = [
      'Teacher: Batao sabse zyada bijli kahan girti hai? Pappu: Sir jahan bijli ka bill sabse zyada aata hai!',
      'Doctor: Aapko aaram ki zaroorat hai, ye neend ki goli le lo. Patient: Kab khaani hai? Doctor: Neend aane ke baad mat khaana, usse pehle!',
      'Wi-Fi band ho jaye to ghar ke sab log aise bahar nikalte hain jaise shaadi me khana khul gaya ho!',
      'Programmer ki biwi: Market se bread le aana, aur agar ande mile to 6 le aana. Programmer 6 bread le aaya!',
    ];
    return {
      statusLabel: 'Joke Time',
      spokenReply: jokes[Math.floor(Math.random() * jokes.length)],
      stage: 'FunVoiceTools',
      detail: 'Told a Hinglish joke offline.',
    };
  }
  if (/\b(motivat|quote|suvichar|inspire)\b/.test(lower)) {
    const quotes = [
      'Chhote kadam roz uthao, bade sapne apne aap poore ho jaayenge.',
      'Mushkil raaste aksar khoobsurat manzil tak le jaate hain. Aaj ka focus 100 percent rakho!',
      'Kal ki chinta chhodo, aaj ka ek kaam poore dil se complete karo — jeet pakki hai!',
    ];
    return {
      statusLabel: 'Daily Motivation',
      spokenReply: quotes[Math.floor(Math.random() * quotes.length)],
      stage: 'FunVoiceTools',
      detail: 'Shared an offline motivational quote.',
    };
  }
  if (/\b(thank\s*you|thanks|shukriya|dhanyawad|bahut\s+badiya|awesome|great\s+job)\b/.test(lower)) {
    return {
      statusLabel: 'Welcome',
      spokenReply: 'Hamesha hazir hoon Boss! Koi aur kaam ho to bas bol dijiye.',
      stage: 'NaturalVoiceTools',
      detail: 'Responded to polite Hinglish thanks.',
    };
  }
  if (/\b(kaise\s+ho|how\s+are\s+you|kya\s+haal|sab\s+theek)\b/.test(lower)) {
    return {
      statusLabel: 'Feeling Great',
      spokenReply: 'Main bilkul fit aur 100 percent active hoon! Aap batayein, aaj kya kaam karna hai?',
      stage: 'NaturalVoiceTools',
      detail: 'Responded to conversational greeting.',
    };
  }
  if (/\b(who\s+are\s+you|tum\s+kaun\s+ho|apna\s+naam|what\s+is\s+your\s+name)\b/.test(lower)) {
    return {
      statusLabel: ctx.assistantName,
      spokenReply: `Main ${ctx.assistantName} hoon — aapka personal hands-free Hinglish mobile assistant.`,
      stage: 'NaturalVoiceTools',
      detail: 'Introduced assistant persona.',
    };
  }
  if (/\b(bye|goodbye|tata|milte\s+hain|see\s+you)\b/.test(lower)) {
    return {
      statusLabel: 'Standby',
      spokenReply: `Bye Boss! Jab zaroorat ho bas 'Hey ${ctx.assistantName}' bol dena.`,
      stage: 'NaturalVoiceTools',
      detail: 'Returned assistant to standby.',
    };
  }

  return null;
}

export const COMMAND_GUIDE_CATEGORIES: CommandGuideCategory[] = [
  {
    title: 'Calls & Contacts',
    examples: [
      'Call Mom',
      'Redial last call',
      'Missed call par wapas call karo',
      'Mom ka number batao',
    ],
  },
  {
    title: 'Camera, Selfie & Video',
    examples: [
      'Video record karo',
      'Selfie lo',
      'Photo khicho',
      'Audio record karo',
    ],
  },
  {
    title: 'Music & Media',
    examples: [
      'Play the music',
      'Volume mute karo',
      'Volume unmute karo',
      'Volume 80 percent karo',
    ],
  },
  {
    title: 'Phone Controls & Settings',
    examples: [
      'Torch on karo aur brightness full karo',
      'Phone health batao',
      'Auto rotate on karo',
      'Hotspot settings kholo',
      'Location settings kholo',
    ],
  },
  {
    title: 'Search, Shopping & Nearby Maps',
    examples: [
      'Amazon par power bank dhundo',
      'Flipkart par shoes search karo',
      'Play Store par Telegram search karo',
      'YouTube par cooking recipe search karo',
      'Paas me petrol pump dikhao',
    ],
  },
  {
    title: 'Math, Units, Notes & Alarms',
    examples: [
      '250 plus 480 kitna hota hai',
      '1500 ka 18 percent kitna hota hai',
      '10 km in miles',
      'Shopping list clear karo',
      'Alarms dikhao',
    ],
  },
  {
    title: 'Email, Clipboard, SOS & Fun',
    examples: [
      'Email bhejo Rahul ko subject Update body Ready',
      'Copy karo mera address',
      'Emergency help',
      'Coin toss karo',
      'Dice roll karo',
      'Ek joke sunao',
      'Dobara bolo',
    ],
  },
];
