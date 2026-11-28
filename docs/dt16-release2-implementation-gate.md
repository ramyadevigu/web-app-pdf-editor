# DT-16 Release 2 Implementation Gate

**Status:** BLOCKED

**Scope:** Accounts, private document library, folders, document versions, and quota enforcement for Release 2.

**Dependencies:** DT-13, DT-14, and DT-15 must pass before implementation starts.

## 1. Blocked prerequisites

| Gate | Required state |
|---|---|
| DT-13 | Release 1 compatibility, accessibility, reliability, and performance QA passed |
| DT-14 | Demand, lifecycle, backup, residency, cost, and retention decisions approved |
| DT-15 | Auth/payment providers, target markets, plan, quota, file, page, and storage rules approved |

Any missing gate blocks DT-16. Current repository state: DT-13 is pending, DT-14 is blocked, and DT-15 is blocked.

## 2. Account scope

Implement only after provider approval:

- Registration, sign-in, sign-out, password or passkey recovery
- Session invalidation and account deletion request
- Owner-only access for every document, version, folder, thumbnail, and signature
- Server-side entitlement and quota enforcement
- Provider secrets held outside the frontend bundle
- Account deletion removes approved private objects and metadata according to policy

Do not store payment-card data or log PDF contents or original file names.

## 3. Library and folder scope

- Root/all-documents view
- Create, rename, move, and delete folders
- Bounded nesting depth from the approved policy
- Non-empty folder deletion never silently destroys documents
- Search and sort within the owner scope
- Filename, size, thumbnail fallback, and last-modified metadata
- Private download URLs or server-authorized downloads

## 4. Version scope

- Save latest version only when processing succeeds
- Preserve the last known-good version on save failure
- Version order and approved version limit
- Cross-device latest version behavior
- Recovery after interrupted save or export
- Delete versions and derived thumbnails according to retention policy

## 5. Quota scope

Use approved values for:

- Completed task definition and reset period
- Anonymous, free, and paid task limits
- File size and page limits
- Storage and version limits
- Batch and retry counting
- Abuse prevention and rate limits
- UI and server entitlement enforcement

## 6. Exit test contract

DT-16 is not Done until focused tests pass for:

| Test area | Required evidence |
|---|---|
| Cross-account isolation | User A cannot read, list, move, version, delete, or download User B resources |
| Folder ownership | Cycles, cross-owner moves, depth limits, and non-empty deletion fail safely |
| Save recovery | Failed save preserves the previous known-good version |
| Latest save | A newer session is returned across devices and stale writes do not overwrite it |
| Quota enforcement | UI and server enforce every boundary consistently |
| Retention and deletion | Versions, thumbnails, signatures, objects, and metadata follow the approved policy |
| Recovery and restore | Approved backup scope is restorable within RTO/RPO objectives |
| Processing failures | Temporary artifacts, retries, and logs meet the approved lifecycle rules |

## 7. Current disposition

DT-16 is **BLOCKED**. No accounts, cloud library, folders, versions, quotas, or provider integrations should be implemented before all upstream gates pass.
