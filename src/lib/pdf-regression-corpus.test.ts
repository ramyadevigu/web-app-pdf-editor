import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { exportWholePdf } from "./pdf-document";

type FixtureManifest = {
  fixtures: Array<{
    file: string;
    pages: number;
    bytes: number;
    sha256: string;
  }>;
};

describe("POC regression corpus", () => {
  it("matches manifest size and hash and exports valid page counts", async () => {
    const fixtureDir = path.resolve(
      process.cwd(),
      "tests",
      "fixtures",
      "poc",
    );
    const manifest = JSON.parse(
      await readFile(path.join(fixtureDir, "manifest.json"), "utf8"),
    ) as FixtureManifest;

    for (const fixture of manifest.fixtures) {
      const fixturePath = path.join(fixtureDir, fixture.file);
      const bytes = await readFile(fixturePath);
      const uint8 = new Uint8Array(bytes);
      const hash = createHash("sha256").update(bytes).digest("hex");

      expect(
        uint8.byteLength,
        `${fixture.file} byte count`,
      ).toBe(fixture.bytes);
      expect(hash, `${fixture.file} SHA-256`).toBe(fixture.sha256);

      const source = await PDFDocument.load(uint8, {
        throwOnInvalidObject: true,
      });
      expect(
        source.getPageCount(),
        `${fixture.file} page count`,
      ).toBe(fixture.pages);

      const exported = await exportWholePdf(uint8, fixture.file);
      const output = await PDFDocument.load(exported.bytes, {
        throwOnInvalidObject: true,
      });
      expect(
        output.getPageCount(),
        `${fixture.file} exported page count`,
      ).toBe(fixture.pages);
    }
  });
});
