import { createHash } from "node:crypto";
import { readFile, readdir, mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { PDFDocument } from "pdf-lib";

const repoRoot = process.cwd();
const fixturesDir = path.join(repoRoot, "tests", "fixtures", "poc");
const manifestPath = path.join(fixturesDir, "manifest.json");
const reportRoot = path.join(
  repoRoot,
  ".gstack",
  "qa-reports",
);

async function walkFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".next" ||
        entry.name === ".git"
      ) continue;
      files.push(...await walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

async function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

const checks = [];
let failures = 0;

function addCheck(name, status, evidence) {
  checks.push({ name, status, evidence });
  if (status === "fail") failures += 1;
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
for (const fixture of manifest.fixtures) {
  const filePath = path.join(fixturesDir, fixture.file);
  const bytes = await readFile(filePath);
  const uint8 = new Uint8Array(bytes);
  const actualHash = await sha256(bytes);
  const fileStats = await stat(filePath);

  if (uint8.byteLength !== fixture.bytes) {
    addCheck(
      `fixture:${fixture.file}:size`,
      "fail",
      `manifest=${fixture.bytes}, actual=${uint8.byteLength}`,
    );
  } else {
    addCheck(
      `fixture:${fixture.file}:size`,
      "pass",
      `${uint8.byteLength} bytes`,
    );
  }

  if (actualHash !== fixture.sha256) {
    addCheck(
      `fixture:${fixture.file}:sha256`,
      "fail",
      `manifest=${fixture.sha256}, actual=${actualHash}`,
    );
  } else {
    addCheck(
      `fixture:${fixture.file}:sha256`,
      "pass",
      actualHash,
    );
  }

  try {
    const source = await PDFDocument.load(uint8, {
      throwOnInvalidObject: true,
    });
    if (source.getPageCount() !== fixture.pages) {
      addCheck(
        `fixture:${fixture.file}:pages`,
        "fail",
        `manifest=${fixture.pages}, actual=${source.getPageCount()}`,
      );
    } else {
      addCheck(
        `fixture:${fixture.file}:pages`,
        "pass",
        `${source.getPageCount()} pages`,
      );
    }

    const output = await PDFDocument.create();
    const copied = await output.copyPages(source, source.getPageIndices());
    for (const page of copied) output.addPage(page);
    const started = performance.now();
    const exported = await output.save({ useObjectStreams: true });
    const durationMs = Math.round(performance.now() - started);
    const verified = await PDFDocument.load(exported, {
      throwOnInvalidObject: true,
    });
    if (
      verified.getPageCount() !== fixture.pages ||
      exported.byteLength === 0
    ) {
      addCheck(
        `fixture:${fixture.file}:export`,
        "fail",
        `exportedBytes=${exported.byteLength}, pages=${verified.getPageCount()}`,
      );
    } else {
      addCheck(
        `fixture:${fixture.file}:export`,
        "pass",
        `pages=${verified.getPageCount()}, bytes=${exported.byteLength}, saveMs=${durationMs}`,
      );
    }
  } catch (error) {
    addCheck(
      `fixture:${fixture.file}:parse`,
      "fail",
      error instanceof Error ? error.message : "PDF parse failed",
    );
  }

  if (fileStats.size !== fixture.bytes) {
    addCheck(
      `fixture:${fixture.file}:filesystem-size`,
      "fail",
      `manifest=${fixture.bytes}, actual=${fileStats.size}`,
    );
  }
}

const sourceFiles = [
  ...await walkFiles(path.join(repoRoot, "src")),
  path.join(repoRoot, "package.json"),
];
const secretMarkers = [
  "STRIPE_SECRET_KEY",
  "CLERK_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "R2_SECRET_ACCESS_KEY",
];
const secretHits = [];
for (const filePath of sourceFiles) {
  try {
    const content = await readFile(filePath, "utf8");
    for (const marker of secretMarkers) {
      if (content.includes(marker)) secretHits.push(`${path.relative(repoRoot, filePath)}:${marker}`);
    }
  } catch {}
}
addCheck(
  "privacy:provider-secrets-in-client-source",
  secretHits.length === 0 ? "pass" : "fail",
  secretHits.length === 0
    ? "No known provider secret names found"
    : secretHits.join(", "),
);

const routeFiles = [];
for (const filePath of await walkFiles(path.join(repoRoot, "src"))) {
  if (
    filePath.endsWith(`${path.sep}route.ts`) ||
    filePath.endsWith(`${path.sep}route.js`)
  ) routeFiles.push(path.relative(repoRoot, filePath));
}
addCheck(
  "privacy:no-server-routes",
  routeFiles.length === 0 ? "pass" : "fail",
  routeFiles.length === 0
    ? "No App Router server routes found"
    : routeFiles.join(", "),
);

const browserEnvironment = {
  platform: process.platform,
  node: process.version,
  chrome: process.env.QA_CHROME_VERSION || "unmeasured",
  edge: process.env.QA_EDGE_VERSION || "unmeasured",
  firefox: process.env.QA_FIREFOX_VERSION || "unmeasured",
  safari: process.env.QA_SAFARI_VERSION || "unmeasured",
};

const report = {
  date: new Date().toISOString(),
  target: "Release 1 local-first PDF editor",
  status: failures === 0 ? "done-with-concerns" : "failed",
  failures,
  browserEnvironment,
  supportedMatrix: {
    chrome: browserEnvironment.chrome === "unmeasured"
      ? "live browser not measured"
      : `measured ${browserEnvironment.chrome}`,
    edge: "not live-tested",
    firefox: "not live-tested",
    safari: "not live-tested",
  },
  launchDisposition: failures === 0
    ? "Scoped Release 1 launch checks pass; broader cross-browser launch remains blocked until Edge, Firefox, and Safari evidence is recorded."
    : "Blocked: one or more Release 1 QA checks failed.",
  checks,
};

const stamp = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15);
const runDir = path.join(reportRoot, `run-${stamp}`);
await mkdir(runDir, { recursive: true });
await writeFile(
  path.join(runDir, "release1-qa.json"),
  JSON.stringify(report, null, 2),
);

const lines = [
  "# Release 1 DT-13 QA Report",
  "",
  `- Date: ${report.date}`,
  `- Status: ${report.status}`,
  `- Failures: ${report.failures}`,
  `- Launch disposition: ${report.launchDisposition}`,
  "",
  "## Browser matrix",
  "",
  `- Chrome: ${report.supportedMatrix.chrome}`,
  `- Edge: ${report.supportedMatrix.edge}`,
  `- Firefox: ${report.supportedMatrix.firefox}`,
  `- Safari: ${report.supportedMatrix.safari}`,
  "",
  "## Checks",
  "",
  "| Check | Status | Evidence |",
  "|---|---|---|",
];
for (const check of checks) {
  lines.push(
    `| ${check.name} | ${check.status} | ${check.evidence.replace(/\|/g, "\\|")} |`,
  );
}
await writeFile(path.join(runDir, "release1-qa.md"), lines.join("\n"));

console.log(JSON.stringify(report, null, 2));
process.exitCode = failures === 0 ? 0 : 1;
