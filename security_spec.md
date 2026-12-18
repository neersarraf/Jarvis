# Jarvis VoiceAssist Studio — Firestore Security Specification

## Phase 0: Core Data Invariants
1. **Strict Private User Isolation**: Every collection lives under `/users/{userId}` and is strictly owned by `request.auth.uid == userId`. Zero cross-user reads or writes are permitted.
2. **Verified Identity Required**: Every read and write requires an authenticated user with a verified email (`request.auth != null && request.auth.token.email_verified == true`).
3. **Immutable Ownership & Timestamps**:
   - `ownerId` must equal `userId` (`request.auth.uid`) on create and is strictly immutable on update.
   - `createdAt` must equal `request.time` on create and is strictly immutable on update.
   - `updatedAt` must equal `request.time` on both create and update.
4. **Strict Schema Enforcement & Resource Bounds**:
   - All 6 entities (`UserProfile`, `MemoryFact`, `ExpenseEntry`, `HabitEntry`, `ScheduledReminder`, `NoteEntry`) validate exact allowed keys (`hasAll` + `hasOnly`), exact field types, strict `.size()` caps on every string, numeric range bounds, and exact enum allowlists.
   - Document IDs on single-document operations (`get`, `create`, `update`, `delete`) match `^[a-zA-Z0-9_-]{1,64}$`.
5. **Financial Record Integrity**: `ExpenseEntry` documents are append-or-delete only (`allow update: if false`), preventing silent retroactive mutation of financial logs.

## The "Dirty Dozen" Attack Payloads (Must All Be Denied)
1. Unauthenticated read/write on `/users/{uid}/memories/{id}`.
2. Authenticated user with `email_verified: false` attempting any read or write.
3. Cross-user `get` or `list` where `request.auth.uid != userId`.
4. Cross-user `create` injecting `ownerId: "victim_uid"` inside attacker's own path.
5. Ownership hijacking on `update` changing `ownerId` to another UID.
6. Mass-assignment attack injecting unexpected extra keys (e.g., `role: "admin"`, `isPro: true`).
7. DoS oversized string payload (`fact` > 400 chars or `note` > 160 chars).
8. Backdated/forged `createdAt` or `updatedAt` timestamp not equal to `request.time`.
9. Tampering with immutable `createdAt` during an `update`.
10. Invalid enum injection (`category: "hacked"`, `status: "escalated"`, `assistantGender: "bot"`).
11. Negative or astronomical expense injection (`amount: -500` or `amount: 999999999`).
12. Invalid/path-traversal document ID (`..` or > 64 chars) on single-doc target ops.
