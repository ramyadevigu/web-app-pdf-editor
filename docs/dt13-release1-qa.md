# DT-13 Release 1 QA Report

**Status:** DONE WITH CONCERNS

**Scope:** Release 1 local-first PDF validation, rendering, export, forms, links, page tools, utilities, redaction gate, accessibility, reliability, and responsive behavior.

## 1. Current evidence

| Check | Result | Evidence |
|---|---|---|
| Unit/state/export suite | Passed | 45 focused tests across validation, editor state, PDF export, utilities, redaction, and the frozen POC corpus |
| Frozen POC fixture integrity | Passed | All five fixtures match manifest bytes and SHA-256 values; each page count and export page count match |
| TypeScript | Passed | `npx tsc --noEmit` |
| Changed-file lint | Passed | ESLint passed on changed TypeScript and test files |
| Release QA runner | Passed with one limitation | Fixture integrity, export, no known provider secrets, and no App Router server routes passed; browser matrix is not fully measured |
| Production build | Passed | Next.js compiled and prerendered successfully |
| Local browser smoke | Passed | The app loaded at `http://localhost:3000`; valid PDF, page navigation, zoom, export status, corrupt-PDF rejection, and 375px responsiveness were exercised |
| Download automation | Inconclusive | The export status showed `Exported contract-standard-copy.pdf`; Playwright did not observe a browser download event within 15 seconds |
| Cross-browser matrix | Not live-tested | Edge, Firefox, and Safari remain unverified |

## 2. Functional browser evidence

### Valid PDF load

- Fixture: `tests/fixtures/poc/contract-standard.pdf`
- Result: `66 KB · 3 pages`
- Page navigation: `1 / 3` changed to `2 / 3`
- Zoom: changed from `100%` to `125%`
- Export: status changed to `Exported contract-standard-copy.pdf`

### Corrupt PDF rejection

- Fixture: `tests/fixtures/corrupt.pdf`
- Result: `This file does not contain a valid PDF signature.`
- Last known-good PDF remained visible while the invalid-file error was shown.

### Responsive replay

- Before fix: `375px` viewport returned `494px` document width
- After fix: `375px` viewport returned `375px` document width
- Regression guard: `src/app/globals.regression-1.test.ts`

## 3. Supported browser matrix

| Browser / environment | Status | Disposition |
|---|---|---|
| Chromium on Windows via local browser smoke | Live-tested | Scoped Release 1 smoke supported |
| Microsoft Edge | Not live-tested | Not yet launch-supported |
| Firefox | Not live-tested | Not yet launch-supported |
| Safari | Not live-tested | Not yet launch-supported |

Supported browser claims are limited to the live Chromium smoke and the frozen POC reference environment. The POC was run in Chrome 157 in the valid reference run, as recorded in `TEST_EXECUTION_REPORT.md`.

## 4. Accessibility and keyboard evidence

- File input has an accessible name.
- Error status uses `role="alert"` and assertive live region behavior.
- Normal status uses a polite live region.
- PDF canvas has a page label and keyboard focus.
- Canvas Enter/Space selects the current page.
- Toolstrip controls have accessible names and disabled states.
- Mobile viewport no longer has horizontal document overflow.

Comprehensive screen-reader and automated WCAG auditing remain future QA work; this report does not claim full accessibility conformance.

## 5. Reliability and privacy evidence

- Invalid input leaves the prior loaded document available.
- Export failures preserve the source and show an error rather than success.
- Local processing has no App Router server routes.
- No known provider secret names were found in client source.
- The implementation remains local-first; Release 2 server upload and cloud storage remain blocked.

## 6. Launch disposition

**Scoped launch disposition: CONDITIONAL PASS**

The local Release 1 validation and the tested Chromium flow pass. Broad release remains blocked until Edge, Firefox, and Safari are live-tested and DT-13's browser matrix is expanded.
