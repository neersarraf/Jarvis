export type MemoryCategory =
  | 'personal'
  | 'family'
  | 'vehicle'
  | 'work'
  | 'preference'
  | 'other';

export interface MemoryFact {
  id: string;
  key: string;
  fact: string;
  category: MemoryCategory;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'food'
  | 'transport'
  | 'bills'
  | 'shopping'
  | 'health'
  | 'other';

export interface ExpenseEntry {
  id: string;
  amount: number;
  category: ExpenseCategory;
  note: string;
  dateIso: string; // YYYY-MM-DD
  createdAt: string;
}

export interface HabitEntry {
  id: string;
  name: string;
  streak: number;
  lastCheckedDate: string; // YYYY-MM-DD or ''
  createdAt: string;
  updatedAt: string;
}

export type ScheduledReminderStatus = 'pending' | 'triggered' | 'completed';

export interface ScheduledReminder {
  id: string;
  title: string;
  dueAtMs: number;
  status: ScheduledReminderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PendingMessageDraft {
  channel: 'email' | 'whatsapp' | 'sms';
  target: string;
  subject?: string;
  message: string;
}

export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function inferExpenseCategory(text: string): ExpenseCategory {
  const lower = text.toLowerCase();
  if (/\b(petrol|diesel|auto|cab|uber|ola|metro|bus|train|ticket|fuel|parking|transport)\b/.test(lower)) {
    return 'transport';
  }
  if (/\b(food|khana|chai|coffee|lunch|dinner|breakfast|zomato|swiggy|restaurant|grocery|sabzi|milk|snacks)\b/.test(lower)) {
    return 'food';
  }
  if (/\b(bill|electricity|bijli|recharge|wifi|rent|kiraya|gas|emi|water|internet)\b/.test(lower)) {
    return 'bills';
  }
  if (/\b(medicine|dawai|doctor|hospital|pharmacy|gym|health|clinic)\b/.test(lower)) {
    return 'health';
  }
  if (/\b(shopping|amazon|flipkart|clothes|kapde|shoes|mobile|gift|order)\b/.test(lower)) {
    return 'shopping';
  }
  return 'other';
}

export function inferMemoryCategory(text: string): MemoryCategory {
  const lower = text.toLowerCase();
  if (/\b(bike|car|gaadi|gadi|scooter|license|rc|vehicle|number\s*plate)\b/.test(lower)) {
    return 'vehicle';
  }
  if (/\b(mom|mummy|papa|dad|wife|husband|brother|bhai|sister|behen|family|birthday|anniversary)\b/.test(lower)) {
    return 'family';
  }
  if (/\b(office|boss|company|work|salary|client|project|manager|desk)\b/.test(lower)) {
    return 'work';
  }
  if (/\b(pasand|like|love|favorite|favourite|allergy|prefer|chai|coffee)\b/.test(lower)) {
    return 'preference';
  }
  if (/\b(address|ghar|home|pan|aadhaar|blood\s*group|name|phone|pin|code)\b/.test(lower)) {
    return 'personal';
  }
  return 'other';
}

export function computeReminderDueAtMs(params: {
  delayMinutes?: number;
  hour24?: number;
  minute?: number;
  nowMs?: number;
}): number {
  const nowMs = params.nowMs ?? Date.now();
  if (typeof params.delayMinutes === 'number' && params.delayMinutes > 0) {
    return nowMs + Math.round(params.delayMinutes * 60_000);
  }
  const d = new Date(nowMs);
  if (typeof params.hour24 === 'number') {
    d.setHours(Math.max(0, Math.min(23, params.hour24)), Math.max(0, Math.min(59, params.minute ?? 0)), 0, 0);
    if (d.getTime() <= nowMs) {
      d.setDate(d.getDate() + 1);
    }
    return d.getTime();
  }
  return nowMs + 10 * 60_000;
}

export function formatExpenseSummary(
  expenses: ExpenseEntry[],
  mode: 'today' | 'month' | 'all' = 'month',
  now = new Date()
): { total: number; count: number; spokenReply: string } {
  const today = todayIsoDate(now);
  const monthPrefix = today.slice(0, 7);

  const filtered = expenses.filter((e) => {
    if (mode === 'today') return e.dateIso === today;
    if (mode === 'month') return e.dateIso.startsWith(monthPrefix);
    return true;
  });

  const total = Math.round(filtered.reduce((acc, e) => acc + e.amount, 0) * 100) / 100;
  const label = mode === 'today' ? 'Aaj' : mode === 'month' ? 'Is mahine' : 'Ab tak';

  if (filtered.length === 0) {
    return {
      total: 0,
      count: 0,
      spokenReply: `${label} koi kharcha record nahi hua hai.`,
    };
  }

  const byCat = new Map<string, number>();
  for (const e of filtered) {
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
  }
  const topCat = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])[0];
  const topPart = topCat ? ` Sabse zyada ${topCat[0]} par ${Math.round(topCat[1])} rupaye kharch hue.` : '';

