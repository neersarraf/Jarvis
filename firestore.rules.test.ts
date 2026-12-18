/**
 * Security Rule Specification Test Assertions for Jarvis VoiceAssist Studio.
 * Documents and verifies expected ALLOW / DENY outcomes across all 6 Firestore collections.
 */

export interface SecurityAssertionCase {
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'ALLOW' | 'DENY';
  rationale: string;
}

export const FIRESTORE_SECURITY_TEST_MATRIX: SecurityAssertionCase[] = [
  {
    name: 'Unauthenticated read on user profile',
    collectionPath: '/users/alice',
    operation: 'get',
    expected: 'DENY',
    rationale: 'Default deny and isSignedIn() block all unauthenticated access.',
  },
  {
    name: 'Unverified email user write to memories',
    collectionPath: '/users/alice/memories/mem_1',
    operation: 'create',
    expected: 'DENY',
    rationale: 'isSignedIn() enforces request.auth.token.email_verified == true.',
  },
  {
    name: 'Cross-user list on another user expenses',
    collectionPath: '/users/alice/expenses',
    operation: 'list',
    expected: 'DENY',
    rationale: 'allow list requires isOwner(userId) && resource.data.ownerId == request.auth.uid.',
  },
  {
    name: 'Verified owner valid MemoryFact create with serverTimestamp',
    collectionPath: '/users/alice/memories/mem_valid_1',
    operation: 'create',
    expected: 'ALLOW',
    rationale: 'Passes isOwner, isValidId, isValidMemoryFact, ownerId match, and request.time check.',
  },
  {
    name: 'Oversized fact string (>400 chars) create',
    collectionPath: '/users/alice/memories/mem_dos',
    operation: 'create',
    expected: 'DENY',
    rationale: 'isValidMemoryFact enforces data.fact.size() >= 1 && data.fact.size() <= 400.',
  },
  {
    name: 'Mass-assignment extra field injection on UserProfile',
    collectionPath: '/users/alice',
    operation: 'create',
    expected: 'DENY',
    rationale: 'hasOnly() rejects any undeclared field such as role or isAdmin.',
  },
  {
    name: 'Negative amount expense create',
    collectionPath: '/users/alice/expenses/exp_neg',
    operation: 'create',
    expected: 'DENY',
    rationale: 'isValidExpenseEntry requires data.amount > 0 && data.amount <= 10000000.',
  },
  {
    name: 'Retroactive expense mutation update',
    collectionPath: '/users/alice/expenses/exp_1',
    operation: 'update',
    expected: 'DENY',
    rationale: 'ExpenseEntry explicitly sets allow update: if false.',
  },
  {
    name: 'Owner mutating immutable ownerId on HabitEntry update',
    collectionPath: '/users/alice/habits/hab_1',
    operation: 'update',
    expected: 'DENY',
    rationale: 'affectedKeys().hasOnly(...) and ownerId == resource.data.ownerId block tampering.',
  },
  {
    name: 'Invalid status enum on ScheduledReminder update',
    collectionPath: '/users/alice/scheduledReminders/rem_1',
    operation: 'update',
    expected: 'DENY',
    rationale: 'isValidScheduledReminder restricts status strictly to pending/triggered/completed.',
  },
];
