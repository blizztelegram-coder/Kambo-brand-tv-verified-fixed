# KAMBO BRAND TV — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every path defaults to `allow read, write: if false;` unless explicitly granted.
2. **Identity & Privilege Integrity**:
   - No user may self-assign `role: "admin"` or `role: "full_access"`, nor set `subscriptionEndsAt` or `planName` on profile creation or self-update.
   - `uid` and `createdAt` on user profiles and subcollections are immutable after creation.
   - Admin checks require `request.auth != null && request.auth.token.email_verified == true` and either the bootstrapped runtime owner email (`kambobrandtv@gmail.com`) or a matching doc in `/admins/{request.auth.uid}`.
3. **PII Isolation**:
   - `/users/{userId}` contains PII (`email`, `name`, `subscriptionEndsAt`). Only the document owner (`request.auth.uid == userId`) or an Admin may `get` a user doc.
   - `list` on `/users` is allowed only for Admins (`isAdmin()`) or explicitly constrained to `resource.data.uid == request.auth.uid`.
4. **Master Gate & Relational Integrity on Subcollections**:
   - `/users/{userId}/watchlist/{itemId}` and `/users/{userId}/history/{itemId}` verify `exists(/databases/$(database)/documents/users/$(userId))` on create and bind `incoming().userId == userId` and `incoming().itemId == itemId`.
5. **Temporal Integrity**:
   - All `createdAt` and `updatedAt` timestamps must equal `request.time` (`serverTimestamp()`) on write, and `createdAt` is immutable on update.
6. **Boundary & Type Enforcements**:
   - All document IDs are checked with `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `size() <= 128`) on `get`, `create`, `update`, `delete`.
   - Every string field has strict `.size()` bounds; `features` array in plans is capped at `<= 12` elements with type verification on element 0.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Role Escalation (Create)**: Creating `/users/{uid}` with `role: "admin"` as a normal user -> `PERMISSION_DENIED`.
2. **Shadow Plan Injection (Create)**: Creating `/users/{uid}` with `planName: "Yearly VIP"` and `subscriptionEndsAt: "2099-01-01T00:00:00Z"` as a normal user -> `PERMISSION_DENIED`.
3. **Shadow Key / Ghost Field (Create)**: Creating `/users/{uid}` with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Update-Gap Privilege Escalation**: Updating `/users/{uid}` `role` or `subscriptionEndsAt` as document owner -> `PERMISSION_DENIED`.
5. **PII Blanket Read / Scrape**: Listing `/users` as a regular authenticated user -> `PERMISSION_DENIED`.
6. **Cross-User PII Read**: Reading `/users/otherUid` as a regular user -> `PERMISSION_DENIED`.
7. **Unverified Email Admin Spoof**: Calling Admin write when `email == 'kambobrandtv@gmail.com'` and `email_verified == false` -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Spoofing**: Creating a content or user doc with client-supplied fake `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
9. **ID Poisoning / Resource Exhaustion**: Creating `/content/{id}` with a 500-char ID or invalid characters (`../hack`) -> `PERMISSION_DENIED`.
10. **Non-Admin Catalog Tampering**: Creating or deleting `/content/{id}`, `/plans/{id}`, `/ads/{id}`, or `/settings/platform` as a regular viewer -> `PERMISSION_DENIED`.
11. **Watchlist Cross-User Hijack**: Writing `/users/victimUid/watchlist/m1` while signed in as `attackerUid` -> `PERMISSION_DENIED`.
12. **Unbounded Array / Invalid Progress**: Updating `/users/{uid}/history/m1` with `progress: 999` or creating `/plans/{id}` with 50 feature entries -> `PERMISSION_DENIED`.