  return {
    total,
    count: filtered.length,
    spokenReply: `${label} aapne kul ${total} rupaye (${filtered.length} entries) kharch kiye hain.${topPart}`,
  };
}

export function matchOfflineVaultCommand(
  utterance: string,
  state: {
    memories: MemoryFact[];
    expenses: ExpenseEntry[];
    habits: HabitEntry[];
  }
):
  | { kind: 'remember'; key: string; fact: string; category: MemoryCategory }
  | { kind: 'recall'; query: string; matches: MemoryFact[] }
  | { kind: 'log_expense'; amount: number; category: ExpenseCategory; note: string }
  | { kind: 'expense_summary'; mode: 'today' | 'month' | 'all' }
  | { kind: 'habit_done'; name: string }
  | { kind: 'habit_add'; name: string }
  | { kind: 'habit_status' }
  | { kind: 'schedule_reminder'; title: string; dueAtMs: number }
  | null {
  const cleaned = utterance.trim();
  const lower = cleaned.toLowerCase();

  // 1. Long-term memory save ("Yaad rakhna meri bike ka number DL-01..." / "Remember that my blood group is O+")
  const rememberMatch =
    cleaned.match(/^(?:yaad\s+rakhna|hamesha\s+yaad\s+rakhna|remember(?:\s+that)?|memory\s+me\s+save\s+karo)\s*[:,-]?\s*(.+)$/i);
  if (rememberMatch?.[1]?.trim()) {
    const fact = rememberMatch[1].trim();
    const key = fact.split(/\s+/).slice(0, 4).join(' ');
    return {
      kind: 'remember',
      key,
      fact,
      category: inferMemoryCategory(fact),
    };
  }

  // 2. Recall memory ("Meri memory dikhao" / "Yaad hai meri bike ka number?")
  if (/\b(memory|yaad\s+hai|kya\s+yaad\s+rakha|saved\s+memories)\b/i.test(lower)) {
    const query = lower
      .replace(/\b(meri|mera|mere|memory|memories|dikhao|batao|yaad|hai|kya|rakha|saved|show|read|list)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const matches = query
      ? state.memories.filter(
          (m) =>
            m.fact.toLowerCase().includes(query) || m.key.toLowerCase().includes(query)
        )
      : state.memories;
    return { kind: 'recall', query, matches };
  }

  // 3. Log expense ("Aaj 300 rupaye petrol par kharch kiye" / "Spent 250 on lunch")
  const expHi = cleaned.match(
    /(?:aaj\s+)?(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)\s*(?:rupaye|rupees|rs|inr)?\s+(.+?)\s+(?:par|pe|mein|me|ke\s+liye)?\s*(?:kharch|kharcha|spend|spent|diye|laga)/i
  );
  const expEn = cleaned.match(
    /(?:spent|expense|paid|kharch\s+kiya|kharch\s+kiye)\s+(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)\s*(?:rupees|rupaye|rs)?\s*(?:on|for|par|pe)?\s*(.*)$/i
  );
  if (expHi || expEn) {
    const amount = Number((expHi?.[1] ?? expEn?.[1] ?? '0'));
    const rawNote = (expHi?.[2] ?? expEn?.[2] ?? '').trim() || 'General Expense';
    if (Number.isFinite(amount) && amount > 0) {
      return {
        kind: 'log_expense',
        amount,
        category: inferExpenseCategory(rawNote),
        note: rawNote.slice(0, 120),
      };
    }
  }

  // 4. Expense summary ("Is mahine kitna kharcha hua" / "Aaj ka kharcha batao")
  if (/\b(kharcha|kharch|expense|expenses|spending|hisaab)\b/i.test(lower) &&
      /\b(kitna|total|summary|batao|dikhao|how\s+much|status|report)\b/i.test(lower)) {
    const mode = /\b(aaj|today)\b/i.test(lower)
      ? 'today'
      : /\b(sab|all|total\s+ever)\b/i.test(lower)
        ? 'all'
        : 'month';
    return { kind: 'expense_summary', mode };
  }

  // 5. Habit tracking ("Gym habit done mark kar do" / "Habit status batao" / "Add habit reading")
  if (/\b(habit|habits|aadat)\b/i.test(lower)) {
    if (/\b(status|batao|dikhao|show|list|streak)\b/i.test(lower)) {
      return { kind: 'habit_status' };
    }
    if (/\b(done|complete|completed|ho\s+gaya|kar\s+liya|mark)\b/i.test(lower)) {
      const name = cleaned
        .replace(/\b(mera|meri|habit|aadat|done|complete|completed|mark|kar\s*do|ho\s+gaya|kar\s+liya|aaj)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { kind: 'habit_done', name: name || state.habits[0]?.name || 'Daily Habit' };
    }
    const name = cleaned
      .replace(/\b(add|new|naya|habit|aadat|track|shuru|karo|create)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (name) return { kind: 'habit_add', name };
  }

  // 6. Exact-time speaking reminder ("10 minute baad yaad dilana dawai leni hai" / "6 baje yaad dilana call karna hai")
  const relRem = cleaned.match(
    /(\d+)\s*(?:minute|minutes|min|ghante|ghanta|hour|hours)\s*(?:baad|later|mein|me)?\s*(?:yaad\s+dilana|remind\s+me)(?:\s+(?:ki|to|about))?\s*(.+)$/i
  );
  if (relRem) {
    const val = Number(relRem[1]);
    const isHour = /ghant|hour/i.test(relRem[0]);
    const mins = isHour ? val * 60 : val;
    const title = relRem[2].trim();
    if (mins > 0 && title) {
      return {
        kind: 'schedule_reminder',
        title,
        dueAtMs: computeReminderDueAtMs({ delayMinutes: mins }),
      };
    }
  }
  const clockRem = cleaned.match(
    /(?:subah|shaam|raat|at)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\s*(?:ko|par|pe)?\s*(?:yaad\s+dilana|remind\s+me)(?:\s+(?:ki|to|about))?\s*(.+)$/i
  );
  if (clockRem) {
    let hr = Number(clockRem[1]);
    const min = Number(clockRem[2] || '0');
    const mer = (clockRem[3] || '').toLowerCase();
    const isEvening = /shaam|raat|pm/i.test(clockRem[0]);
    if (isEvening && hr >= 1 && hr <= 11) hr += 12;
    if (mer === 'am' && hr === 12) hr = 0;
    const title = clockRem[4].trim();
    if (title) {
      return {
        kind: 'schedule_reminder',
        title,
        dueAtMs: computeReminderDueAtMs({ hour24: hr, minute: min }),
      };
    }
  }

  return null;
}
