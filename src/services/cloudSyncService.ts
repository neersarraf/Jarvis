import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import type {
  ExpenseCategory,
  ExpenseEntry,
  HabitEntry,
  MemoryCategory,
  MemoryFact,
  ScheduledReminder,
  ScheduledReminderStatus,
} from '../engine/personalVault';

const VALID_MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'personal',
  'family',
  'vehicle',
  'work',
  'preference',
  'other',
];

const VALID_EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'food',
  'transport',
  'bills',
  'shopping',
  'health',
  'other',
];

const VALID_REMINDER_STATUSES: readonly ScheduledReminderStatus[] = [
  'pending',
  'triggered',
  'completed',
];

function sanitizeDocId(rawId: string, prefix: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 56);
  if (cleaned.length >= 4) return cleaned;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function timestampToIso(value: unknown, fallbackIso?: string): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.length > 0) return value;
  return fallbackIso ?? new Date().toISOString();
}

function normalizeMemoryCategory(raw: string): MemoryCategory {
  return VALID_MEMORY_CATEGORIES.includes(raw as MemoryCategory)
    ? (raw as MemoryCategory)
    : 'other';
}

function normalizeExpenseCategory(raw: string): ExpenseCategory {
  if (raw === 'travel') return 'transport';
  return VALID_EXPENSE_CATEGORIES.includes(raw as ExpenseCategory)
    ? (raw as ExpenseCategory)
    : 'other';
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutJarvis(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function upsertUserProfile(
  uid: string,
  profile: {
    displayName: string;
    assistantName: string;
    greetingPrefix: string;
    assistantGender: 'male' | 'female';
    speechLocale: string;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const existing = await getDoc(ref);
    const assistantName = profile.assistantName.trim().slice(0, 40) || 'Jarvis';
    const displayName = profile.displayName.trim().slice(0, 120);
    const greetingPrefix = profile.greetingPrefix.trim().slice(0, 48);
    const assistantGender = profile.assistantGender === 'female' ? 'female' : 'male';
    const speechLocale = profile.speechLocale.trim().slice(0, 16) || 'en-IN';

    if (existing.exists()) {
      await updateDoc(ref, {
        displayName,
        assistantName,
        greetingPrefix,
        assistantGender,
        speechLocale,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        displayName,
        assistantName,
        greetingPrefix,
        assistantGender,
        speechLocale,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CloudVaultCallbacks {
  onMemories: (items: MemoryFact[]) => void;
  onExpenses: (items: ExpenseEntry[]) => void;
  onHabits: (items: HabitEntry[]) => void;
  onReminders: (items: ScheduledReminder[]) => void;
  onSyncError?: (message: string) => void;
}

export function subscribeUserVault(
  uid: string,
  callbacks: CloudVaultCallbacks
): () => void {
  const memPath = `users/${uid}/memories`;
  const expPath = `users/${uid}/expenses`;
  const habPath = `users/${uid}/habits`;
  const remPath = `users/${uid}/scheduledReminders`;

  const unsubMemories = onSnapshot(
    query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid), limit(50)),
    (snap) => {
      const list: MemoryFact[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            key: String(data.key ?? '').slice(0, 80),
            fact: String(data.fact ?? '').slice(0, 400),
            category: normalizeMemoryCategory(String(data.category ?? 'other')),
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      callbacks.onMemories(list);
    },
    (error) => {
      callbacks.onSyncError?.(error.message);
      try {
        handleFirestoreError(error, OperationType.LIST, memPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsubExpenses = onSnapshot(
    query(collection(db, 'users', uid, 'expenses'), where('ownerId', '==', uid), limit(50)),
    (snap) => {
      const list: ExpenseEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            amount: Number(data.amount ?? 0),
            category: normalizeExpenseCategory(String(data.category ?? 'other')),
            note: String(data.note ?? 'Expense').slice(0, 160),
            dateIso: String(data.dateIso ?? '').slice(0, 10),
            createdAt: timestampToIso(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onExpenses(list);
    },
    (error) => {
      callbacks.onSyncError?.(error.message);
      try {
        handleFirestoreError(error, OperationType.LIST, expPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsubHabits = onSnapshot(
    query(collection(db, 'users', uid, 'habits'), where('ownerId', '==', uid), limit(50)),
    (snap) => {
      const list: HabitEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? 'Habit').slice(0, 100),
            streak: Math.max(0, Math.round(Number(data.streak ?? 0))),
            lastCheckedDate: String(data.lastCheckedDate ?? '').slice(0, 10),
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      callbacks.onHabits(list);
    },
    (error) => {
      callbacks.onSyncError?.(error.message);
      try {
        handleFirestoreError(error, OperationType.LIST, habPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsubReminders = onSnapshot(
    query(
      collection(db, 'users', uid, 'scheduledReminders'),
      where('ownerId', '==', uid),
      limit(50)
    ),
    (snap) => {
      const list: ScheduledReminder[] = snap.docs
        .map((d) => {
          const data = d.data();
          const rawStatus = String(data.status ?? 'pending');
          const status: ScheduledReminderStatus = VALID_REMINDER_STATUSES.includes(
            rawStatus as ScheduledReminderStatus
          )
            ? (rawStatus as ScheduledReminderStatus)
            : 'pending';
          return {
            id: d.id,
            title: String(data.title ?? '').slice(0, 200),
            dueAtMs: Number(data.dueAtMs ?? Date.now()),
            status,
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => a.dueAtMs - b.dueAtMs);
      callbacks.onReminders(list);
    },
    (error) => {
      callbacks.onSyncError?.(error.message);
      try {
        handleFirestoreError(error, OperationType.LIST, remPath);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  return () => {
    unsubMemories();
    unsubExpenses();
    unsubHabits();
    unsubReminders();
  };
}

export async function saveMemoryToCloud(uid: string, memory: MemoryFact): Promise<void> {
  const docId = sanitizeDocId(memory.id, 'mem');
  const path = `users/${uid}/memories/${docId}`;
  const ref = doc(db, 'users', uid, 'memories', docId);
  try {
    const existing = await getDoc(ref);
    const key = memory.key.trim().slice(0, 80) || 'Personal Note';
    const fact = memory.fact.trim().slice(0, 400);
    const category = normalizeMemoryCategory(memory.category);
    if (!fact) return;

    if (existing.exists()) {
      await updateDoc(ref, {
        key,
        fact,
        category,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        key,
        fact,
        category,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMemoryFromCloud(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id, 'mem');
  const path = `users/${uid}/memories/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveExpenseToCloud(uid: string, expense: ExpenseEntry): Promise<void> {
  const docId = sanitizeDocId(expense.id, 'exp');
  const path = `users/${uid}/expenses/${docId}`;
  try {
    const amount = Math.round(Number(expense.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) return;
    await setDoc(doc(db, 'users', uid, 'expenses', docId), {
      ownerId: uid,
      amount,
      category: normalizeExpenseCategory(expense.category),
      note: expense.note.trim().slice(0, 160) || 'Expense',
      dateIso: /^\d{4}-\d{2}-\d{2}$/.test(expense.dateIso)
        ? expense.dateIso
        : new Date().toISOString().slice(0, 10),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteExpenseFromCloud(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id, 'exp');
  const path = `users/${uid}/expenses/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'expenses', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveHabitToCloud(uid: string, habit: HabitEntry): Promise<void> {
  const docId = sanitizeDocId(habit.id, 'hab');
  const path = `users/${uid}/habits/${docId}`;
  const ref = doc(db, 'users', uid, 'habits', docId);
  try {
    const existing = await getDoc(ref);
    const name = habit.name.trim().slice(0, 100) || 'Daily Habit';
    const streak = Math.max(0, Math.min(36500, Math.round(habit.streak)));
    const lastCheckedDate = habit.lastCheckedDate.slice(0, 10);

    if (existing.exists()) {
      await updateDoc(ref, {
        name,
        streak,
        lastCheckedDate,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        name,
        streak,
        lastCheckedDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteHabitFromCloud(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id, 'hab');
  const path = `users/${uid}/habits/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'habits', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveScheduledReminderToCloud(
  uid: string,
  reminder: ScheduledReminder
): Promise<void> {
  const docId = sanitizeDocId(reminder.id, 'rem');
  const path = `users/${uid}/scheduledReminders/${docId}`;
  const ref = doc(db, 'users', uid, 'scheduledReminders', docId);
  try {
    const existing = await getDoc(ref);
    const title = reminder.title.trim().slice(0, 200);
    if (!title) return;
    const dueAtMs = Math.round(reminder.dueAtMs);
    const status: ScheduledReminderStatus = VALID_REMINDER_STATUSES.includes(reminder.status)
      ? reminder.status
      : 'pending';

    if (existing.exists()) {
      await updateDoc(ref, {
        title,
        dueAtMs,
        status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        title,
        dueAtMs,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteScheduledReminderFromCloud(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id, 'rem');
  const path = `users/${uid}/scheduledReminders/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'scheduledReminders', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushLocalVaultToCloud(
  uid: string,
  vault: {
    memories: MemoryFact[];
    expenses: ExpenseEntry[];
    habits: HabitEntry[];
    reminders: ScheduledReminder[];
  }
): Promise<void> {
  await Promise.all([
    ...vault.memories.slice(0, 25).map((m) => saveMemoryToCloud(uid, m)),
    ...vault.expenses.slice(0, 25).map((e) => saveExpenseToCloud(uid, e)),
    ...vault.habits.slice(0, 25).map((h) => saveHabitToCloud(uid, h)),
    ...vault.reminders.slice(0, 25).map((r) => saveScheduledReminderToCloud(uid, r)),
  ]);
}

export interface SyncedAgentRun {
  id: string;
  goal: string;
  status: 'completed' | 'awaiting_confirmation' | 'cancelled' | 'failed';
  stepCount: number;
  summary: string;
  spokenReply: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncedResearchReport {
  id: string;
  topic: string;
  status: 'completed' | 'failed';
  executiveSummary: string;
  reportMarkdown: string;
  citationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SyncedDeviceCommand {
  id: string;
  commandText: string;
  actionType: string;
  target: string;
  status: 'pending' | 'executed' | 'cancelled' | 'failed';
  source: 'web' | 'live_call' | 'agent';
  createdAt: string;
  updatedAt: string;
}

export function subscribeAgentWorkspaceSync(
  uid: string,
  callbacks: {
    onAgentRuns: (runs: SyncedAgentRun[]) => void;
    onResearchReports: (reports: SyncedResearchReport[]) => void;
    onDeviceCommands: (commands: SyncedDeviceCommand[]) => void;
  }
): () => void {
  const unsubRuns = onSnapshot(
    query(collection(db, 'users', uid, 'agentRuns'), where('ownerId', '==', uid), limit(25)),
    (snap) => {
      const list: SyncedAgentRun[] = snap.docs
        .map((d): SyncedAgentRun => {
          const data = d.data();
          const rawStatus = String(data.status ?? 'completed');
          const status: SyncedAgentRun['status'] =
            rawStatus === 'awaiting_confirmation' ||
            rawStatus === 'cancelled' ||
            rawStatus === 'failed'
              ? rawStatus
              : 'completed';
          return {
            id: d.id,
            goal: String(data.goal ?? '').slice(0, 500),
            status,
            stepCount: Math.max(0, Math.min(20, Math.round(Number(data.stepCount ?? 0)))),
            summary: String(data.summary ?? '').slice(0, 1200),
            spokenReply: String(data.spokenReply ?? '').slice(0, 600),
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onAgentRuns(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/agentRuns`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsubReports = onSnapshot(
    query(collection(db, 'users', uid, 'researchReports'), where('ownerId', '==', uid), limit(20)),
    (snap) => {
      const list: SyncedResearchReport[] = snap.docs
        .map((d): SyncedResearchReport => {
          const data = d.data();
          const status: SyncedResearchReport['status'] =
            data.status === 'failed' ? 'failed' : 'completed';
          return {
            id: d.id,
            topic: String(data.topic ?? '').slice(0, 500),
            status,
            executiveSummary: String(data.executiveSummary ?? '').slice(0, 1200),
            reportMarkdown: String(data.reportMarkdown ?? '').slice(0, 30000),
            citationCount: Math.max(0, Math.min(50, Math.round(Number(data.citationCount ?? 0)))),
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onResearchReports(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/researchReports`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  const unsubCommands = onSnapshot(
    query(collection(db, 'users', uid, 'deviceCommands'), where('ownerId', '==', uid), limit(20)),
    (snap) => {
      const list: SyncedDeviceCommand[] = snap.docs
        .map((d): SyncedDeviceCommand => {
          const data = d.data();
          const rawStatus = String(data.status ?? 'pending');
          const status: SyncedDeviceCommand['status'] =
            rawStatus === 'executed' || rawStatus === 'cancelled' || rawStatus === 'failed'
              ? rawStatus
              : 'pending';
          const rawSource = String(data.source ?? 'web');
          const source: SyncedDeviceCommand['source'] =
            rawSource === 'live_call' || rawSource === 'agent' ? rawSource : 'web';
          return {
            id: d.id,
            commandText: String(data.commandText ?? '').slice(0, 240),
            actionType: String(data.actionType ?? 'general').slice(0, 48),
            target: String(data.target ?? '').slice(0, 120),
            status,
            source,
            createdAt: timestampToIso(data.createdAt),
            updatedAt: timestampToIso(data.updatedAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      callbacks.onDeviceCommands(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/deviceCommands`);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );

  return () => {
    unsubRuns();
    unsubReports();
    unsubCommands();
  };
}

export async function saveAgentRunToCloud(
  uid: string,
  run: {
    id: string;
    goal: string;
    status: 'completed' | 'awaiting_confirmation' | 'cancelled' | 'failed';
    stepCount: number;
    summary: string;
    spokenReply?: string;
  }
): Promise<void> {
  const docId = sanitizeDocId(run.id, 'agt');
  const path = `users/${uid}/agentRuns/${docId}`;
  const ref = doc(db, 'users', uid, 'agentRuns', docId);
  try {
    const existing = await getDoc(ref);
    const goal = run.goal.trim().slice(0, 500) || 'Agent mission';
    const summary = run.summary.trim().slice(0, 1200) || 'Completed.';
    const spokenReply = (run.spokenReply ?? '').trim().slice(0, 600);
    const stepCount = Math.max(0, Math.min(20, Math.round(run.stepCount)));

    if (existing.exists()) {
      await updateDoc(ref, {
        status: run.status,
        summary,
        spokenReply,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        goal,
        status: run.status,
        stepCount,
        summary,
        spokenReply,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveResearchReportToCloud(
  uid: string,
  report: {
    id: string;
    topic: string;
    status: 'completed' | 'failed';
    executiveSummary: string;
    reportMarkdown: string;
    citationCount: number;
  }
): Promise<void> {
  const docId = sanitizeDocId(report.id, 'res');
  const path = `users/${uid}/researchReports/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'researchReports', docId), {
      ownerId: uid,
      topic: report.topic.trim().slice(0, 500) || 'Research Report',
      status: report.status,
      executiveSummary: report.executiveSummary.trim().slice(0, 1200) || 'Report ready.',
      reportMarkdown: report.reportMarkdown.trim().slice(0, 30000) || 'No content.',
      citationCount: Math.max(0, Math.min(50, Math.round(report.citationCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function queueAndroidDeviceCommand(
  uid: string,
  cmd: {
    commandText: string;
    actionType: string;
    target?: string;
    source: 'web' | 'live_call' | 'agent';
  }
): Promise<string> {
  const docId = sanitizeDocId(`cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, 'cmd');
  const path = `users/${uid}/deviceCommands/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'deviceCommands', docId), {
      ownerId: uid,
      commandText: cmd.commandText.trim().slice(0, 240) || 'Voice command',
      actionType: cmd.actionType.trim().slice(0, 48) || 'general',
      target: (cmd.target ?? '').trim().slice(0, 120),
      status: 'pending',
      source: cmd.source,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDeviceCommandStatus(
  uid: string,
  commandId: string,
  status: 'executed' | 'cancelled' | 'failed'
): Promise<void> {
  const docId = sanitizeDocId(commandId, 'cmd');
  const path = `users/${uid}/deviceCommands/${docId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'deviceCommands', docId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

