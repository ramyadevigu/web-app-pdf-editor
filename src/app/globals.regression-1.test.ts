import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Release 1 responsive layout", () => {
  it("keeps the editor shell and document workspace within the mobile viewport", async () => {
    const css = await readFile(
      path.resolve(process.cwd(), "src", "app", "globals.css"),
      "utf8",
    );

    expect(css).toContain("max-width: 100vw");
    expect(css).toMatch(
      /@media \(max-width: 760px\)[\s\S]*\.toolstrip[\s\S]*flex-wrap:\s*wrap/,
    );
  });
});
