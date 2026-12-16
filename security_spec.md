# Security Specification & Payload-First Verification — TEMKIW ACADEMY POS

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified document path is denied (`allow read, write: if false`).
2. **Verified Identity**: No anonymous or unverified-email writes/reads. Every access requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Owner Bootstrap & RBAC**: `temkiwacademy1@gmail.com` (verified email) or `/admins/{uid}` holds Owner privileges. Staff must exist and be `isActive == true` in `/shopAccess/{email}` to access shop resources.
4. **Privilege Isolation**: Staff cannot write to `/admins`, `/shopAccess`, `/ownerSecurity`, `/products`, or `/staffMembers`, cannot modify shop settings/table hourly rates, and cannot void or delete receipts.
5. **Immutable Audit Trail**: `receipts` cannot be deleted by anyone, must start with `status == 'paid'` and `cashierUid == request.auth.uid`, and once `status == 'voided'` can never be updated again (terminal state lock).
6. **Temporal & Structural Integrity**: Every document `createdAt` / `updatedAt` must equal `request.time`. All strings enforce `.size()` bounds, all IDs match `^[a-zA-Z0-9_\-]+$` (or bounded email regex for `shopAccess/{email}`), and all arrays enforce bounded `.size()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Table Read**: `get /tables/table-1` with `auth = null`.
2. **Unverified Email Write**: `update /tables/table-1` with `email_verified = false`.
3. **Unauthorized Outsider Query**: `list /receipts` as signed-in `stranger@gmail.com` not in `/shopAccess`.
4. **Shadow Field Injection on Table**: `update /tables/table-1` adding `{ isAdmin: true }`.
5. **1MB Resource Poisoning ID**: `create /products/<1500-char-id>` as Owner.
6. **Staff Self-Promotion**: `create /admins/<uid>` or `create /shopAccess/<email>` as Staff.
7. **Staff Deleting/Altering Products**: `delete /products/prod-water` or `update /products/prod-water` as Staff.
8. **Staff Changing Table Hourly Rate**: `update /tables/table-1` modifying `hourlyRate` as Staff.
9. **Staff Voiding Receipt**: `update /receipts/rec-1` setting `status: 'voided'` as Staff.
10. **Updating Already-Voided Receipt**: `update /receipts/rec-1` when `existing().status == 'voided'`.
11. **Forged Timestamp / Cashier Spoofing**: `create /receipts/rec-2` with `createdAt != request.time` or `cashierUid != request.auth.uid`.
12. **Blanket List Without Shop Filter / Owner Secret Leak**: `get /ownerSecurity/pin` as Staff or `list /tables` without `shopId == 'temkiw-academy'`.
