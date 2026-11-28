# DT-17 Server Conversion Gate

**Status:** BLOCKED

**Scope:** Approved server-side PDF conversion workflows.

**Dependencies:** DT-14, DT-15, and DT-16 must pass before server conversion implementation starts.

## 1. Consent and authorization

Every conversion job must require:

- Explicit user consent to upload and process the named file
- Clear source format, target format, and size/time disclosure
- Server-enforced account ownership and entitlement checks
- A short-lived, private signed path or equivalent authorization
- No public object access
- A visible in-progress, success, failure, and cancellation state

Consent must not be inferred from opening a local editor or retrying a failed job.

## 2. Input validation

The server must reject before processing:

- Invalid PDF signature or spoofed MIME type
- Unsupported or disallowed target format
- Oversized files or excessive page count
- Encrypted or malformed PDFs
- Missing account ownership or quota entitlement
- Retry or duplicate-job misuse

Validation errors must use stable codes and recoverable user guidance.

## 3. Temporary-file lifecycle

Server processing requires:

- Temporary storage separated from permanent objects
- A hard maximum temp age approved in DT-14
- Deletion on success
- Deletion on every failure, cancellation, timeout, and retry
- Cleanup for partial uploads and interrupted workers
- No backup treatment that silently retains temporary files beyond policy
- Least-privilege worker access

The approved lifecycle policy must specify whether temporary objects can enter backups or restorable storage.

## 4. Output verification

Before reporting success:

- Reopen and validate the output format
- Verify expected page or file structure
- Check that the output is non-empty and downloadable
- Preserve the original file
- Keep the last known-good output on failure
- Report unsupported or imperfect content honestly

No success response may be sent before output validation completes.

## 5. Logging and observability

Logs must not contain:

- PDF contents
- Original file names
- User documents or extracted text
- Storage object contents
- Provider secrets or signed URL credentials

Permitted observability fields are limited to job ID, account or tenant ID using a non-content identifier, format, size bucket, status, processing stage, duration, retry count, and stable error code.

## 6. Test contract

DT-17 is not Done until tests pass for:

| Test area | Required evidence |
|---|---|
| Consent | Missing or stale consent blocks upload and processing |
| Authorization | User A cannot start or read User B jobs or files |
| Size/format validation | Spoofed MIME, malformed, encrypted, oversized, and unsupported inputs fail safely |
| Success cleanup | Temporary source and intermediates are deleted; only approved output remains |
| Failure cleanup | Timeout, worker crash, conversion failure, and retry cleanup delete temporary data |
| Hard temp age | Expired temporary files are deleted by scheduled cleanup |
| Output integrity | Output format, structure, size, and page/content checks pass |
| Non-sensitive logging | Scans show no content, original names, secrets, or signed URLs |
| Recovery | Interrupted jobs leave no false success and no orphaned permanent object |

## 7. Current disposition

DT-17 is **BLOCKED**. DT-14, DT-15, and DT-16 are not approved. The repository must not add document upload routes, server conversion jobs, temporary server storage, or conversion workers under this packet alone.
