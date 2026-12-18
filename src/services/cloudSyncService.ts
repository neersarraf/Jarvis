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
