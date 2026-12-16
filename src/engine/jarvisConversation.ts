import type { InboxItem, MediaTrack } from './types';

export interface SimSlotConfig {
  sim1Name: string;
  sim2Name: string;
}

export const DEFAULT_SIM_CONFIG: SimSlotConfig = {
  sim1Name: 'Personal',
  sim2Name: 'Office',
};

export type MusicMood = 'romantic' | 'party' | 'lofi' | 'sad' | 'workout' | 'devotional';
export type MusicSourceMode = 'youtube_online' | 'offline';

export interface HindiMoodCatalogItem {
  mood: MusicMood;
  label: string;
  hindiTitle: string;
  hindiArtist: string;
  youtubeQuery: string;
  offlineTitle: string;
  offlineArtist: string;
}

export const HINDI_MOOD_CATALOG: Record<MusicMood, HindiMoodCatalogItem> = {
  romantic: {
    mood: 'romantic',
    label: 'Romantic Hindi',
    hindiTitle: 'Kesariya & Tum Hi Ho (Hindi Romantic Mix)',
    hindiArtist: 'Arijit Singh · YouTube',
    youtubeQuery: 'best hindi romantic songs arijit singh',
    offlineTitle: 'Tum Hi Ho (Offline MP3)',
    offlineArtist: 'Local Hindi Romantic Playlist',
  },
  party: {
    mood: 'party',
    label: 'Party / Dance Hindi',
    hindiTitle: 'Kala Chashma & Kar Gayi Chull (Bollywood Party)',
    hindiArtist: 'Badshah & Neha Kakkar · YouTube',
    youtubeQuery: 'latest bollywood hindi party dance hits',
    offlineTitle: 'Bollywood Party Hits (Offline)',
    offlineArtist: 'Local Dance Collection',
  },
  lofi: {
    mood: 'lofi',
    label: 'Lo-Fi / Chill Hindi',
    hindiTitle: 'Hindi Bollywood Slowed + Reverb Lo-Fi',
    hindiArtist: 'Midnight Chill India · YouTube',
    youtubeQuery: 'hindi bollywood lofi chill songs',
    offlineTitle: 'Monsoon Hindi Lo-Fi (Offline)',
    offlineArtist: 'Local Chill Library',
  },
  sad: {
    mood: 'sad',
    label: 'Sad / Emotional Hindi',
    hindiTitle: 'Channa Mereya & Agar Tum Saath Ho',
    hindiArtist: 'Arijit Singh & Alka Yagnik · YouTube',
    youtubeQuery: 'best hindi sad emotional songs',
    offlineTitle: 'Emotional Hindi Acoustic (Offline)',
    offlineArtist: 'Local Saved Songs',
  },
  workout: {
    mood: 'workout',
    label: 'Workout / Energy Hindi',
    hindiTitle: 'Zinda & Sultan Motivational Gym Mix',
    hindiArtist: 'Siddharth Mahadevan · YouTube',
    youtubeQuery: 'hindi motivational workout gym songs',
    offlineTitle: 'High Energy Hindi Workout (Offline)',
    offlineArtist: 'Local Gym Mix',
  },
  devotional: {
    mood: 'devotional',
    label: 'Devotional / Bhajan',
    hindiTitle: 'Morning Hanuman Chalisa & Krishna Bhajan',
    hindiArtist: 'Peaceful Bhakti · YouTube',
    youtubeQuery: 'peaceful hindi morning bhajan songs',
    offlineTitle: 'Morning Bhajan Collection (Offline)',
    offlineArtist: 'Local Devotional Library',
  },
};

export type PendingJarvisPrompt =
  | {
      kind: 'awaiting_sim';
      contactQuery: string;
      contactDisplayName: string;
      quickReplies: string[];
    }
  | {
      kind: 'awaiting_music_mood';
      preferredSource: MusicSourceMode | 'auto';
      quickReplies: string[];
    }
  | {
      kind: 'awaiting_driving_read';
      inboxItem: InboxItem;
      quickReplies: string[];
    }
  | {
      kind: 'awaiting_driving_reply';
      inboxItem: InboxItem;
      quickReplies: string[];
    }
  | null;

