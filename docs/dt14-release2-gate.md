# DT-14 Release 2 Gate Packet

**Status:** BLOCKED pending owner approval

**Scope:** Demand evidence and the cloud data lifecycle/cost model for Release 2.

**Decision rule:** DT-14 does not pass until an owner records demand evidence and explicitly approves the lifecycle and cost assumptions. This document contains proposals only and must not be treated as policy or a product promise.

## 1. Demand evidence

Record demand by segment, not as an anonymous interest count.

| Evidence item | Proposed acceptance evidence | Actual evidence |
|---|---|---|
| Customer interviews | 15 interviews across at least 2 named segments | Not recorded |
| Paid validation | 3 paid pilots or 10 design-partner commitments | Not recorded |
| Pilot terms | Owner-approved price, duration, and workflow | Not recorded |
| Activation | Owner-approved repeat-use or task-completion threshold | Not recorded |
| Abandonment | Owner-approved abandonment threshold and stop trigger | Not recorded |
| Repeat demand | Owner-approved repeat-purchase or repeat-acquisition threshold | Not recorded |

Do not start Release 2 from comments or waitlist signups alone. Record the interview guide, segment definitions, participant consent, named workflow, paid terms, measured result, and disposition.

## 2. Cloud data lifecycle proposal

All values below require owner and legal/privacy review.

| Surface | Proposed disposition | Approval state |
|---|---|---|
| Source PDF objects | Private object storage; owner-only access | Proposed |
| Saved document versions | Retention period and version limit TBD | Not approved |
| Anonymous temporary documents | Session-only or temporary retention; expiry shown before use | Not approved |
| Thumbnails and derived artifacts | Delete with the source document or version | Proposed |
| Signature images | Owner-only access; explicit deletion on user request | Proposed |
| Temporary server files | Delete on success and failure; hard maximum age TBD | Proposed |
| Backups | Scope, encryption, region, restore test, RTO, and RPO TBD | Not approved |
| Account deletion | Delete user objects, metadata, versions, signatures, thumbnails, and derived artifacts; specify grace/deletion timing | Not approved |
| Residency | Supported regions and user disclosure TBD | Not approved |
| Logs | No PDF contents or original file names; minimal job identifiers and errors | Proposed |

## 3. Cost model inputs

Build the model from measured inputs, not assumed service limits.

| Cost input | Required evidence |
|---|---|
| Storage growth | Average PDF size, retained versions, thumbnails, and growth per active account |
| Transfer | Upload/download volume and cross-region transfer assumptions |
| Processing | PDF size, page count, conversion type, runtime, and retry rate |
| Database | Document metadata, versions, folders, usage events, and restore/backup volume |
| Authentication | Active and monthly users, provider plan limits, and account lifecycle operations |
| Payment | Transaction, dispute, refund, tax, and regional fee assumptions |
| Quotas | Storage, completed tasks, batch jobs, file size, and page limit |
| Capacity | Peak concurrency and queue/worker or serverless constraints |

The cost model must report unit cost per retained document, completed task, storage GB-month, and account-month. It must also include the selected price, gross margin, failure/retry assumptions, and a stop trigger.

## 4. Exit evidence

DT-14 can be marked Done only when all of the following are recorded:

- Owner-approved target-market segments and demand evidence
- Owner-approved activation and abandonment thresholds
- Owner-approved retention and deletion policy
- Owner-approved backup/recovery objectives
- Owner-approved residency/disclosure policy
- Owner-approved cost assumptions and quota/storage limits
- Recorded decision date, approver, and review trigger

## 5. Current disposition

DT-14 is **BLOCKED** because the repository contains proposals but no owner-approved demand evidence or lifecycle/cost approval. No Release 2 implementation, cloud upload, server conversion, billing, or provider selection may use this packet as approval.
