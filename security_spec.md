# BdcoderAI Firestore Security Specification

## Data Invariants
1. **Strict Per-User Isolation (Public Deploy Safety)**: Every document under `/users/{userId}`, `/users/{userId}/providers/{providerId}`, and `/users/{userId}/conversations/{conversationId}` is strictly private to the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`). No user can read, list, create, update, or delete another user's providers, API keys, profile PII, or conversations.
2. **Master Gate Parent Existence**: Subcollection documents (`providers`, `conversations`) require the parent `/users/{userId}` document to exist on single-document operations (`get`, `create`, `update`, `delete`) and enforce `resource.data.ownerId == request.auth.uid` on `list` queries without invoking `get()`/`exists()` inside `allow list`.
3. **Strict Schema & Immutability**: All writes enforce exact `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists, explicit `.size()` bounds on every string and array, `ownerId == request.auth.uid`, immutable `ownerId`/`id`/`createdAt`, and server-enforced `request.time` timestamps.

## The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Provider Read**: `GET /users/alice/providers/p1` with `auth = null` -> `PERMISSION_DENIED`.
2. **Cross-Tenant API Key Theft**: `GET /users/alice/providers/p1` authenticated as `bob` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: `CREATE /users/alice/providers/p1` with `email_verified = false` -> `PERMISSION_DENIED`.
4. **Cross-Tenant List Scraping**: `LIST /users/alice/providers` authenticated as `bob` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Create**: `CREATE /users/alice/providers/p1` with `ownerId: "bob"` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection (Ghost Field)**: `CREATE /users/alice/providers/p1` with extra `isAdmin: true` -> `PERMISSION_DENIED`.
7. **ID Poisoning (Oversized / Invalid Path ID)**: `CREATE /users/alice/providers/../../evil` or 200-char ID -> `PERMISSION_DENIED`.
8. **Denial-of-Wallet String Overflow**: `CREATE /users/alice/providers/p1` with `baseUrl` of 2,000 characters -> `PERMISSION_DENIED`.
9. **Unbounded Models Array Poisoning**: `CREATE /users/alice/providers/p1` with `models` length 150 (> 100) or non-map first element -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering (`createdAt` / `ownerId`)**: `UPDATE /users/alice/providers/p1` changing `createdAt` or `ownerId` -> `PERMISSION_DENIED`.
11. **Client Timestamp Forgery**: `CREATE /users/alice/providers/p1` with backdated client `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
12. **PII Leak via Cross-User Profile Read**: `GET /users/alice` (containing `email`) authenticated as `bob` -> `PERMISSION_DENIED`.
