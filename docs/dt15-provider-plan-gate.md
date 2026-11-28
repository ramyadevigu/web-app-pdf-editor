# DT-15 Provider and Plan Gate Packet

**Status:** BLOCKED by DT-14

**Scope:** Authentication provider, payment provider, target markets, and plan/usage rules for Release 2.

**Decision rule:** DT-15 does not pass until DT-14 is approved, the provider decisions are recorded, target markets are owner-approved, and quota/storage values are grounded in the cost model.

## 1. Authentication candidates

Candidates must be scored against the same requirements. No provider is selected yet.

| Candidate | Evaluate |
|---|---|
| Auth.js / NextAuth | Next.js integration, session model, provider coverage, account deletion, hosted cost, and maintenance |
| Clerk | Hosted authentication, Next.js integration, pricing, account deletion, lock-in, and data residency |
| Supabase Auth | Auth integration, database/storage fit, pricing, account deletion, and regional constraints |

Required decision fields:

- Provider and reason
- Supported sign-in methods
- Session and recovery behavior
- Account deletion and data deletion behavior
- Residency and processor disclosure
- Cost assumptions and lock-in risk

## 2. Payment candidates

Candidates must support the owner-approved target market and launch terms. No provider is selected yet.

| Candidate | Evaluate |
|---|---|
| Stripe | International coverage, India availability, tax, subscription, refund, dispute, and cost |
| Razorpay | India-first coverage, payment methods, subscription, tax, settlement, and cost |
| Paddle | Merchant-of-record terms, tax, refund, dispute, coverage, and cost |
| Lemon Squeezy | Merchant-of-record terms, coverage, subscription, tax, refund, and cost |

Required decision fields:

- Target market and launch currency
- Customer-facing tax and receipt behavior
- Refund and dispute handling
- Subscription lifecycle and grace period
- Webhook security and idempotency
- Provider fee and gross-margin assumptions

## 3. Proposed plan and usage rules

These values are proposals, not approved limits.

| Rule | Proposed direction | Approval state |
|---|---|---|
| Anonymous quota | 3 completed PDF workflows before a registration prompt | Agreed direction; task definition remains governed by OD-006 |
| Completed task | One completed document workflow | Proposed |
| Failed jobs and retries | Do not count; repeated download of the same output does not count | Proposed |
| Batch jobs | Count according to owner-approved policy | Not approved |
| Quota reset | Daily, monthly, or rolling reset TBD | Not approved |
| Free tier | Basic tools, lower limits, and a clear reset | Values TBD |
| Pro tier | Higher limits and approved premium features | Price, limits, and features TBD |
| File size and page limits | Separate per plan and tool | TBD |
| Storage | Per account and version limit | TBD |
| Processing priority | Subject to measured capacity; do not promise priority before infrastructure exists | TBD |
| Server enforcement | Entitlements and quotas must be enforced by the server as well as the UI | Proposed |
| Usage display | Show remaining usage and reset time | Proposed |

## 4. Exit evidence

DT-15 can be marked Done only when all of the following are recorded:

- DT-14 is Done with approved demand, lifecycle, backup, residency, and cost evidence
- Owner-approved target markets and launch currencies
- Selected authentication provider and selection rationale
- Selected payment provider and selection rationale
- Approved anonymous/free/Pro limits
- Approved task counting and quota reset policy
- Approved file size, page, storage, and version limits
- Approved refund, dispute, tax, and subscription lifecycle
- Recorded provider configuration and secret-handling requirements

## 5. Current disposition

DT-15 is **BLOCKED**. DT-14 is blocked and no provider, target market, price, quota, or storage value has owner approval. No authentication or payment package should be added solely to make this gate appear complete.
