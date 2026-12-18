import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReminderDueAtMs,
  formatExpenseSummary,
  inferExpenseCategory,
  inferMemoryCategory,
  matchOfflineVaultCommand,
  todayIsoDate,
  type ExpenseEntry,
  type HabitEntry,
  type MemoryFact,
} from './personalVault.ts';

test('infers expense and memory categories accurately across Hinglish & English', () => {
  assert.equal(inferExpenseCategory('petrol dalwaya bike me'), 'transport');
  assert.equal(inferExpenseCategory('swiggy lunch order'), 'food');
  assert.equal(inferExpenseCategory('bijli ka bill'), 'bills');
  assert.equal(inferExpenseCategory('dawai aur doctor'), 'health');
  assert.equal(inferMemoryCategory('Meri bike ka number DL-01-AB-1234 hai'), 'vehicle');
  assert.equal(inferMemoryCategory('Mom ka birthday 15 August ko hai'), 'family');
});

test('matches offline memory save and recall commands', () => {
  const emptyState = { memories: [] as MemoryFact[], expenses: [] as ExpenseEntry[], habits: [] as HabitEntry[] };
  const save = matchOfflineVaultCommand('Yaad rakhna meri bike ka number UP-32-AB-1234 hai', emptyState);
  assert.ok(save && save.kind === 'remember');
  assert.equal(save.category, 'vehicle');
  assert.match(save.fact, /UP-32-AB-1234/);

  const withMem = {
    ...emptyState,
    memories: [
      {
        id: 'm1',
        key: 'Bike Number',
        fact: 'Meri bike ka number UP-32-AB-1234 hai',
        category: 'vehicle' as const,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  };
  const recall = matchOfflineVaultCommand('Meri bike memory dikhao', withMem);
  assert.ok(recall && recall.kind === 'recall');
  assert.equal(recall.matches.length, 1);
});

test('matches offline expense logging, summary, habits, and speaking reminders', () => {
  const emptyState = { memories: [], expenses: [], habits: [] };
  const exp = matchOfflineVaultCommand('Aaj 350 rupaye petrol par kharch kiye', emptyState);
  assert.ok(exp && exp.kind === 'log_expense');
  assert.equal(exp.amount, 350);
  assert.equal(exp.category, 'transport');

  const today = todayIsoDate();
  const sum = formatExpenseSummary(
    [
      { id: 'e1', amount: 350, category: 'transport', note: 'petrol', dateIso: today, createdAt: '' },
      { id: 'e2', amount: 150, category: 'food', note: 'chai snacks', dateIso: today, createdAt: '' },
    ],
    'today'
  );
  assert.equal(sum.total, 500);
  assert.equal(sum.count, 2);
  assert.match(sum.spokenReply, /500 rupaye/);

  const hab = matchOfflineVaultCommand('Workout habit done mark kar do', emptyState);
  assert.ok(hab && hab.kind === 'habit_done');
  assert.match(hab.name.toLowerCase(), /workout/);

  const now = 1_750_000_000_000;
  const due = computeReminderDueAtMs({ delayMinutes: 10, nowMs: now });
  assert.equal(due, now + 600_000);

  const rem = matchOfflineVaultCommand('15 minute baad yaad dilana dawai leni hai', emptyState);
  assert.ok(rem && rem.kind === 'schedule_reminder');
  assert.match(rem.title, /dawai leni hai/i);
});