export function buildYoutubeSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`;
}

export function detectWakeWord(
  rawUtterance: string,
  assistantName = 'Jarvis'
): { isWakeOnly: boolean; hasWakeWord: boolean; remainder: string } {
  const cleaned = rawUtterance.trim();
  const safeName = assistantName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wakeRegex = new RegExp(
    `^(?:hey\\s+|ok\\s+|okay\\s+|hello\\s+|hi\\s+|suno\\s+)?(?:${safeName}|jarvis|friday)[,!?.\\s]*`,
    'i'
  );
  const match = cleaned.match(wakeRegex);
  if (!match) {
    return { isWakeOnly: false, hasWakeWord: false, remainder: cleaned };
  }
  const remainder = cleaned.slice(match[0].length).trim();
  return {
    isWakeOnly: remainder.length === 0,
    hasWakeWord: true,
    remainder,
  };
}

export function isVideoStopCommand(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  return (
    /\b(video|vidio|recording|rec)\b/.test(lower) &&
    /\b(stop|band|roko|save|end|finish|khatam|off)\b/.test(lower)
  );
}

export function wantsFrontCamera(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  return /\b(front|selfie|aage|samne|saamne)\b/.test(lower);
}

export function isVideoRecordCommand(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  if (isVideoStopCommand(lower)) return false;
  return (
    /\b(video|vidio)\b/.test(lower) &&
    /\b(record|recording|rec|banao|bana|shoot|capture|start|chalu|kholo|open|karo)\b/.test(lower)
  );
}

export function isCameraLaunchCommand(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  if (isVideoRecordCommand(lower) || isVideoStopCommand(lower)) return false;
  return (
    /\bcamera\b/.test(lower) &&
    /\b(open|kholo|khol|launch|start|chalu|on|karo|selfie|photo)\b/.test(lower)
  );
}

/**
 * Privacy-first Step 1: User asks "Koi pending notification hai?" -> Yes/No + count only.
 * Explicit read commands ("notifications padh ke batao", "read notifications") return false
 * so they flow to ReadInbox.
 */
export function isPendingNotificationCheck(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  const hasNotifWord = /\b(notification|notifications|notif|alert|alerts)\b/.test(lower);
  if (!hasNotifWord) return false;
  if (isNotificationSourceQuery(lower)) return false;
  if (/\b(read|padh|padho|sunao|batao)\b/.test(lower)) return false;
  return /\b(pending|koi|any|hai|hain|check|new|naya|aaya|aaye)\b/.test(lower);
}

/**
 * Privacy-first Step 2: User asks "Kiska notification hai?" -> Source app names only.
 */
export function isNotificationSourceQuery(rawUtterance: string): boolean {
  const lower = rawUtterance.trim().toLowerCase();
  const hasNotifWord = /\b(notification|notifications|notif)\b/.test(lower);
  if (!hasNotifWord) return false;
  return /\b(kiska|kisne|kis app|kis source|which app|from where|source|kahan se|kaha se|who)\b/.test(
    lower
  );
}

export function buildPendingNotificationCountReply(inbox: ReadonlyArray<InboxItem>): {
  unreadCount: number;
  spokenReply: string;
} {
  const unreadCount = inbox.filter((item) => item.unread).length;
  if (unreadCount === 0) {
    return {
      unreadCount: 0,
      spokenReply: 'Nahi, abhi koi pending notification nahi hai.',
    };
  }
  return {
    unreadCount,
    spokenReply:
      unreadCount === 1
        ? 'Haan, 1 pending notification hai. Janna hai kis app se hai to boliye "Kiska notification hai?".'
        : `Haan, ${unreadCount} pending notifications hain. Source janne ke liye boliye "Kiska notification hai?".`,
  };
}

export function buildNotificationSourceReply(inbox: ReadonlyArray<InboxItem>): {
  sources: string[];
  spokenReply: string;
} {
  const unread = inbox.filter((item) => item.unread);
  if (unread.length === 0) {
    return {
      sources: [],
      spokenReply: 'Abhi koi pending notification nahi hai.',
    };
  }

  const labelMap: Record<InboxItem['channel'], string> = {
    gmail: 'Gmail',
    whatsapp: 'WhatsApp',
    sms: 'SMS',
    missed_call: 'Phone (Missed Call)',
  };

  const uniqueSources: string[] = [];
  for (const item of unread) {
    const label = labelMap[item.channel];
    if (!uniqueSources.includes(label)) {
      uniqueSources.push(label);
    }
  }

  const formatted =
    uniqueSources.length === 1
      ? uniqueSources[0]
      : `${uniqueSources.slice(0, -1).join(', ')} aur ${uniqueSources[uniqueSources.length - 1]}`;

  return {
    sources: uniqueSources,
    spokenReply: `${formatted} se notification aaya hai.`,
  };
}

export function resolveSimSelection(
  rawUtterance: string,
  simConfig: SimSlotConfig = DEFAULT_SIM_CONFIG
): { slotIndex: 0 | 1; simLabel: string } | null {
  const lower = rawUtterance.trim().toLowerCase();
  const s1 = simConfig.sim1Name.trim().toLowerCase();
  const s2 = simConfig.sim2Name.trim().toLowerCase();

  if (
    (s1 && lower.includes(s1)) ||
    /\b(sim\s*1|sim\s*one|first\s*sim|pehla|pehle|personal|home|private)\b/.test(lower)
  ) {
    return { slotIndex: 0, simLabel: simConfig.sim1Name || 'Personal' };
  }

  if (
    (s2 && lower.includes(s2)) ||
    /\b(sim\s*2|sim\s*two|second\s*sim|dusra|doosra|office|work|business)\b/.test(lower)
  ) {
    return { slotIndex: 1, simLabel: simConfig.sim2Name || 'Office' };
  }

  return null;
}

export function detectMusicSourcePreference(rawUtterance: string): MusicSourceMode | 'auto' {
  const lower = rawUtterance.trim().toLowerCase();
  if (/\b(offline|local|downloaded|phone storage|mp3|bina net)\b/.test(lower)) {
    return 'offline';
  }
  if (/\b(youtube|yt|online|internet|spotify|stream)\b/.test(lower)) {
    return 'youtube_online';
  }
  return 'auto';
}

export function detectMusicMood(rawUtterance: string): MusicMood | null {
  const lower = rawUtterance.trim().toLowerCase();
  if (/\b(romantic|love|pyar|pyaar|ishq|mohabbat|arijit)\b/.test(lower)) return 'romantic';
  if (/\b(party|dance|dj|club|nach|bhangra|item|fast)\b/.test(lower)) return 'party';
  if (/\b(lofi|lo-fi|chill|relax|study|focus|calm|peaceful|soft)\b/.test(lower)) return 'lofi';
  if (/\b(sad|emotional|dard|alone|heartbreak|dukhi|cry)\b/.test(lower)) return 'sad';
  if (/\b(workout|gym|energy|energetic|motivational|running|josh)\b/.test(lower)) return 'workout';
  if (/\b(devotional|bhajan|bhakti|aarti|hanuman|krishna|shiv|mandir|spiritual)\b/.test(lower)) {
    return 'devotional';
  }
  return null;
}

/**
 * Matches generic "play the music" / "gaana bajao" requests that should prompt the user for mood.
 */
export function isMoodMusicPromptRequest(rawUtterance: string): {
  matched: boolean;
  preferredSource: MusicSourceMode | 'auto';
} {
  const lower = rawUtterance.trim().toLowerCase();
  if (/\b(pause|stop|band|roko|next|agla|previous|pichla)\b/.test(lower)) {
    return { matched: false, preferredSource: 'auto' };
  }

  // If user already named a specific song or mood, let direct playback handle it
  if (detectMusicMood(lower) || parseDirectOnlineSongRequest(rawUtterance)) {
    return { matched: false, preferredSource: detectMusicSourcePreference(lower) };
  }

  const isPlayMusic =
    /\b(play\s+(?:the\s+)?(?:some\s+)?(?:music|song|songs|gaana|gaane)|music\s+(?:play|bajao|chalao|laga\s*do)|gaana\s+(?:bajao|play|chalao|laga\s*do)|song\s+(?:play|bajao))\b/.test(
      lower
    );

  return {
    matched: isPlayMusic,
    preferredSource: detectMusicSourcePreference(lower),
  };
}

/**
 * Matches explicit song/artist requests for YouTube online or offline playback,
 * e.g. "YouTube par Kesariya bajao" or "Play Arijit Singh song on YouTube".
 */
export function parseDirectOnlineSongRequest(rawUtterance: string): {
  query: string;
  source: MusicSourceMode;
  mood: MusicMood | null;
} | null {
  const cleaned = rawUtterance
    .trim()
    .replace(/^(?:hey\s+|ok\s+)?(?:jarvis|friday)[,\s]+/i, '')
    .trim();
  const lower = cleaned.toLowerCase();

  const ytHi = cleaned.match(
    /^(?:youtube|yt|online)\s+(?:par|pe|mein|me|se)?\s*(.+?)\s+(?:song|songs|gaana|gaane)?\s*(?:bajao|baja\s*do|play\s*karo|chalao|chala\s*do)$/i
  );
  if (ytHi?.[1]) {
    const q = ytHi[1].trim();
    return { query: q, source: 'youtube_online', mood: detectMusicMood(q) };
  }

  const ytEn = cleaned.match(
    /^play\s+(.+?)\s+(?:on\s+)?(?:youtube|yt|online)$/i
  );
  if (ytEn?.[1]) {
    const q = ytEn[1].replace(/\b(song|songs|music)\b/gi, '').trim() || ytEn[1].trim();
    return { query: q, source: 'youtube_online', mood: detectMusicMood(q) };
  }

  const directSongHi = cleaned.match(
    /^(.+?)\s+(?:song|songs|gaana|gana|gaane)\s+(?:play\s*karo|play|bajao|baja\s*do|chalao|chala\s*do)$/i
  );
  if (directSongHi?.[1]) {
    const q = directSongHi[1].trim();
    if (q.length >= 2 && !/^(the|some|a|koi|mera|hindi)$/i.test(q)) {
      const pref = detectMusicSourcePreference(lower);
      return {
        query: q,
        source: pref === 'offline' ? 'offline' : 'youtube_online',
        mood: detectMusicMood(q),
      };
    }
  }

  const mood = detectMusicMood(lower);
  const mentionsMusic = /\b(play|bajao|baja\s*do|chalao|song|songs|gaana|gana|gaane|music|youtube|online|offline)\b/.test(
    lower
  );
  if (mood && mentionsMusic) {
    const pref = detectMusicSourcePreference(lower);
    const source: MusicSourceMode = pref === 'offline' ? 'offline' : 'youtube_online';
    return {
      query: HINDI_MOOD_CATALOG[mood].youtubeQuery,
      source,
      mood,
    };
  }

  return null;
}

export function buildMoodMusicPlayback(
  mood: MusicMood,
  source: MusicSourceMode
): {
  track: MediaTrack;
  youtubeUrl: string | null;
  spokenReply: string;
} {
  const item = HINDI_MOOD_CATALOG[mood];
  if (source === 'offline') {
    return {
      track: {
        id: `offline-${mood}-${Date.now()}`,
        title: item.offlineTitle,
        artist: item.offlineArtist,
        appLabel: 'Offline Music',
      },
      youtubeUrl: null,
      spokenReply: `${item.label} mood ke liye aapke offline library se "${item.offlineTitle}" play kar raha hoon.`,
    };
  }

  const youtubeUrl = buildYoutubeSearchUrl(item.youtubeQuery);
  return {
    track: {
      id: `yt-${mood}-${Date.now()}`,
      title: item.hindiTitle,
      artist: item.hindiArtist,
      appLabel: 'YouTube Online',
    },
    youtubeUrl,
    spokenReply: `${item.label} mood ke liye YouTube par Hindi gaane "${item.hindiTitle}" play kar raha hoon.`,
  };
}
